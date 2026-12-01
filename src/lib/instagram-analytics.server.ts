import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptInstagramToken, getInstagramAccountAccessToken } from "./instagram-oauth.server";
import type { PostkitDatabase } from "./postkit-database";
import type { InstagramAuthMode } from "./social-publishing.server";
import {
  AnalyticsGraphError as GraphError,
  analyticsGraphBaseUrl,
  analyticsProblem,
  makeAnalyticsGraphReader,
  metricCount,
  readAccountInsights,
  readMediaInsights,
  type AnalyticsHealth,
  type GraphReader,
  type MediaKind,
} from "./instagram-analytics-graph";

type Issue = "permission" | "reconnect" | "temporary";
type Media = {
  id: string;
  kind: "reel" | "post" | "story";
  published_at: string;
  permalink: string | null;
  likes: number | null;
  comments: number | null;
  caption?: string;
  thumbnail_url?: string;
};
type Job = {
  account_id: string;
  lease_id: string;
  instagram_user_id: string;
  auth_mode: InstagramAuthMode;
  edge: "media" | "stories" | null;
  after: string | null;
  media: string[];
  media_kinds?: Record<string, MediaKind>;
  profile_due?: boolean;
};
type Result = {
  issue?: Issue;
  health?: AnalyticsHealth;
  received?: number;
  profile?: {
    username?: string;
    name?: string;
    profile_picture_url?: string;
    media_count?: number;
  };
  account_metrics?: Record<string, number>;
  account_metrics_since?: string;
  account_metrics_until?: string;
  graph?: { status: number; code?: number; subcode?: number };
  catalogError?: "transport" | "response" | "pagination" | "graph";
  profileGraph?: { status: number; code?: number; subcode?: number };
  transportError?: "timeout" | "network" | "runtime";
  discovered?: boolean;
  restart?: boolean;
  after?: string;
  followers?: number;
  following?: number;
  catalog?: Media[];
  measurements?: Array<
    { id: string; views: number | null } & Partial<Record<string, number | null | string>>
  >;
};

class CatalogError extends Error {
  constructor(readonly reason: "response" | "pagination") {
    super("Instagram catalog response is invalid.");
  }
}

function imageUrl(value: unknown) {
  if (typeof value !== "string" || value.length > 4096) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      /(^|\.)(cdninstagram\.com|fbcdn\.net)$/.test(url.hostname)
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
}

function graphEvidence(error: GraphError) {
  return { status: error.status, code: error.code, subcode: error.subcode };
}

function instagramPermalink(value: string | undefined) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      ["instagram.com", "www.instagram.com"].includes(url.hostname)
      ? url.origin + url.pathname
      : null;
  } catch {
    return null;
  }
}

async function readPage(graph: GraphReader, job: Job, result: Result) {
  const account = encodeURIComponent(job.instagram_user_id);
  const baseFields = "id,media_product_type,timestamp,permalink";
  const query: Record<string, string> = {
    fields:
      job.edge === "media"
        ? baseFields + ",like_count,comments_count,caption,thumbnail_url"
        : baseFields,
    limit: "50",
  };
  if (job.after) query.after = job.after;
  const read = (params: Record<string, string>) =>
    graph(`${account}/${job.edge}`, params) as Promise<{
      data?: Array<{
        id: string;
        media_product_type?: string;
        timestamp?: string;
        permalink?: string;
        like_count?: number;
        comments_count?: number;
        caption?: string;
        thumbnail_url?: string;
      }>;
      paging?: { next?: string; cursors?: { after?: string } };
    }>;
  const page = await read(query).catch((error) => {
    if (job.edge === "media" && error instanceof GraphError && error.code === 100)
      return read({ ...query, fields: baseFields });
    throw error;
  });
  if (!Array.isArray(page.data)) throw new CatalogError("response");
  result.received = page.data.length;
  const items = new Map<string, Media>();
  for (const item of page.data) {
    const kind =
      job.edge === "stories"
        ? "story"
        : item.media_product_type === "REELS"
          ? "reel"
          : item.media_product_type === "FEED"
            ? "post"
            : null;
    if (!kind || !item.id || !item.timestamp || !Number.isFinite(Date.parse(item.timestamp)))
      continue;
    items.set(item.id, {
      id: item.id,
      kind,
      published_at: item.timestamp,
      permalink: instagramPermalink(item.permalink),
      likes: metricCount(item.like_count) ?? null,
      comments: metricCount(item.comments_count) ?? null,
      caption: typeof item.caption === "string" ? item.caption.slice(0, 2200) : undefined,
      thumbnail_url: imageUrl(item.thumbnail_url),
    });
  }
  // Rebuild each request on the configured Graph endpoint. A paging URL may
  // carry a token or omit cursors.after; only accept the cursor parameter.
  let next: string | undefined;
  if (page.paging?.next) {
    next = page.paging.cursors?.after;
    if (!next) {
      try {
        next = new URL(page.paging.next).searchParams.get("after") ?? undefined;
      } catch {
        // A malformed pagination link cannot be used for another request.
      }
    }
    if (!next || next === job.after || next.length > 4096) {
      // Persist this page even if the following page cannot be fetched.
      result.catalog = [...items.values()];
      throw new CatalogError("pagination");
    }
  }
  result.discovered = true;
  result.after = next;
  result.catalog = [...items.values()];
}

async function collect(job: Job, token: string) {
  const base = analyticsGraphBaseUrl(
    job.auth_mode,
    process.env.INSTAGRAM_ANALYTICS_GRAPH_API_VERSION?.trim() || process.env.META_GRAPH_API_VERSION,
  );
  const graph = makeAnalyticsGraphReader(base, token);
  const result: Result = {};
  const problems: Array<{
    status: ReturnType<typeof analyticsProblem>;
    evidence?: Result["graph"];
  }> = [];
  function problem(error: unknown, stage?: "profile" | "insights") {
    problems.push({
      status: analyticsProblem(error, stage),
      evidence: error instanceof GraphError ? graphEvidence(error) : undefined,
    });
  }
  const catalog = async () => {
    if (!job.edge) return;
    try {
      await readPage(graph, job, result);
    } catch (error) {
      if (error instanceof GraphError) {
        result.graph = graphEvidence(error);
        result.catalogError = "graph";
      } else {
        if (error instanceof CatalogError) result.catalogError = error.reason;
        else {
          result.catalogError = "transport";
          result.transportError =
            error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name)
              ? "timeout"
              : error instanceof TypeError
                ? "network"
                : "runtime";
        }
      }
      if (
        job.edge === "stories" &&
        error instanceof GraphError &&
        (error.code === 100 || analyticsProblem(error).issue === "permission")
      ) {
        // Some accounts don't expose the Stories edge.
        result.discovered = true;
      } else {
        problem(error);
        result.restart = !!job.after && error instanceof GraphError && error.code === 100;
      }
    }
  };
  const profile = async () => {
    if (!(job.profile_due ?? (job.edge === "media" && !job.after))) return;
    const account = encodeURIComponent(job.instagram_user_id);
    const basic = "followers_count,follows_count";
    const read = (fields: string) =>
      graph(account, { fields }) as Promise<{
        followers_count?: number;
        follows_count?: number;
        username?: string;
        name?: string;
        profile_picture_url?: string;
        media_count?: number;
      }>;
    try {
      const data = await read(basic + ",id,username,name,profile_picture_url,media_count").catch(
        (error) => {
          if (error instanceof GraphError && error.code === 100) return read(basic);
          throw error;
        },
      );
      result.followers = metricCount(data.followers_count);
      result.following = metricCount(data.follows_count);
      result.profile = {
        username: typeof data.username === "string" ? data.username : undefined,
        name: typeof data.name === "string" ? data.name : undefined,
        profile_picture_url: imageUrl(data.profile_picture_url),
        media_count: metricCount(data.media_count),
      };
    } catch (error) {
      if (error instanceof GraphError) result.profileGraph = graphEvidence(error);
      problem(error, "profile");
      if (analyticsProblem(error, "profile").issue === "reconnect") return;
    }
    try {
      Object.assign(
        result,
        await readAccountInsights(graph, job.instagram_user_id, new Date(), (error) =>
          problem(error, "insights"),
        ),
      );
    } catch (error) {
      problem(error, "insights");
    }
  };
  const measures = async () => {
    result.measurements = (
      await Promise.all(
        job.media.map(async (id) => {
          try {
            const { views, ...metrics } = await readMediaInsights(
              graph,
              id,
              job.media_kinds?.[id],
              (error) => problem(error, "insights"),
            );
            return { id, views: views ?? null, ...metrics };
          } catch (error) {
            if (error instanceof GraphError && error.code === 100) return { id, views: null };
            problem(error, "insights");
            return undefined;
          }
        }),
      )
    ).filter((measurement) => measurement !== undefined);
  };
  await Promise.all([catalog(), profile(), measures()]);
  const priority =
    problems.find(({ status }) => status.issue === "reconnect") ??
    problems.find(({ status }) => status.health === "rate_limited") ??
    problems.find(({ status }) => status.health === "request_blocked") ??
    problems.find(({ status }) => status.issue === "permission") ??
    problems[0];
  if (priority) Object.assign(result, priority.status, { graph: priority.evidence });
  return result;
}

export async function runInstagramAnalytics(client: SupabaseClient<PostkitDatabase>) {
  const { data, error } = await client.rpc("claim_instagram_analytics");
  if (error) return Response.json({ error: "Analytics queue unavailable." }, { status: 503 });
  const job = data as Job | null;
  if (!job) return Response.json({ claimed: 0 });

  let result: Result;
  try {
    const authorization = await analyticsAuthorization(client, job);
    if (!authorization) result = { issue: "reconnect", health: "expired" };
    else {
      result = await collect(job, authorization.token);
      if (
        !authorization.insightsGranted &&
        !result.issue &&
        result.measurements?.length &&
        result.measurements.every((m) => m.views === null)
      ) {
        result.issue = "permission";
        result.health = "permission";
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    result = message.includes("authorization expired")
      ? { issue: "reconnect", health: "expired" }
      : message.includes("token is unavailable")
        ? { issue: "reconnect", health: "reconnect" }
        : { issue: "temporary", health: "temporary" };
  }
  const finish = await client.rpc("finish_instagram_analytics", {
    p_account: job.account_id,
    p_lease: job.lease_id,
    p_result: result,
  });
  if (finish.error || !finish.data)
    return Response.json({ error: "Analytics checkpoint unavailable." }, { status: 503 });
  return Response.json({
    claimed: 1,
    received: result.received,
    discovered: result.catalog?.length ?? 0,
    health: result.health,
    measured: result.measurements?.filter((m) => m.views !== null).length ?? 0,
    issue: result.issue,
    graph: result.graph,
    catalogError: result.catalogError,
    profileGraph: result.profileGraph,
    transportError: result.transportError,
  });
}

async function analyticsAuthorization(client: SupabaseClient<PostkitDatabase>, job: Job) {
  if (job.auth_mode !== "facebook_login") {
    return { token: await getInstagramAccountAccessToken(job.account_id), insightsGranted: true };
  }
  const { data, error } = await client
    .from("instagram_tokens")
    .select("analytics_access_token_ciphertext,analytics_token_expires_at")
    .eq("account_id", job.account_id)
    .maybeSingle();
  if (error) throw error;
  if (data?.analytics_access_token_ciphertext) {
    if (
      !data.analytics_token_expires_at ||
      Date.parse(data.analytics_token_expires_at) <= Date.now()
    )
      return null;
    return {
      token: await decryptInstagramToken(data.analytics_access_token_ciphertext),
      insightsGranted: true,
    };
  }
  return { token: await getInstagramAccountAccessToken(job.account_id), insightsGranted: false };
}
