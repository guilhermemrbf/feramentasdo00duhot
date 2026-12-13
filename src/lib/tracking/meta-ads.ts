import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

export type MetaAdsConfig = {
  appId: string;
  secret: string;
  version: string;
  redirect: string;
  configId?: string;
  includePages?: boolean;
  includePageInsights?: boolean;
};
type MetaNamedObject = { id: string; name: string };
export type MetaHubPage = MetaNamedObject & { engagement7d?: number };
type MetaAdsPeriod = { since: string; until: string };
type GraphAction = { action_type?: string; value?: string };
type GraphInsight = {
  spend?: string;
  impressions?: string;
  clicks?: string;
  inline_link_clicks?: string;
  reach?: string;
  frequency?: string;
  cpm?: string;
  cpc?: string;
  ctr?: string;
  purchase_roas?: GraphAction[];
  actions?: GraphAction[];
  action_values?: GraphAction[];
};
type GraphPage<T> = {
  data?: T[];
  paging?: { next?: string; cursors?: { after?: string } };
};
export type MetaHubObjectKind = "campaigns" | "adsets" | "ads";
export type MetaHubObject = MetaNamedObject & {
  status: string;
  campaignId?: string;
  adSetId?: string;
  conversions?: {
    purchases: number | null;
    purchaseValue: number | null;
    checkouts?: number;
    purchaseRoas?: number;
  };
  metrics: {
    spend: number | null;
    impressions: number | null;
    clicks: number | null;
    linkClicks?: number;
    reach?: number;
    frequency?: number;
    cpm?: number;
    cpc?: number;
    ctr?: number;
  } | null;
};
export type MetaAdAccount = {
  id: string;
  name: string;
  currency: string;
  timezone: string;
  active: boolean;
  business?: MetaNamedObject;
};
type Provider = (url: URL, init?: RequestInit) => Promise<Response>;
type GraphError = { error?: { code?: number; error_subcode?: number } };
type MetaAdsOperation =
  | "exchange_code"
  | "extend_token"
  | "inspect_token"
  | "list_accounts"
  | "list_hub_objects"
  | "list_pages"
  | "read_page_insights"
  | "read_profile"
  | "read_account_billing"
  | "read_insights";

export class MetaAdsProviderError extends Error {
  readonly operation: MetaAdsOperation;
  readonly httpStatus?: number;
  readonly providerCode?: number;
  readonly providerSubcode?: number;

  constructor(
    reason: string,
    operation: MetaAdsOperation,
    httpStatus?: number,
    providerCode?: number,
    providerSubcode?: number,
  ) {
    super(reason);
    this.operation = operation;
    this.httpStatus = httpStatus;
    this.providerCode = providerCode;
    this.providerSubcode = providerSubcode;
  }
}

export function adsAuthorizationUrl(config: MetaAdsConfig, state: string) {
  const url = new URL("/" + config.version + "/dialog/oauth", "https://www.facebook.com");
  const scopes = ["ads_read"];
  if (config.includePages || config.includePageInsights) scopes.push("pages_show_list");
  if (config.includePageInsights) scopes.push("read_insights", "pages_read_engagement");
  url.search = new URLSearchParams({
    client_id: config.appId,
    redirect_uri: config.redirect,
    response_type: "code",
    state,
    ...(config.configId
      ? { config_id: config.configId, override_default_response_type: "true" }
      : { scope: scopes.join(",") }),
  }).toString();
  return url;
}

export async function readMetaAdsGraph<T extends object>(
  config: MetaAdsConfig,
  operation: MetaAdsOperation,
  path: string,
  fields: Record<string, string>,
  request: Provider,
  token?: string,
  signal = AbortSignal.timeout(8000),
) {
  const url = new URL("/" + config.version + "/" + path, "https://graph.facebook.com");
  const proof = token ? createHmac("sha256", config.secret).update(token).digest("hex") : undefined;
  url.search = new URLSearchParams(
    proof && path !== "debug_token" ? { ...fields, appsecret_proof: proof } : fields,
  ).toString();
  let response: Response;
  let body: T & GraphError;
  try {
    response = await request(url, {
      headers: token ? { Authorization: "Bearer " + token } : {},
      cache: "no-store",
      redirect: "error",
      signal,
    });
    body = await response.json();
  } catch {
    throw new MetaAdsProviderError("unavailable", operation);
  }
  if (!body || typeof body !== "object") {
    throw new MetaAdsProviderError("unavailable", operation, response.status);
  }
  if (!response.ok || body.error) {
    const code = body.error?.code;
    const subcode = body.error?.error_subcode;
    let reason = "unavailable";
    if ([4, 17, 32, 341, 613, 80004].includes(code ?? 0) || response.status === 429) {
      reason = "rate_limit";
    } else if (code === 102 || code === 190 || response.status === 401) {
      reason = "expired";
    } else if (
      code === 3 ||
      code === 10 ||
      (code != null && code >= 200 && code <= 299) ||
      response.status === 403
    ) {
      reason = "permission";
    }
    throw new MetaAdsProviderError(
      reason,
      operation,
      response.status,
      Number.isSafeInteger(code) ? code : undefined,
      Number.isSafeInteger(subcode) ? subcode : undefined,
    );
  }
  return body;
}

export async function exchangeMetaAdsGrant(
  config: MetaAdsConfig,
  code: string,
  request: Provider = fetch,
  now = Date.now(),
) {
  const app = { client_id: config.appId, client_secret: config.secret };
  const exchange = (operation: MetaAdsOperation, fields: Record<string, string>) =>
    readMetaAdsGraph<{ access_token?: string; expires_in?: number }>(
      config,
      operation,
      "oauth/access_token",
      { ...app, ...fields },
      request,
    );
  const short = await exchange("exchange_code", { redirect_uri: config.redirect, code });
  if (typeof short.access_token !== "string" || !short.access_token) {
    throw new MetaAdsProviderError("missing_token", "exchange_code");
  }
  const long = await exchange("extend_token", {
    grant_type: "fb_exchange_token",
    fb_exchange_token: short.access_token,
  });
  if (typeof long.access_token !== "string" || !long.access_token) {
    throw new MetaAdsProviderError("missing_token", "extend_token");
  }
  const { data } = await readMetaAdsGraph<{
    data?: {
      app_id?: string;
      is_valid?: boolean;
      scopes?: string[];
      expires_at?: number;
      data_access_expires_at?: number;
    };
  }>(
    config,
    "inspect_token",
    "debug_token",
    { input_token: long.access_token },
    request,
    config.appId + "|" + config.secret,
  );
  if (!data?.is_valid || data.app_id !== config.appId || !data.scopes?.includes("ads_read")) {
    throw new MetaAdsProviderError("permission", "inspect_token");
  }

  const expiries = [data.expires_at, data.data_access_expires_at]
    .filter((value): value is number => typeof value === "number" && value > 0)
    .map((value) => value * 1000);
  if (typeof long.expires_in === "number" && long.expires_in > 0) {
    expiries.push(now + long.expires_in * 1000);
  }
  // An inspected token without a declared expiry still requires periodic reauthorization.
  const end = expiries.length ? Math.min(...expiries) : now + 60 * 60 * 1000;
  const expiry = new Date(end);
  if (!Number.isFinite(expiry.getTime()) || end <= now) {
    throw new MetaAdsProviderError("expired", "inspect_token");
  }
  return { token: long.access_token, expiresAt: expiry.toISOString() };
}

export const metaAdAccountId = /^act_[0-9]{1,32}$/;
const metaObjectId = /^[0-9]{1,32}$/;

function isMetaObjectId(value: unknown): value is string {
  return typeof value === "string" && metaObjectId.test(value);
}

function readMetaNamedObject(row?: { id?: unknown; name?: unknown } | null) {
  if (!isMetaObjectId(row?.id) || typeof row.name !== "string") return null;
  return { id: row.id, name: row.name.slice(0, 160) };
}

function isGraphCursor(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 2048;
}

function readNextCursor(
  paging: GraphPage<unknown>["paging"],
  operation: MetaAdsOperation,
  previous?: string,
) {
  if (!paging?.next) return null;
  const after = paging.cursors?.after;
  if (!isGraphCursor(after) || after === previous)
    throw new MetaAdsProviderError("unavailable", operation);
  return after;
}

export async function listMetaAdAccounts(
  config: MetaAdsConfig,
  token: string,
  request: Provider = fetch,
) {
  const accounts = new Map<string, MetaAdAccount>();
  const cursors = new Set<string>();
  const accountFields = "id,name,currency,timezone_name,account_status";
  const getPage = (fields: string, after?: string) =>
    readMetaAdsGraph<
      GraphPage<{
        id: string;
        name: string;
        currency: string;
        timezone_name: string;
        account_status: number;
        business?: MetaNamedObject;
      }>
    >(
      config,
      "list_accounts",
      "me/adaccounts",
      { fields, limit: "100", ...(after ? { after } : {}) },
      request,
      token,
    );
  let fields = accountFields + ",business{id,name}";
  let after: string | undefined;
  for (let page = 0; page < 5; page++) {
    const result = await getPage(fields, after).catch((error: unknown) => {
      if (
        fields === accountFields ||
        !(error instanceof MetaAdsProviderError) ||
        (error.message !== "permission" && error.providerCode !== 100)
      ) {
        throw error;
      }
      fields = accountFields;
      return getPage(fields, after);
    });
    if (!Array.isArray(result.data)) throw new Error("unavailable");
    for (const row of result.data) {
      if (
        !row ||
        !metaAdAccountId.test(row.id) ||
        typeof row.name !== "string" ||
        typeof row.currency !== "string" ||
        !/^[A-Z]{3}$/.test(row.currency) ||
        typeof row.timezone_name !== "string"
      )
        continue;
      const business = readMetaNamedObject(row.business);
      accounts.set(row.id, {
        id: row.id,
        name: row.name.slice(0, 160),
        currency: row.currency,
        timezone: row.timezone_name.slice(0, 80),
        active: row.account_status === 1,
        ...(business ? { business } : {}),
      });
    }
    if (!result.paging?.next) return [...accounts.values()];
    after = result.paging.cursors?.after;
    if (!after || cursors.has(after)) throw new Error("unavailable");
    cursors.add(after);
  }
  throw new Error("account_limit");
}

function isGraphDate(value: string) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export async function listMetaHubObjects(
  config: MetaAdsConfig,
  token: string,
  accountId: string,
  kind: MetaHubObjectKind,
  period: MetaAdsPeriod,
  options: { after?: string; campaignId?: string; adSetId?: string } = {},
  request: Provider = fetch,
) {
  const operation = "list_hub_objects";
  const { after, campaignId, adSetId } = options;
  if (
    !metaAdAccountId.test(accountId) ||
    !["campaigns", "adsets", "ads"].includes(kind) ||
    !isGraphDate(period.since) ||
    !isGraphDate(period.until) ||
    period.since > period.until ||
    (after !== undefined && !isGraphCursor(after)) ||
    (campaignId !== undefined && (kind === "campaigns" || !isMetaObjectId(campaignId))) ||
    (adSetId !== undefined && (kind !== "ads" || !isMetaObjectId(adSetId)))
  ) {
    throw new MetaAdsProviderError("permission", operation);
  }

  const fields = ["id", "name", "status", "effective_status"];
  if (kind !== "campaigns") fields.push("campaign_id");
  if (kind === "ads") fields.push("adset_id");
  const range = JSON.stringify({ since: period.since, until: period.until });
  fields.push(
    "insights.time_range(" +
      range +
      "){spend,impressions,clicks,actions,action_values,inline_link_clicks,reach,frequency,cpm,cpc,ctr,purchase_roas}",
  );

  const parentId = adSetId ?? campaignId;
  if (parentId) {
    const parent = await readMetaAdsGraph<{ account_id?: string; campaign_id?: string }>(
      config,
      operation,
      parentId,
      { fields: adSetId ? "account_id,campaign_id" : "account_id" },
      request,
      token,
    );
    if (
      parent.account_id !== accountId.slice(4) ||
      (adSetId && campaignId && parent.campaign_id !== campaignId)
    ) {
      throw new MetaAdsProviderError("permission", operation);
    }
  }

  const result = await readMetaAdsGraph<
    GraphPage<
      MetaNamedObject & {
        status?: string;
        effective_status?: string;
        campaign_id?: string;
        adset_id?: string;
        insights?: GraphPage<GraphInsight>;
      }
    >
  >(
    config,
    operation,
    (parentId ?? accountId) + "/" + kind,
    {
      fields: fields.join(","),
      limit: "50",
      ...(after ? { after } : {}),
    },
    request,
    token,
  );

  if (!Array.isArray(result.data)) throw new MetaAdsProviderError("unavailable", operation);
  const items: MetaHubObject[] = [];
  for (const row of result.data) {
    if (!row) continue;
    const object = readMetaNamedObject(row);
    if (!object) continue;
    if (campaignId && row.campaign_id !== campaignId) continue;
    if (adSetId && row.adset_id !== adSetId) continue;

    const status = row.effective_status || row.status;
    const insights = row.insights?.data;
    const insight = Array.isArray(insights) && insights.length === 1 ? insights[0] : null;
    const purchases = purchaseMetric(insight?.actions);
    const purchaseValue = purchaseMetric(insight?.action_values);
    const purchaseRoas = purchaseMetric(insight?.purchase_roas);
    const checkouts = actionMetric(insight?.actions, [
      "omni_initiated_checkout",
      "initiate_checkout",
      "offsite_conversion.fb_pixel_initiate_checkout",
    ]);
    const metrics = parseHubInsight(insight);
    items.push({
      ...object,
      status: typeof status === "string" ? status.slice(0, 40) : "UNKNOWN",
      ...(isMetaObjectId(row.campaign_id) ? { campaignId: row.campaign_id } : {}),
      ...(isMetaObjectId(row.adset_id) ? { adSetId: row.adset_id } : {}),
      ...(purchases !== null ||
      purchaseValue !== null ||
      purchaseRoas !== null ||
      checkouts !== null
        ? {
            conversions: {
              purchases,
              purchaseValue,
              ...(checkouts !== null ? { checkouts } : {}),
              ...(purchaseRoas !== null ? { purchaseRoas } : {}),
            },
          }
        : {}),
      metrics,
    });
  }
  return { items, nextCursor: readNextCursor(result.paging, operation, after) };
}

export async function listMetaHubPages(
  config: MetaAdsConfig,
  token: string,
  request: Provider = fetch,
) {
  const operation = "list_pages";
  const pages = new Map<string, MetaHubPage>();
  const pageTokens = new Map<string, string>();
  const cursors = new Set<string>();
  const getPage = (fields: string, after: string | null) =>
    readMetaAdsGraph<GraphPage<MetaNamedObject & { access_token?: string; tasks?: string[] }>>(
      config,
      operation,
      "me/accounts",
      { fields, limit: "100", ...(after ? { after } : {}) },
      request,
      token,
    );
  const basicFields = "id,name";
  let fields = config.includePageInsights ? basicFields + ",access_token,tasks" : basicFields;
  let after: string | null = null;
  for (let page = 0; page < 5; page++) {
    const result = await getPage(fields, after).catch((error: unknown) => {
      if (
        fields === basicFields ||
        !(error instanceof MetaAdsProviderError) ||
        (error.message !== "permission" && error.providerCode !== 100)
      ) {
        throw error;
      }
      fields = basicFields;
      return getPage(fields, after);
    });
    if (!Array.isArray(result.data)) throw new MetaAdsProviderError("unavailable", operation);
    for (const row of result.data) {
      const object = readMetaNamedObject(row);
      if (!object) continue;
      pages.set(object.id, object);
      if (
        fields !== basicFields &&
        typeof row.access_token === "string" &&
        row.access_token &&
        Array.isArray(row.tasks) &&
        row.tasks.includes("ANALYZE")
      ) {
        pageTokens.set(object.id, row.access_token);
      }
    }
    after = readNextCursor(result.paging, operation, after ?? undefined);
    if (!after) break;
    if (cursors.has(after)) throw new MetaAdsProviderError("unavailable", operation);
    cursors.add(after);
  }
  if (after) throw new MetaAdsProviderError("account_limit", operation);

  const eligiblePages = [...pageTokens];
  const signal = AbortSignal.timeout(8000);
  const concurrency = Math.min(eligiblePages.length, 5);
  await Promise.all(
    Array.from({ length: concurrency }, async (_, start) => {
      for (
        let index = start;
        index < eligiblePages.length && !signal.aborted;
        index += concurrency
      ) {
        const [id, pageToken] = eligiblePages[index];
        const page = pages.get(id);
        if (!page) continue;
        const engagement = await readPageEngagement(config, id, pageToken, request, signal);
        if (engagement !== undefined) page.engagement7d = engagement;
      }
    }),
  );
  return [...pages.values()];
}

async function readPageEngagement(
  config: MetaAdsConfig,
  pageId: string,
  pageToken: string,
  request: Provider,
  signal: AbortSignal,
) {
  const metric = "page_post_engagements";
  const period = "week";
  const result = await readMetaAdsGraph<
    GraphPage<{
      name?: string;
      period?: string;
      values?: { end_time?: string; value?: number }[];
    }>
  >(
    config,
    "read_page_insights",
    pageId + "/insights",
    { metric, period },
    request,
    pageToken,
    signal,
  ).catch(() => undefined);
  if (!Array.isArray(result?.data)) return undefined;
  const values = result.data.find((row) => row?.name === metric && row.period === period)?.values;
  if (!Array.isArray(values)) return undefined;

  let latest = -Infinity;
  let engagement: number | undefined;
  for (const sample of values) {
    if (typeof sample?.end_time !== "string") continue;
    const end = Date.parse(sample.end_time);
    if (!Number.isFinite(end) || end <= latest) continue;
    latest = end;
    const count = sample.value;
    engagement =
      typeof count === "number" && Number.isSafeInteger(count) && count >= 0 ? count : undefined;
  }
  return engagement;
}

export async function readMetaHubProfile(
  config: MetaAdsConfig,
  token: string,
  request: Provider = fetch,
) {
  const operation = "read_profile";
  const row = await readMetaAdsGraph<Partial<MetaNamedObject>>(
    config,
    operation,
    "me",
    { fields: "id,name" },
    request,
    token,
  );
  const profile = readMetaNamedObject(row);
  if (!profile) throw new MetaAdsProviderError("unavailable", operation);
  return profile;
}

export async function readMetaAdSpend(
  config: MetaAdsConfig,
  token: string,
  account: string,
  period: MetaAdsPeriod,
  request: Provider = fetch,
  campaign?: string,
) {
  if (campaign && !isMetaObjectId(campaign)) throw new Error("permission");
  if (!metaAdAccountId.test(account)) throw new Error("permission");
  const result = await readMetaAdsGraph<GraphPage<GraphInsight>>(
    config,
    "read_insights",
    account + "/insights",
    {
      fields: "spend,impressions,clicks,reach,frequency,inline_link_clicks,actions,action_values",
      ...(campaign
        ? {
            filtering: JSON.stringify([
              { field: "campaign.id", operator: "IN", value: [campaign] },
            ]),
          }
        : {}),
      level: "account",
      time_range: JSON.stringify(period),
    },
    request,
    token,
  );
  if (!Array.isArray(result.data) || result.data.length > 1) throw new Error("unavailable");
  const row = result.data[0];
  if (!row) return null;
  const metrics = parseGraphInsight(row);
  if (!metrics) throw new Error("unavailable");
  return metrics;
}

function graphNumber(value: unknown, integer = false) {
  if (typeof value !== "string" || !/^\d+(?:\.\d+)?$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && (!integer || Number.isSafeInteger(parsed)) ? parsed : null;
}

function actionMetric(actions: GraphAction[] | undefined, types: string[]) {
  if (!Array.isArray(actions)) return null;
  for (const type of types) {
    const match = actions.find((item) => item?.action_type === type);
    if (match) return graphNumber(match.value);
  }
  return null;
}

function purchaseMetric(actions: GraphAction[] | undefined) {
  return actionMetric(actions, [
    "omni_purchase",
    "purchase",
    "offsite_conversion.fb_pixel_purchase",
  ]);
}

function parseHubInsight(row?: GraphInsight | null): MetaHubObject["metrics"] {
  if (!row) return null;
  const base = {
    spend: graphNumber(row.spend),
    impressions: graphNumber(row.impressions, true),
    clicks: graphNumber(row.clicks, true),
  };
  const extra = {
    linkClicks: graphNumber(row.inline_link_clicks, true),
    reach: graphNumber(row.reach, true),
    frequency: graphNumber(row.frequency),
    cpm: graphNumber(row.cpm),
    cpc: graphNumber(row.cpc),
    ctr: graphNumber(row.ctr),
  };
  const observed = Object.entries(extra).filter(([, value]) => value !== null);
  if (Object.values(base).every((value) => value === null) && !observed.length) return null;
  return { ...base, ...Object.fromEntries(observed) };
}

function parseGraphInsight(row: GraphInsight) {
  const spend = graphNumber(row.spend);
  const impressions = graphNumber(row.impressions, true);
  const clicks = graphNumber(row.clicks, true);
  if (spend === null || impressions === null || clicks === null) return null;
  const fields = {
    reach: graphNumber(row.reach, true),
    frequency: graphNumber(row.frequency),
    linkClicks: graphNumber(row.inline_link_clicks, true),
    views: actionMetric(row.actions, ["landing_page_view"]),
    leads: actionMetric(row.actions, [
      "lead",
      "onsite_conversion.lead_grouped",
      "offsite_conversion.fb_pixel_lead",
    ]),
    cart: actionMetric(row.actions, [
      "omni_add_to_cart",
      "add_to_cart",
      "offsite_conversion.fb_pixel_add_to_cart",
    ]),
    checkout: actionMetric(row.actions, [
      "omni_initiated_checkout",
      "initiate_checkout",
      "offsite_conversion.fb_pixel_initiate_checkout",
    ]),
    metaPurchases: purchaseMetric(row.actions),
    metaValue: purchaseMetric(row.action_values),
  };
  return {
    spend,
    impressions,
    clicks,
    ...(Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== null)) as Partial<
      Record<keyof typeof fields, number>
    >),
  };
}

export function sealMetaAdsToken(token: string, key: Buffer, accountBinding: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(accountBinding));
  const data = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return [
    "v1",
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    data.toString("base64url"),
  ].join(".");
}

export function openMetaAdsToken(value: string, key: Buffer, accountBinding: string) {
  const [version, iv, tag, data, extra] = value.split(".");
  if (version !== "v1" || !iv || !tag || !data || extra !== undefined)
    throw new Error("unavailable");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAAD(Buffer.from(accountBinding));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(data, "base64url")),
    decipher.final(),
  ]).toString();
}
