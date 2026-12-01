import type { InstagramAuthMode } from "./instagram-oauth.server";

export type MediaKind = "reel" | "post" | "story";
export type AnalyticsIssue = "permission" | "reconnect" | "temporary";
export type AnalyticsHealth =
  | "connected"
  | "expired"
  | "revoked"
  | "reconnect"
  | "permission"
  | "account_unavailable"
  | "rate_limited"
  | "request_blocked"
  | "temporary"
  | "manual_review";
export type AnalyticsProblem = { issue: AnalyticsIssue; health: AnalyticsHealth };

export class AnalyticsGraphError extends Error {
  readonly status: number;
  readonly code?: number;
  readonly subcode?: number;
  readonly insufficientStoryViewers: boolean;
  constructor(status: number, code?: number, subcode?: number, insufficientStoryViewers = false) {
    super("Instagram analytics request failed.");
    this.insufficientStoryViewers = insufficientStoryViewers;
    this.subcode = subcode;
    this.code = code;
    this.status = status;
  }
}

export function analyticsGraphBaseUrl(mode: InstagramAuthMode, version: string | undefined) {
  if (!version || !/^v\d+\.\d+$/.test(version)) {
    throw new Error("Set the Instagram Graph API version to a supported release.");
  }
  const host = mode === "instagram_login" ? "graph.instagram.com" : "graph.facebook.com";
  return `https://${host}/${version}`;
}

export function analyticsProblem(
  error: unknown,
  operation?: "profile" | "insights",
): AnalyticsProblem {
  if (error instanceof AnalyticsGraphError) {
    const { status, code, subcode } = error;
    if (status === 429 || [4, 17, 32, 341, 613, 80002].some((value) => value === code))
      return { issue: "temporary", health: "rate_limited" };
    if (code === 368) return { issue: "temporary", health: "request_blocked" };
    if (status === 401 || code === 190 || code === 102) {
      if (subcode === 463) return { issue: "reconnect", health: "expired" };
      if (subcode === 458) return { issue: "reconnect", health: "revoked" };
      if (subcode === 459 || subcode === 464)
        return { issue: "reconnect", health: "manual_review" };
      return { issue: "reconnect", health: "reconnect" };
    }
    if (operation === "profile" && code === 803)
      return { issue: "temporary", health: "account_unavailable" };
    if (
      status === 403 ||
      code === 3 ||
      code === 10 ||
      (code !== undefined && code >= 200 && code < 300)
    )
      return { issue: "permission", health: "permission" };
  }
  return { issue: "temporary", health: "temporary" };
}

type GraphQuery = Record<string, string>;
export type GraphReader = (path: string, params: GraphQuery) => Promise<unknown>;

export function makeAnalyticsGraphReader(base: string, token: string): GraphReader {
  const deadline = Date.now() + 17_000;
  const waiting: Array<() => void> = [];
  let running = 0;
  let blocked: AnalyticsGraphError | undefined;
  return async (path, params) => {
    if (running >= 4) await new Promise<void>((resume) => waiting.push(resume));
    else running++;
    try {
      if (blocked) throw blocked;
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new DOMException("Instagram analytics timed out.", "TimeoutError");
      const url = new URL(`${base}/${path}`);
      url.search = new URLSearchParams(params).toString();
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(Math.min(8_000, remaining)),
      });
      const value = (await response.json().catch(() => null)) as {
        error?: { code?: number; error_subcode?: number; message?: string };
      } | null;
      if (!response.ok || !value || value.error) {
        const error = new AnalyticsGraphError(
          response.status,
          value?.error?.code,
          value?.error?.error_subcode,
          value?.error?.code === 10 && /not enough viewers/i.test(value.error.message ?? ""),
        );
        const { health, issue } = analyticsProblem(error);
        if (health === "rate_limited" || issue === "reconnect") blocked = error;
        throw error;
      }
      return value;
    } finally {
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };
}

export function metricCount(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

type MetricGroup = {
  name?: string;
  values?: Array<{ value?: unknown }>;
  total_value?: {
    value?: unknown;
    breakdowns?: Array<{
      dimension_keys?: string[];
      results?: Array<{ dimension_values?: string[]; value?: unknown }>;
    }>;
  };
};

function parseMetrics(payload: unknown) {
  const data = (payload as { data?: MetricGroup[] } | null)?.data;
  if (!Array.isArray(data)) throw new Error("Instagram insight response is invalid.");
  return data;
}

function readMetricValues(data: MetricGroup[], keys: readonly string[], requireTotal: boolean) {
  const values: Record<string, number> = {};
  for (const key of keys) {
    const metric = data.find((item) => item?.name === key);
    const raw =
      metric?.total_value?.value ??
      (!requireTotal && metric?.values?.length === 1 ? metric.values[0]?.value : undefined);
    const value = metricCount(raw);
    if (value !== undefined) values[key] = value;
  }
  return values;
}

async function readSupportedMetrics(
  read: GraphReader,
  path: string,
  keys: readonly string[],
  params: GraphQuery,
  requireTotal = false,
  isStory = false,
  onPartialFailure?: (error: unknown) => void,
) {
  const readGroup = async (group: readonly string[]) =>
    readMetricValues(
      parseMetrics(await read(path, { ...params, metric: group.join(",") })),
      group,
      requireTotal,
    );
  try {
    return await readGroup(keys);
  } catch (error) {
    if (isStory && error instanceof AnalyticsGraphError && error.insufficientStoryViewers)
      return {};
    if (!(error instanceof AnalyticsGraphError) || error.code !== 100) throw error;
  }
  const values: Record<string, number> = {};
  // A rejected combination is retried once per metric, starting with views.
  // Authorization and throttle errors abort rather than fan out.
  for (const key of keys) {
    try {
      Object.assign(values, await readGroup([key]));
    } catch (error) {
      if (
        error instanceof AnalyticsGraphError &&
        (error.code === 100 || (isStory && error.insufficientStoryViewers))
      )
        continue;
      if (!onPartialFailure || !Object.keys(values).length) throw error;
      onPartialFailure(error);
      break;
    }
  }
  return values;
}

export function readMediaInsights(
  read: GraphReader,
  mediaId: string,
  kind: MediaKind | undefined,
  onPartialFailure?: (error: unknown) => void,
) {
  const common = ["views", "reach", "total_interactions"];
  const feed = ["likes", "comments", "shares", "saved"];
  const metrics =
    kind === "reel"
      ? [...common, ...feed, "ig_reels_avg_watch_time", "ig_reels_video_view_total_time"]
      : kind === "post"
        ? [...common, ...feed]
        : kind === "story"
          ? [...common, "replies", "shares"]
          : common;
  return readSupportedMetrics(
    read,
    `${encodeURIComponent(mediaId)}/insights`,
    metrics,
    {},
    false,
    kind === "story",
    onPartialFailure,
  );
}

export async function readAccountInsights(
  read: GraphReader,
  accountId: string,
  now = new Date(),
  onPartialFailure?: (error: unknown) => void,
) {
  const until = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const since = until - 7 * 86_400_000;
  const params = {
    period: "day",
    metric_type: "total_value",
    since: String(since / 1000),
    until: String(until / 1000 - 1),
  };
  const path = `${encodeURIComponent(accountId)}/insights`;
  const keys = ["views", "reach", "total_interactions", "accounts_engaged", "profile_views"];
  // The provider may reject profile_views on some versions. Keep the documented
  // common set batched, and ask for this optional metric independently.
  const core = keys.slice(0, -1);
  const secondary = async (query: GraphQuery) => {
    try {
      return parseMetrics(await read(path, { ...params, ...query }));
    } catch (error) {
      if (error instanceof AnalyticsGraphError && [100, 3006].some((code) => code === error.code))
        return [];
      if (!onPartialFailure) throw error;
      onPartialFailure(error);
      return [];
    }
  };
  const [accountMetrics, profileViews, follow] = await Promise.all([
    readSupportedMetrics(read, path, core, params, true, false, onPartialFailure),
    secondary({ metric: "profile_views" }),
    secondary({ metric: "follows_and_unfollows", breakdown: "follow_type" }),
  ]);
  Object.assign(accountMetrics, readMetricValues(profileViews, ["profile_views"], true));
  const groups = follow.find((item) => item?.name === "follows_and_unfollows")?.total_value
    ?.breakdowns;
  const byFollowType = groups?.find(
    (group) => group.dimension_keys?.length === 1 && group.dimension_keys[0] === "follow_type",
  );
  for (const item of byFollowType?.results ?? []) {
    const type = item.dimension_values?.[0];
    const value = metricCount(item.value);
    if (value === undefined) continue;
    if (type === "FOLLOWER") accountMetrics.followers_gained = value;
    if (type === "NON_FOLLOWER") accountMetrics.followers_lost = value;
  }
  return {
    account_metrics: accountMetrics,
    account_metrics_since: new Date(since).toISOString(),
    account_metrics_until: new Date(until).toISOString(),
  };
}
