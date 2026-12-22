import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { deleteCookie, getCookie, getRequest, setCookie } from "@tanstack/react-start/server";
import { hashSalesKey, salesService } from "@/lib/sales.server";
import { readMetaBillingSnapshot } from "./meta-billing";
import { trackingToken } from "./attribution";
import { adsOAuthCallback, adsOAuthHost, adsOAuthProviderState } from "./ads-oauth-origin.server";
import { mergeMetaAccounts, metaHandoff, validMetaHandoff } from "./meta-hub";
import {
  adsSelectionView,
  saveAdsSelection,
  type PendingSelection,
} from "./ads-account-selection.server";
import {
  adsAuthorizationUrl,
  exchangeMetaAdsGrant,
  listMetaAdAccounts,
  listMetaHubObjects,
  listMetaHubPages,
  readMetaHubProfile,
  MetaAdsProviderError,
  openMetaAdsToken,
  readMetaAdSpend,
  readMetaAdsGraph,
  sealMetaAdsToken,
  type MetaAdAccount,
  type MetaHubPage,
} from "./meta-ads";

const callback = "/api/vendas/ads/meta/callback";
const cookie = "scalehot-meta-ads-state";
const maxAge = 600;
const hubPath = "/vendas/meta";

type HubProfile = {
  id: string;
  name: string;
  appId: string;
  token: string;
  expiresAt: string;
  accounts: MetaAdAccount[];
};
type HubSelection = PendingSelection<MetaAdAccount> & { profiles?: HubProfile[] };

function config() {
  if (process.env.SCALEHOT_META_ADS_ENABLED !== "1") return null;
  const dedicated =
    process.env.SCALEHOT_META_ADS_APP_ID || process.env.SCALEHOT_META_ADS_APP_SECRET;
  const appId = dedicated ? process.env.SCALEHOT_META_ADS_APP_ID : process.env.META_APP_ID;
  const secret = dedicated ? process.env.SCALEHOT_META_ADS_APP_SECRET : process.env.META_APP_SECRET;
  const version = process.env.META_GRAPH_API_VERSION;
  const configId = process.env.SCALEHOT_META_ADS_CONFIG_ID;
  const includePages = process.env.SCALEHOT_META_ADS_PAGE_READ === "1";
  const includePageInsights = process.env.SCALEHOT_META_ADS_PAGE_INSIGHTS === "1";
  const origin = process.env.APP_BASE_URL;
  const key = Buffer.from(process.env.SCALEHOT_META_ADS_ENCRYPTION_KEY || "", "base64");
  if (
    !appId ||
    !/^[0-9]{1,32}$/.test(appId) ||
    !secret ||
    !version ||
    !/^v[0-9]+\.[0-9]+$/.test(version) ||
    !origin ||
    (configId !== undefined && !/^\d{1,32}$/.test(configId)) ||
    key.length !== 32
  )
    return null;
  try {
    const base = new URL(origin);
    if (
      base.protocol !== "https:" &&
      !(base.hostname === "127.0.0.1" && process.env.NODE_ENV !== "production")
    )
      return null;
    return {
      appId,
      secret,
      version,
      configId,
      includePages,
      includePageInsights,
      redirect: new URL(callback, base.origin).href,
      key,
      secure: base.protocol === "https:",
    };
  } catch {
    return null;
  }
}

const cookieOptions = (secure: boolean) => ({
  path: callback,
  httpOnly: true,
  secure,
  sameSite: "lax" as const,
});

export function createMetaAdsHandoff(userId: string) {
  const settings = config();
  if (!settings) throw new Error("A conexão de anúncios ainda não foi configurada.");
  const requestUrl = new URL(getRequest().url);
  if (!adsOAuthHost(requestUrl, settings.redirect)) {
    throw new Error("Abra a Mousefy no domínio oficial para gerar o link da Meta.");
  }
  const url = new URL(hubPath, requestUrl.origin);
  url.searchParams.set("metaLink", metaHandoff(settings.key, userId));
  return url.href;
}

export async function startMetaAds(userId: string, hub = false, handoff?: string, pages = false) {
  const settings = config();
  if (!settings) throw new Error("A conexão de anúncios ainda não foi configurada.");
  const host = adsOAuthHost(new URL(getRequest().url), settings.redirect);
  if (!host) throw new Error("Abra a Mousefy no domínio oficial para conectar a Meta.");
  if (handoff && !validMetaHandoff(settings.key, userId, handoff)) {
    throw new Error("Este link expirou ou pertence a outra conta Mousefy. Gere um novo link.");
  }
  const state = randomBytes(32).toString("base64url");
  const pending = await salesService.from("sales_meta_ads_connections").upsert(
    {
      user_id: userId,
      state_hash: hashSalesKey(state),
      state_expires_at: new Date(Date.now() + maxAge * 1000).toISOString(),
      state_claimed_at: null,
      pending_selection: null,
      hub_revision: randomUUID(),
    },
    { onConflict: "user_id" },
  );
  if (pending.error) throw new Error("Não foi possível iniciar a conexão com a Meta.");
  const options = { ...cookieOptions(host === "platform" || settings.secure), maxAge };
  setCookie(cookie, state, options);
  setCookie(cookie + "-hub", hub ? "1" : "0", options);
  return adsAuthorizationUrl(
    { ...settings, includePages: pages || settings.includePages },
    adsOAuthProviderState(state, host, settings.redirect, settings.key),
  ).href;
}

export async function finishMetaAds(request: Request) {
  const hub = getCookie(cookie + "-hub") === "1";
  const redirect = (result: string) =>
    new Response(null, {
      status: 303,
      headers: {
        Location: (hub ? hubPath : "/vendas/conexoes") + "?meta=" + result,
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      },
    });
  const settings = config();
  if (!settings) return redirect("configuration");
  const url = new URL(request.url);
  const { state, relay } = adsOAuthCallback(url, settings.redirect, settings.key);
  if (relay) return relay;
  const params = url.searchParams;
  const stored = getCookie(cookie);
  if (
    !state ||
    !stored ||
    !trackingToken.test(stored) ||
    !timingSafeEqual(Buffer.from(state), Buffer.from(stored))
  )
    return redirect("session");
  deleteCookie(cookie, cookieOptions(url.protocol === "https:"));
  deleteCookie(cookie + "-hub", cookieOptions(url.protocol === "https:"));
  let stage = "claim_oauth_state";
  try {
    const stateHash = hashSalesKey(state);
    const pending = await salesService.rpc("sales_meta_ads_claim_state", { p_hash: stateHash });
    if (pending.error || !pending.data) return redirect("session");
    if (params.has("error")) return redirect("denied");
    const code = params.get("code");
    if (!code || code.length > 4096) return redirect("session");
    stage = "exchange_grant";
    const grant = await exchangeMetaAdsGrant(settings, code);
    stage = "load_ad_accounts";
    const accounts = await listMetaAdAccounts(settings, grant.token);
    if (!accounts.length) return redirect("empty");
    stage = "save_connection";
    const owner = pending.data;
    const identity = await readMetaHubProfile(settings, grant.token);
    const row = await storedConnection(owner);
    if (!row) return redirect("session");
    let existing = profilesFor(row).filter((profile) => profile.appId === settings.appId);
    const previous = existing.find(({ id }) => id === "legacy");
    if (previous && Date.parse(previous.expiresAt) > Date.now()) {
      const legacyIdentity = await readMetaHubProfile(
        settings,
        profileToken(previous, owner, settings),
      ).catch(() => null);
      if (legacyIdentity) {
        existing = existing.map((profile) =>
          profile === previous ? { ...profile, ...legacyIdentity } : profile,
        );
      }
    }
    const current = existing.find(({ id }) => id === identity.id);
    const next: HubProfile = {
      ...identity,
      appId: settings.appId,
      token: sealMetaAdsToken(grant.token, settings.key, owner + ":" + settings.appId),
      expiresAt: grant.expiresAt,
      accounts,
    };
    const profiles = [...existing.filter(({ id }) => id !== identity.id), next];
    const enabled = [
      ...row.accounts.map(({ id }) => id),
      ...accounts
        .filter(({ id }) => !current?.accounts.some((account) => account.id === id))
        .map(({ id }) => id),
    ];
    const selected = mergeMetaAccounts(usableProfiles(profiles, settings.appId), enabled);
    const condition = (query: ReturnType<typeof profileUpdate>) =>
      query
        .eq("state_hash", stateHash)
        .not("state_claimed_at", "is", null)
        .gt("state_expires_at", new Date().toISOString());
    const saved = await condition(
      profileUpdate(owner, row.hub_revision, profileValues(profiles, selected, settings.appId)),
    )
      .select("user_id")
      .maybeSingle();
    if (!saved.error) return redirect(saved.data ? "connected" : "session");
    if (!isQuotaError(saved.error)) return redirect("unavailable");

    const staged: HubSelection = {
      id: randomUUID(),
      expiresAt: new Date(
        Math.min(Date.now() + 15 * 60_000, Date.parse(grant.expiresAt)),
      ).toISOString(),
      clientId: settings.appId,
      encryptedCredential: next.token,
      tokenExpiry: grant.expiresAt,
      accounts: selected,
      profiles,
    };
    const selection = await condition(
      profileUpdate(owner, row.hub_revision, {
        ...resetAttempt,
        pending_selection: staged,
      }),
    )
      .select("user_id")
      .maybeSingle();
    return redirect(!selection.error && selection.data ? "select_accounts" : "session");
  } catch (error) {
    console.warn("[scalehot] Meta Ads OAuth failed", {
      stage,
      ...(error instanceof MetaAdsProviderError && {
        operation: error.operation,
        reason: error.message,
        status: error.httpStatus,
        code: error.providerCode,
        subcode: error.providerSubcode,
      }),
    });
    return redirect(
      error instanceof Error && error.message === "permission" ? "denied" : "unavailable",
    );
  }
}

type StoredConnection = {
  app_id: string | null;
  token_ciphertext: string | null;
  token_expires_at: string | null;
  accounts: MetaAdAccount[];
  connected_at: string | null;
  pending_selection: HubSelection | null;
  hub_profiles: HubProfile[];
  hub_revision: string;
};

async function storedConnection(userId: string) {
  const { data, error } = await salesService
    .from("sales_meta_ads_connections")
    .select(
      "app_id,token_expires_at,accounts,connected_at,token_ciphertext,pending_selection,hub_profiles,hub_revision",
    )
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error("Não foi possível carregar a conexão de anúncios.");
  return data as StoredConnection | null;
}

function profilesFor(row: StoredConnection) {
  if (row.hub_profiles.length) return row.hub_profiles;
  if (!row.connected_at || !row.app_id || !row.token_ciphertext || !row.token_expires_at) return [];
  return [
    {
      id: "legacy",
      name: "Perfil conectado",
      appId: row.app_id,
      token: row.token_ciphertext,
      expiresAt: row.token_expires_at,
      accounts: row.accounts,
    },
  ];
}

function usableProfiles(profiles: HubProfile[], appId: string) {
  return profiles.filter(
    (profile) => profile.appId === appId && Date.parse(profile.expiresAt) > Date.now(),
  );
}

function profileToken(
  profile: HubProfile,
  userId: string,
  settings: NonNullable<ReturnType<typeof config>>,
) {
  return openMetaAdsToken(profile.token, settings.key, userId + ":" + profile.appId);
}

const resetAttempt = {
  state_hash: null,
  state_expires_at: null,
  state_claimed_at: null,
  pending_selection: null,
};

function profileValues(profiles: HubProfile[], accounts: MetaAdAccount[], appId: string) {
  return {
    ...resetAttempt,
    accounts,
    connected_at: profiles.length ? new Date().toISOString() : null,
    app_id: profiles.length ? appId : null,
    token_ciphertext: null,
    token_expires_at: null,
    hub_profiles: profiles,
  };
}

function profileUpdate(userId: string, revision: string, values: Record<string, unknown>) {
  return salesService
    .from("sales_meta_ads_connections")
    .update({ ...values, hub_revision: randomUUID() })
    .eq("user_id", userId)
    .eq("hub_revision", revision);
}

const isQuotaError = (error: { code: string; message: string } | null) =>
  error?.code === "P0001" && error.message === "mousefy_ads_quota";

export async function metaAdsStatus(userId: string) {
  const settings = config();
  if (!settings)
    return { status: "unconfigured", accounts: [], selection: null, profiles: [] } as const;
  const row = await storedConnection(userId);
  const selection = await adsSelectionView(
    "meta",
    userId,
    settings.appId,
    row?.pending_selection,
    row?.accounts ?? [],
  );
  const profiles = row ? profilesFor(row) : [];
  const usable = usableProfiles(profiles, settings.appId);
  const publicProfiles = profiles.map(({ id, name, accounts }) => ({
    id,
    name,
    accounts,
    expired: !usable.some((profile) => profile.id === id),
  }));
  if (!row || !profiles.length)
    return { status: "disconnected", accounts: [], selection, profiles: publicProfiles } as const;
  if (!usable.length)
    return { status: "expired", accounts: [], selection, profiles: publicProfiles } as const;
  // Legacy connections stay readable until the next successful connection.
  const accounts = row.hub_profiles.length
    ? mergeMetaAccounts(
        usable,
        row.accounts.map(({ id }) => id),
      )
    : row.accounts;
  return { status: "connected", accounts, selection, profiles: publicProfiles } as const;
}

export async function selectMetaAdsAccounts(userId: string, id: string, ids: string[]) {
  const settings = config();
  if (!settings) throw new Error("A conexão de anúncios ainda não foi configurada.");
  const row = await storedConnection(userId);
  const pending = row?.pending_selection;
  if (!row || !pending?.profiles) return saveAdsSelection("meta", userId, settings.appId, id, ids);
  const now = new Date().toISOString();
  if (pending.id !== id || pending.clientId !== settings.appId || pending.expiresAt <= now)
    throw new Error("A autorização expirou. Reconecte para selecionar as contas.");
  if (
    new Set(ids).size !== ids.length ||
    ids.some((id) => !pending.accounts.some((account) => account.id === id))
  ) {
    throw new Error("Selecione somente contas da autorização atual.");
  }
  const profiles = usableProfiles(pending.profiles, settings.appId);
  const accounts = mergeMetaAccounts(profiles, ids);
  if (accounts.length !== ids.length)
    throw new Error("Uma das contas perdeu o acesso. Reconecte para continuar.");
  const saved = await profileUpdate(
    userId,
    row.hub_revision,
    profileValues(pending.profiles, accounts, settings.appId),
  )
    .eq("pending_selection->>id", id)
    .gt("pending_selection->>expiresAt", now)
    .select("user_id")
    .maybeSingle();
  if (isQuotaError(saved.error))
    throw new Error("Você atingiu o limite de contas de anúncio do seu plano.");
  if (saved.error || !saved.data)
    throw new Error("Não foi possível salvar a seleção. Tente novamente.");
  return true;
}

export async function updateMetaHubAccounts(
  userId: string,
  action: { ids: string[]; enabled: boolean } | { profile: string },
) {
  const settings = config();
  const row = settings && (await storedConnection(userId));
  if (!settings || !row) throw new Error("Conecte um perfil da Meta primeiro.");
  let profiles = profilesFor(row);
  const enabled = new Set(row.accounts.map(({ id }) => id));
  if ("profile" in action) {
    if (!profiles.some(({ id }) => id === action.profile))
      throw new Error("Perfil não encontrado.");
    profiles = profiles.filter(({ id }) => id !== action.profile);
  } else {
    const usable = usableProfiles(profiles, settings.appId);
    if (
      action.ids.some(
        (id) =>
          !usable.some(({ accounts }) =>
            accounts.some((account) => account.id === id && account.active),
          ),
      )
    )
      throw new Error("Selecione somente contas disponíveis neste perfil.");
    for (const id of action.ids) {
      if (action.enabled) enabled.add(id);
      else enabled.delete(id);
    }
  }
  const accounts = mergeMetaAccounts(usableProfiles(profiles, settings.appId), [...enabled]);
  const saved = await profileUpdate(
    userId,
    row.hub_revision,
    profileValues(profiles, accounts, settings.appId),
  )
    .select("user_id")
    .maybeSingle();
  if (isQuotaError(saved.error))
    throw new Error("Você atingiu o limite de contas de anúncio do seu plano.");
  if (saved.error || !saved.data)
    throw new Error("A conexão mudou. Atualize a página e tente novamente.");
  return true;
}

export async function removeMetaAds(userId: string) {
  const { error } = await salesService
    .from("sales_meta_ads_connections")
    .delete()
    .eq("user_id", userId);
  if (error) throw new Error("Não foi possível desconectar a Meta.");
  return true;
}

async function accountAccess(userId: string, accountId: string) {
  const settings = config();
  if (!settings) throw new Error("A conexão de anúncios ainda não foi configurada.");
  const row = await storedConnection(userId);
  const account = row?.accounts.find(({ id }) => id === accountId);
  const profiles = row ? usableProfiles(profilesFor(row), settings.appId) : [];
  const profile = profiles.find(({ accounts }) =>
    accounts.some(({ id, active }) => id === accountId && (active || !row?.hub_profiles.length)),
  );
  if (!account || !profile)
    throw new Error("Reconecte ou ative a conta Meta para consultar seus dados.");
  return { settings, account, token: profileToken(profile, userId, settings) };
}

function accountDay(timeZone: string, offset: number) {
  const localToday = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
  });
  const [year, month, day] = ["year", "month", "day"].map((part) =>
    Number(localToday.formatToParts().find(({ type }) => type === part)?.value),
  );
  return new Date(Date.UTC(year, month - 1, day + offset)).toISOString().slice(0, 10);
}

function metaReadError(error: unknown, fallback: string) {
  const code = error instanceof Error ? error.message : "";
  if (code === "permission" || code === "expired")
    return new Error("A Meta retirou o acesso. Reconecte o perfil para continuar.");
  if (code === "rate_limit")
    return new Error("A Meta limitou a consulta agora. Tente novamente mais tarde.");
  return new Error(fallback);
}

export async function metaAdsReport(
  userId: string,
  accountId: string,
  range: number | { since: string; until: string },
  campaign?: string,
) {
  const { settings, account, token } = await accountAccess(userId, accountId);
  try {
    const { since, until } =
      typeof range === "number"
        ? { since: accountDay(account.timezone, -range), until: accountDay(account.timezone, -1) }
        : range;
    return {
      account,
      since,
      until,
      totals: await readMetaAdSpend(settings, token, account.id, { since, until }, fetch, campaign),
    };
  } catch (error) {
    throw metaReadError(error, "Não foi possível consultar os gastos da Meta.");
  }
}

export async function metaAccountBilling(userId: string, accountId: string) {
  const { settings, account, token } = await accountAccess(userId, accountId);
  try {
    const row = await readMetaAdsGraph<{
      currency?: unknown;
      balance?: unknown;
      amount_spent?: unknown;
      spend_cap?: unknown;
    }>(
      settings,
      "read_account_billing",
      account.id,
      { fields: "currency,balance,amount_spent,spend_cap" },
      fetch,
      token,
    );
    const snapshot = readMetaBillingSnapshot(row);
    const period = {
      since: accountDay(account.timezone, -3),
      until: accountDay(account.timezone, -1),
    };
    const historical = await readMetaAdSpend(settings, token, account.id, period).catch(() => null);
    const decimalPlaces = snapshot.currency
      ? (new Intl.NumberFormat("pt-BR", {
          style: "currency",
          currency: snapshot.currency,
        }).resolvedOptions().maximumFractionDigits ?? 2)
      : 2;
    const dailySpendMinor =
      snapshot.currency === account.currency && historical && historical.spend != null
        ? Math.round((historical.spend * 10 ** decimalPlaces) / 3)
        : null;
    return {
      ...snapshot,
      decimalPlaces,
      dailySpendMinor,
      checkedAt: new Date().toISOString(),
      business: account.business?.name ?? null,
    };
  } catch (error) {
    throw metaReadError(error, "Não foi possível consultar os dados de cobrança na Meta.");
  }
}

export async function metaHubRows(
  userId: string,
  input: {
    account: string;
    kind: "campaigns" | "adsets" | "ads";
    days: number;
    after?: string;
    campaignId?: string;
    adSetId?: string;
  },
) {
  const { settings, account, token } = await accountAccess(userId, input.account);
  try {
    const period = {
      since: accountDay(account.timezone, 1 - input.days),
      until: accountDay(account.timezone, 0),
    };
    const { items, nextCursor } = await listMetaHubObjects(
      settings,
      token,
      account.id,
      input.kind,
      period,
      input,
    );
    return {
      rows: items.map(({ metrics, conversions, adSetId, ...item }) => ({
        ...item,
        adsetId: adSetId,
        spend: metrics?.spend ?? null,
        purchases: conversions?.purchases ?? null,
        purchaseValue: conversions?.purchaseValue ?? null,
        checkouts: conversions?.checkouts ?? null,
        purchaseRoas: conversions?.purchaseRoas ?? null,
        clicks: metrics?.clicks ?? null,
        impressions: metrics?.impressions ?? null,
        linkClicks: metrics?.linkClicks ?? null,
        reach: metrics?.reach ?? null,
        frequency: metrics?.frequency ?? null,
        cpm: metrics?.cpm ?? null,
        cpc: metrics?.cpc ?? null,
        ctr: metrics?.ctr ?? null,
      })),
      next: nextCursor,
      currency: account.currency,
    };
  } catch (error) {
    throw metaReadError(error, "Não foi possível consultar esta lista da Meta.");
  }
}

export async function metaHubPages(userId: string) {
  const settings = config();
  const row = settings && (await storedConnection(userId));
  if (!settings || !row) return { pages: [], needsPermission: false };
  const profiles = usableProfiles(profilesFor(row), settings.appId);
  const pages = new Map<string, MetaHubPage>();
  let needsPermission = false;
  for (const profile of profiles) {
    try {
      for (const page of await listMetaHubPages(
        settings,
        profileToken(profile, userId, settings),
      )) {
        if (!pages.has(page.id) || page.engagement7d !== undefined) pages.set(page.id, page);
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : "";
      if (reason !== "permission" && reason !== "expired")
        throw metaReadError(error, "Não foi possível consultar as páginas da Meta.");
      needsPermission = true;
    }
  }
  return { pages: [...pages.values()], needsPermission };
}
