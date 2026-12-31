import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { decryptInstagramToken, encryptInstagramToken } from "./instagram-oauth.server";
import {
  exchangeSocialCode,
  refreshSocialGrant,
  SocialGrantError,
  socialAuthorizationUrl,
  socialOAuthConfig,
  socialProviders,
  socialStateHash,
  type SocialProvider,
} from "./social-oauth-protocol.server";

import { isSocialProviderAvailable } from "./social-availability";
import { isTikTokOAuthPilotAllowed } from "./tiktok-oauth-pilot.server";

const db = supabaseAdmin as unknown as SupabaseClient;
const states = "social_oauth_states";
const accounts = "social_oauth_connections";
const ttl = 600;
const accountFields =
  "id,workspace_id,provider,provider_account_id,display_name,username,expires_at,refresh_expires_at,refresh_ciphertext,scopes";
type ConnectionRow = {
  id: string;
  workspace_id: string;
  provider: SocialProvider;
  provider_account_id: string;
  display_name: string;
  username: string | null;
  expires_at: string;
  refresh_expires_at: string | null;
  refresh_ciphertext: string | null;
  scopes: string[];
};

function publicAccount(row: ConnectionRow) {
  const canRefresh =
    row.refresh_ciphertext &&
    (!row.refresh_expires_at || Date.parse(row.refresh_expires_at) > Date.now());
  return {
    id: row.id,
    provider: row.provider,
    providerAccountId: row.provider_account_id,
    displayName: row.display_name,
    username: row.username,
    expiresAt: row.expires_at,
    status:
      Date.parse(row.expires_at) > Date.now()
        ? ("connected" as const)
        : canRefresh
          ? ("refreshable" as const)
          : ("reconnect_required" as const),
  };
}

function socialOAuthStateHash(state: string, verifier: string, pilot: boolean) {
  return socialStateHash(pilot ? `tiktok-pilot.${state}.${verifier}` : `${state}.${verifier}`);
}

export function socialOAuthCookie(provider: SocialProvider, state: string, pilot = false) {
  const path = `/api/social/${provider}/oauth/callback`;
  const secure = socialOAuthConfig(provider).callbackUrl.protocol === "https:";
  return {
    name: `mousefy-social-${provider}-${pilot ? "pilot-" : ""}${state}`,
    options: { httpOnly: true, sameSite: "lax" as const, path, secure, maxAge: ttl },
  };
}

export async function beginSocialOAuth(
  provider: SocialProvider,
  workspaceId: string,
  userId: string,
  origin: string,
  pilot = false,
) {
  if (pilot) {
    if (provider !== "tiktok" || !(await isTikTokOAuthPilotAllowed(workspaceId, userId))) {
      throw new Error("Acesso à operação indisponível.");
    }
    await assertSocialOAuthAccess(workspaceId, userId);
  }
  const config = socialOAuthConfig(provider);
  if (config.callbackUrl.origin !== origin) {
    throw new Error("Abra a Mousefy no domínio configurado para conectar essa conta.");
  }
  const state = Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString("base64url");
  const verifier = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
  const hash = await socialOAuthStateHash(state, verifier, pilot);
  const now = new Date();
  // Clean expired states while a new authorization is being initiated.
  await db.from(states).delete().lte("expires_at", now.toISOString());
  const { error } = await db.from(states).insert({
    state_hash: hash,
    provider,
    user_id: userId,
    workspace_id: workspaceId,
    expires_at: new Date(now.getTime() + ttl * 1000).toISOString(),
  });
  if (error) throw new Error("Não foi possível iniciar a conexão.");
  const challenge = Buffer.from(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
  ).toString("base64url");
  return { state, verifier, authorizationUrl: socialAuthorizationUrl(config, state, challenge) };
}

export async function consumeSocialState(
  provider: SocialProvider,
  state: string,
  verifier: string,
  pilot = false,
) {
  const { data, error } = await db
    .from(states)
    .delete()
    .eq("state_hash", await socialOAuthStateHash(state, verifier, pilot))
    .eq("provider", provider)
    .gt("expires_at", new Date().toISOString())
    .select("workspace_id,user_id")
    .maybeSingle();
  if (error) throw new Error("A verificação da conexão não pôde ser concluída.");
  return data as { workspace_id: string; user_id: string } | null;
}

function binding(
  workspaceId: string,
  provider: SocialProvider,
  account: string,
  kind: "access" | "refresh",
) {
  return JSON.stringify(["social-oauth", workspaceId, provider, account, kind]);
}

async function assertSocialOAuthAccess(workspaceId: string, userId: string) {
  const check = await db.rpc("can_manage_social_oauth", {
    p_workspace_id: workspaceId,
    p_user_id: userId,
  });
  if (check.error || check.data !== true) throw new Error("Acesso à operação indisponível.");
}

export async function finishSocialOAuth(
  provider: SocialProvider,
  workspaceId: string,
  userId: string,
  code: string,
  verifier: string,
  pilot = false,
) {
  if (pilot && (provider !== "tiktok" || !(await isTikTokOAuthPilotAllowed(workspaceId, userId)))) {
    throw new Error("Acesso à operação indisponível.");
  }
  await assertSocialOAuthAccess(workspaceId, userId);
  const grant = await exchangeSocialCode(socialOAuthConfig(provider), code, verifier);
  const [access, refresh] = await Promise.all([
    encryptInstagramToken(
      grant.accessToken,
      binding(workspaceId, provider, grant.providerAccountId, "access"),
    ),
    encryptInstagramToken(
      grant.refreshToken,
      binding(workspaceId, provider, grant.providerAccountId, "refresh"),
    ),
  ]);
  const { data, error } = await db.rpc("save_social_oauth_connection", {
    p_workspace_id: workspaceId,
    p_user_id: userId,
    p_provider: provider,
    p_provider_account_id: grant.providerAccountId,
    p_display_name: grant.displayName,
    p_username: grant.username,
    p_access_ciphertext: access,
    p_refresh_ciphertext: refresh,
    p_expires_at: grant.expiresAt,
    p_refresh_expires_at: grant.refreshExpiresAt ?? null,
    p_scopes: grant.scopes,
  });
  if (error || data !== true) throw new Error("Não foi possível salvar a conexão.");
}

export async function readSocialConnections(workspaceId: string, tiktokPilot = false) {
  const providerAllowed = (provider: SocialProvider) =>
    provider === "tiktok" ? tiktokPilot : isSocialProviderAvailable(provider);
  const providers = socialProviders.filter(providerAllowed);
  const { data, error } = await db
    .from(accounts)
    .select(accountFields)
    .eq("workspace_id", workspaceId)
    .in("provider", providers)
    .order("display_name");
  if (error) throw new Error("Não foi possível consultar as contas conectadas.");
  const configured = { youtube: false, tiktok: false };
  for (const provider of providers) {
    try {
      socialOAuthConfig(provider);
      configured[provider] = true;
    } catch {
      configured[provider] = false;
    }
  }
  return {
    configured,
    accounts: ((data ?? []) as ConnectionRow[])
      .filter(
        (account) =>
          providerAllowed(account.provider) &&
          (account.provider !== "tiktok" || account.scopes.includes("video.publish")),
      )
      .map(publicAccount),
  };
}

export async function removeSocialConnection(
  workspaceId: string,
  connectionId: string,
  provider: SocialProvider,
) {
  const { data, error } = await db
    .from(accounts)
    .delete()
    .eq("id", connectionId)
    .eq("workspace_id", workspaceId)
    .eq("provider", provider)
    .select("id")
    .maybeSingle();
  if (error || !data) throw new Error("Não foi possível desconectar a conta.");
  return { disconnected: true as const };
}

export async function getSocialConnection(
  workspaceId: string,
  connectionId: string,
  provider: SocialProvider,
) {
  const { data, error } = await db
    .from(accounts)
    .select(accountFields)
    .eq("workspace_id", workspaceId)
    .eq("id", connectionId)
    .eq("provider", provider)
    .maybeSingle();
  if (error || !data) throw new Error("A conta conectada não está disponível nesta operação.");
  return publicAccount(data as ConnectionRow);
}

export async function getSocialAccessToken(
  workspaceId: string,
  connectionId: string,
  provider: SocialProvider,
) {
  const filters = { workspace_id: workspaceId, id: connectionId, provider };
  const { data, error } = await db
    .from(accounts)
    .select(`${accountFields},access_ciphertext`)
    .match(filters)
    .maybeSingle();
  if (error || !data) throw new Error("A conta conectada não está disponível nesta operação.");
  const row = data as ConnectionRow & { access_ciphertext: string };
  if (provider === "tiktok" && !row.scopes.includes("video.publish"))
    throw new SocialGrantError(true);
  const accessBinding = binding(workspaceId, provider, row.provider_account_id, "access");
  if (Date.parse(row.expires_at) > Date.now() + 60_000) {
    return decryptInstagramToken(row.access_ciphertext, accessBinding);
  }
  if (
    !row.refresh_ciphertext ||
    (row.refresh_expires_at && Date.parse(row.refresh_expires_at) <= Date.now())
  ) {
    throw new SocialGrantError(true);
  }

  const config = socialOAuthConfig(provider);
  const refreshBinding = binding(workspaceId, provider, row.provider_account_id, "refresh");
  const lease = crypto.randomUUID();
  const { data: claimed, error: claimError } = await db
    .from(accounts)
    .update({
      refresh_lease: lease,
      refresh_locked_until: new Date(Date.now() + 45_000).toISOString(),
    })
    .match({
      ...filters,
      access_ciphertext: row.access_ciphertext,
      refresh_ciphertext: row.refresh_ciphertext,
    })
    .or(`refresh_locked_until.is.null,refresh_locked_until.lt.${new Date().toISOString()}`)
    .select("id")
    .maybeSingle();
  if (claimError || !claimed) throw new SocialGrantError(false);

  try {
    const token = await decryptInstagramToken(row.refresh_ciphertext, refreshBinding);
    const grant = await refreshSocialGrant(config, token);
    if (provider === "tiktok" && grant.providerAccountId !== row.provider_account_id) {
      throw new SocialGrantError(true);
    }
    const { data: updated, error: updateError } = await db
      .from(accounts)
      .update({
        access_ciphertext: await encryptInstagramToken(grant.accessToken, accessBinding),
        expires_at: grant.expiresAt,
        refresh_ciphertext: grant.refreshToken
          ? await encryptInstagramToken(grant.refreshToken, refreshBinding)
          : row.refresh_ciphertext,
        refresh_expires_at: grant.refreshExpiresAt ?? row.refresh_expires_at,
        ...(grant.scopes ? { scopes: grant.scopes } : {}),
        refresh_lease: null,
        refresh_locked_until: null,
      })
      .match({ ...filters, refresh_lease: lease })
      .select("id")
      .maybeSingle();
    if (updateError || !updated) throw new SocialGrantError(false);
    return grant.accessToken;
  } catch (error) {
    const invalid = error instanceof SocialGrantError && error.requiresReconnect;
    await db
      .from(accounts)
      .update({
        refresh_lease: null,
        refresh_locked_until: null,
        ...(invalid ? { refresh_ciphertext: null, expires_at: new Date().toISOString() } : {}),
      })
      .match({ ...filters, refresh_lease: lease });
    throw error;
  }
}
