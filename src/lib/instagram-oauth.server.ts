const OAUTH_TTL_SECONDS = 10 * 60;

export type InstagramAuthMode = "instagram_login" | "facebook_login" | "instagram_unified_login";

export const INSTAGRAM_LOGIN_SCOPES = [
  "instagram_business_basic",
  "instagram_business_content_publish",
] as const;

export const FACEBOOK_LOGIN_SCOPES = [
  "pages_show_list",
  "pages_read_engagement",
  "instagram_basic",
  "instagram_content_publish",
  "business_management",
] as const;

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing server environment variable: ${name}`);
  return value;
}

function base64Url(value: Uint8Array | string): string {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function decodeBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function decodeBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function hmacKey(usage: KeyUsage): Promise<CryptoKey> {
  const secret = requiredEnv("INSTAGRAM_OAUTH_STATE_SECRET");
  if (secret.length < 32)
    throw new Error("Instagram OAuth state secret must be at least 32 characters.");
  return globalThis.crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    [usage],
  );
}

async function signState(payload: string): Promise<Uint8Array> {
  return new Uint8Array(
    await globalThis.crypto.subtle.sign(
      "HMAC",
      await hmacKey("sign"),
      new TextEncoder().encode(payload),
    ),
  );
}

const MOUSEFY_ORIGIN = "https://mousefy.online";
const RELAY_PREFIX = "mousefy-relay.";
const CALLBACK_PATHS = {
  instagram: "/api/instagram/oauth/callback",
  direct: "/api/manychat/oauth/callback",
} as const;

type OAuthProduct = keyof typeof CALLBACK_PATHS;

export function mousefyOAuthOrigin(requestUrl: string): string {
  const canonical = getInstagramOAuthBaseConfig().appBaseUrl.origin;
  const origin = new URL(requestUrl).origin;
  if (origin !== canonical && origin !== MOUSEFY_ORIGIN) {
    throw new Error("Unsupported Mousefy OAuth origin.");
  }
  return origin;
}

export function manychatOAuthCookie(origin: string) {
  const legacy = origin === getInstagramOAuthBaseConfig().appBaseUrl.origin;
  return {
    name: legacy ? "manychat_consent" : "__Host-manychat-consent",
    options: {
      httpOnly: true,
      sameSite: "lax" as const,
      secure: true,
      path: legacy ? CALLBACK_PATHS.direct : "/",
      maxAge: OAUTH_TTL_SECONDS,
    },
  };
}

export async function mousefyOAuthProviderState(
  product: OAuthProduct,
  origin: string,
  state: string,
): Promise<string> {
  if (mousefyOAuthOrigin(origin) === getInstagramOAuthBaseConfig().appBaseUrl.origin) return state;
  const payload = base64Url(JSON.stringify({
    product,
    state,
    expiresAt: Date.now() + OAUTH_TTL_SECONDS * 1000,
  }));
  // Domain-separate this envelope from the existing Instagram state signature.
  const message = RELAY_PREFIX + payload;
  return message + "." + base64Url(await signState(message));
}

export async function mousefyOAuthCallback(product: OAuthProduct, requestUrl: string) {
  const canonical = getInstagramOAuthBaseConfig().appBaseUrl.origin;
  const url = new URL(requestUrl);
  const params = url.searchParams;
  if (
    url.pathname !== CALLBACK_PATHS[product] ||
    (url.origin !== canonical && url.origin !== MOUSEFY_ORIGIN)
  ) return { kind: "invalid" } as const;
  const input = params.get("state");
  if (!input?.startsWith(RELAY_PREFIX)) {
    return url.origin === canonical
      ? { kind: "complete", params } as const
      : { kind: "invalid" } as const;
  }
  if (canonical === MOUSEFY_ORIGIN || input.length > 4096) return { kind: "invalid" } as const;
  try {
    const [payload, signature, ...extra] = input.slice(RELAY_PREFIX.length).split(".");
    if (!payload || !signature || extra.length) return { kind: "invalid" } as const;
    const valid = await globalThis.crypto.subtle.verify(
      "HMAC",
      await hmacKey("verify"),
      decodeBase64Url(signature),
      new TextEncoder().encode(RELAY_PREFIX + payload),
    );
    if (!valid) return { kind: "invalid" } as const;
    const data = JSON.parse(new TextDecoder().decode(decodeBase64Url(payload)));
    if (
      data.product !== product ||
      typeof data.state !== "string" ||
      typeof data.expiresAt !== "number" ||
      data.expiresAt < Date.now()
    ) return { kind: "invalid" } as const;
    if (url.origin === MOUSEFY_ORIGIN) {
      params.set("state", data.state);
      return { kind: "complete", params, providerState: input } as const;
    }
    const target = new URL(CALLBACK_PATHS[product], MOUSEFY_ORIGIN);
    target.searchParams.set("state", input);
    const code = params.get("code");
    if (params.has("error")) target.searchParams.set("error", "access_denied");
    else if (code && code.length <= 4096) target.searchParams.set("code", code);
    return { kind: "relay", response: new Response(null, {
      status: 303,
      headers: {
        Location: target.href,
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      },
    }) } as const;
  } catch {
    return { kind: "invalid" } as const;
  }
}

export async function createInstagramOAuthState(input: {
  workspaceId: string;
  userId: string;
  mode: InstagramAuthMode;
  analytics?: boolean;
  appRevision?: string;
}): Promise<string> {
  const nonce = globalThis.crypto.getRandomValues(new Uint8Array(32));
  const payload = base64Url(
    JSON.stringify({
      ...input,
      nonce: base64Url(nonce),
      expiresAt: Date.now() + OAUTH_TTL_SECONDS * 1000,
    }),
  );
  return `${payload}.${base64Url(await signState(payload))}`;
}

export async function verifyInstagramOAuthState(state: string): Promise<{
  workspaceId: string;
  userId: string;
  mode: InstagramAuthMode;
  analytics?: true;
  appRevision?: string;
}> {
  const [payload, signature, extra] = state.split(".");
  if (!payload || !signature || extra) throw new Error("Invalid OAuth state.");
  const actual = decodeBase64Url(signature);
  const isValid = await globalThis.crypto.subtle.verify(
    "HMAC",
    await hmacKey("verify"),
    actual,
    new TextEncoder().encode(payload),
  );
  if (!isValid) {
    throw new Error("Invalid OAuth state.");
  }

  const parsed = JSON.parse(new TextDecoder().decode(decodeBase64Url(payload))) as {
    workspaceId?: string;
    userId?: string;
    mode?: string;
    analytics?: boolean;
    appRevision?: string;
    nonce?: string;
    expiresAt?: number;
  };
  if (
    !parsed.workspaceId ||
    !parsed.userId ||
    !parsed.nonce ||
    !parsed.expiresAt ||
    parsed.expiresAt < Date.now()
  ) {
    throw new Error("OAuth state expired.");
  }
  const mode = parsed.mode ?? "instagram_login";
  if (mode !== "instagram_login" && mode !== "facebook_login" && mode !== "instagram_unified_login")
    throw new Error("Invalid OAuth login mode.");
  return {
    workspaceId: parsed.workspaceId,
    userId: parsed.userId,
    mode,
    ...(parsed.analytics === true ? { analytics: true as const } : {}),
    ...(parsed.appRevision ? { appRevision: parsed.appRevision } : {}),
  };
}

export async function encryptInstagramToken(token: string, binding?: string): Promise<string> {
  const key = decodeBase64(requiredEnv("INSTAGRAM_TOKEN_ENCRYPTION_KEY"));
  if (key.length !== 32) throw new Error("Instagram token encryption key must decode to 32 bytes.");
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const cryptoKey = await globalThis.crypto.subtle.importKey("raw", key, "AES-GCM", false, [
    "encrypt",
  ]);
  const encrypted = new Uint8Array(
    await globalThis.crypto.subtle.encrypt(
      { name: "AES-GCM", iv, tagLength: 128, additionalData: bindingBytes(binding) },
      cryptoKey,
      new TextEncoder().encode(token),
    ),
  );
  return `v1.${base64Url(iv)}.${base64Url(encrypted.slice(-16))}.${base64Url(encrypted.slice(0, -16))}`;
}

function bindingBytes(binding?: string) {
  return binding === undefined ? undefined : new TextEncoder().encode(binding);
}

export async function decryptInstagramToken(value: string, binding?: string): Promise<string> {
  const [version, ivPart, tagPart, encryptedPart, extra] = value.split(".");
  if (version !== "v1" || !ivPart || !tagPart || !encryptedPart || extra) {
    throw new Error("Stored Instagram token has an unsupported format.");
  }
  const key = decodeBase64(requiredEnv("INSTAGRAM_TOKEN_ENCRYPTION_KEY"));
  if (key.length !== 32) throw new Error("Instagram token encryption key must decode to 32 bytes.");
  const cryptoKey = await globalThis.crypto.subtle.importKey("raw", key, "AES-GCM", false, [
    "decrypt",
  ]);
  const decrypted = await globalThis.crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: decodeBase64Url(ivPart),
      tagLength: 128,
      additionalData: bindingBytes(binding),
    },
    cryptoKey,
    new Uint8Array([...decodeBase64Url(encryptedPart), ...decodeBase64Url(tagPart)]),
  );
  return new TextDecoder().decode(decrypted);
}

export async function getInstagramAccountAccessToken(accountId: string): Promise<string> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("instagram_tokens")
    .select("access_token_ciphertext,token_expires_at,updated_at")
    .eq("account_id", accountId)
    .maybeSingle();
  if (error || !data) throw new Error("Instagram account token is unavailable.");

  let accessToken = await decryptInstagramToken(data.access_token_ciphertext);

  const { data: accountRow, error: accountLookupError } = await supabaseAdmin
    .from("instagram_accounts")
    .select("auth_mode,connection_status")
    .eq("id", accountId)
    .maybeSingle();
  if (accountLookupError || !accountRow || accountRow.connection_status !== "connected")
    throw new Error("Instagram account is unavailable.");
  const mode = accountRow.auth_mode;
  const expiresAt = data.token_expires_at ? Date.parse(data.token_expires_at) : null;
  if (expiresAt !== null && (!Number.isFinite(expiresAt) || expiresAt <= Date.now())) {
    throw new Error("Instagram account authorization expired.");
  }
  if (mode === "instagram_unified_login") return accessToken;
  if (expiresAt === null) throw new Error("Instagram account token has no expiry.");

  // Facebook Login publishing uses a Page access token. It is not accepted by
  // Instagram's refresh_access_token endpoint or the user-token fb_exchange_token
  // exchange. Ask the user to reconnect when the stored authorization expires.
  if (mode === "facebook_login") return accessToken;

  // Long-lived tokens are refreshed before expiry, but never more often than
  // once per day. Avoids putting a refresh request on every job.
  const refreshedRecently = Date.now() - new Date(data.updated_at).getTime() < 24 * 60 * 60 * 1000;
  if (expiresAt - Date.now() < 7 * 24 * 60 * 60 * 1000 && !refreshedRecently) {
    const config = getInstagramOAuthConfig();
    const url = new URL(config.graphBaseUrl + "/refresh_access_token");
    url.search = new URLSearchParams({
      grant_type: "ig_refresh_token",
      access_token: accessToken,
    }).toString();
    const response = await fetch(url);
    if (!response.ok) throw new Error("Instagram access token refresh failed.");
    const refreshed = (await response.json()) as { access_token?: string; expires_in?: number };
    if (!refreshed.access_token || !refreshed.expires_in) {
      throw new Error("Instagram returned an invalid refreshed token.");
    }
    accessToken = refreshed.access_token;
    const newExpiry = new Date(Date.now() + refreshed.expires_in * 1000).toISOString();
    const { error: updateError } = await supabaseAdmin
      .from("instagram_tokens")
      .update({
        access_token_ciphertext: await encryptInstagramToken(accessToken),
        encryption_key_version: "v1",
        token_expires_at: newExpiry,
        updated_at: new Date().toISOString(),
      })
      .eq("account_id", accountId);
    if (updateError) throw new Error("Refreshed Instagram token could not be saved.");
    const { error: accountError } = await supabaseAdmin
      .from("instagram_accounts")
      .update({ token_expires_at: newExpiry, last_verified_at: new Date().toISOString() })
      .eq("id", accountId);
    if (accountError) throw new Error("Instagram account expiry could not be updated.");
  }
  return accessToken;
}

export function instagramOAuthCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: OAUTH_TTL_SECONDS,
  };
}

// Concurrent tabs must never overwrite or consume another authorization.
export async function oauthAttemptCookie(base: string, state: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(state));
  return base + "-" + base64Url(new Uint8Array(digest).slice(0, 16));
}

export function instagramOAuthCookieName() {
  return process.env.NODE_ENV === "production" ? "__Host-instagram-oauth" : "instagram-oauth-state";
}

export function getInstagramOAuthBaseConfig() {
  const baseUrl = new URL(requiredEnv("APP_BASE_URL"));
  if (baseUrl.protocol !== "https:" && process.env.NODE_ENV === "production") {
    throw new Error("APP_BASE_URL must use HTTPS in production.");
  }
  const callbackUrl = new URL("/api/instagram/oauth/callback", baseUrl);
  const version = requiredEnv("META_GRAPH_API_VERSION");
  if (!/^v\d+\.\d+$/.test(version)) throw new Error("META_GRAPH_API_VERSION is invalid.");
  return {
    callbackUrl: callbackUrl.href,
    appBaseUrl: baseUrl,
    graphApiVersion: version,
    graphBaseUrl: `https://graph.instagram.com/${version}`,
    facebookGraphBaseUrl: `https://graph.facebook.com/${version}`,
  };
}

export function getInstagramOAuthConfig() {
  return {
    ...getInstagramOAuthBaseConfig(),
    appId: requiredEnv("META_APP_ID"),
    appSecret: requiredEnv("META_APP_SECRET"),
  };
}

export function instagramAuthorizationUrl(state: string, analytics = false): string {
  const { appId, callbackUrl } = getInstagramOAuthConfig();
  const url = new URL("https://www.instagram.com/oauth/authorize");
  url.search = new URLSearchParams({
    client_id: appId,
    redirect_uri: callbackUrl,
    response_type: "code",
    scope: [
      ...INSTAGRAM_LOGIN_SCOPES,
      ...(analytics ? ["instagram_business_manage_insights"] : []),
      ...(process.env.META_ENABLE_REEL_COMMENT_SCOPE === "1"
        ? ["instagram_business_manage_comments"]
        : []),
    ].join(","),
    state,
  }).toString();
  return url.href;
}

export function facebookAuthorizationUrl(state: string, analytics = false): string {
  const { appId, callbackUrl, graphApiVersion } = getInstagramOAuthConfig();
  const url = new URL(`https://www.facebook.com/${graphApiVersion}/dialog/oauth`);
  url.search = new URLSearchParams({
    client_id: appId,
    redirect_uri: callbackUrl,
    response_type: "code",
    scope: [
      ...FACEBOOK_LOGIN_SCOPES,
      ...(analytics ? ["instagram_manage_insights"] : []),
      ...(process.env.META_ENABLE_REEL_COMMENT_SCOPE === "1" ? ["instagram_manage_comments"] : []),
    ].join(","),
    state,
  }).toString();
  if (analytics) url.searchParams.set("auth_type", "rerequest");
  return url.href;
}
