export const socialProviders = ["youtube", "tiktok"] as const;
export type SocialProvider = (typeof socialProviders)[number];

const endpoints = {
  youtube: {
    clientId: "YOUTUBE_CLIENT_ID",
    clientSecret: "YOUTUBE_CLIENT_SECRET",
    callback: "YOUTUBE_CALLBACK_URL",
    authorization: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    scopes: [
      "https://www.googleapis.com/auth/youtube.upload",
      "https://www.googleapis.com/auth/youtube.readonly",
    ],
  },
  tiktok: {
    clientId: "TIKTOK_CLIENT_KEY",
    clientSecret: "TIKTOK_CLIENT_SECRET",
    callback: "TIKTOK_CALLBACK_URL",
    authorization: "https://www.tiktok.com/v2/auth/authorize/",
    token: "https://open.tiktokapis.com/v2/oauth/token/",
    scopes: ["user.info.basic", "video.publish"],
  },
} as const;

export function socialOAuthConfig(provider: SocialProvider) {
  const endpoint = endpoints[provider];
  const clientId = process.env[endpoint.clientId];
  const clientSecret = process.env[endpoint.clientSecret];
  const callback = process.env[endpoint.callback];
  const encryptionKey = process.env.INSTAGRAM_TOKEN_ENCRYPTION_KEY;
  if (!clientId || !clientSecret || !callback || !encryptionKey) {
    throw new Error("A integração ainda não foi configurada.");
  }
  if (Buffer.from(encryptionKey, "base64").length !== 32) {
    throw new Error("A integração ainda não foi configurada.");
  }
  const callbackUrl = new URL(callback);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(callbackUrl.hostname);
  const validProtocol =
    callbackUrl.protocol === "https:" ||
    (process.env.NODE_ENV !== "production" && local && callbackUrl.protocol === "http:");
  if (
    !validProtocol ||
    callbackUrl.username ||
    callbackUrl.password ||
    callbackUrl.search ||
    callbackUrl.hash ||
    callbackUrl.pathname !== `/api/social/${provider}/oauth/callback`
  )
    throw new Error("A URL de retorno da integração está incorreta.");
  return { ...endpoint, provider, clientId, clientSecret, callbackUrl };
}

type Config = ReturnType<typeof socialOAuthConfig>;

export async function socialStateHash(state: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(state));
  return Buffer.from(digest).toString("hex");
}

export function socialAuthorizationUrl(config: Config, state: string, challenge: string) {
  const google = config.provider === "youtube";
  const url = new URL(config.authorization);
  url.search = new URLSearchParams({
    [google ? "client_id" : "client_key"]: config.clientId,
    response_type: "code",
    redirect_uri: config.callbackUrl.href,
    scope: config.scopes.join(google ? " " : ","),
    state,
    ...(google
      ? {
          access_type: "offline",
          prompt: "consent",
          code_challenge: challenge,
          code_challenge_method: "S256",
        }
      : {}),
  }).toString();
  return url.href;
}

type Grant = {
  accessToken: string;
  refreshToken?: string;
  expiresAt: string;
  refreshExpiresAt?: string;
  scopes?: string[];
  providerAccountId?: string;
};

function expiry(value: unknown): string | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > 1e9)
    return undefined;
  return new Date(Date.now() + value * 1000).toISOString();
}

export class SocialGrantError extends Error {
  readonly requiresReconnect: boolean;

  constructor(requiresReconnect: boolean) {
    super(
      requiresReconnect
        ? "Reconecte a conta para continuar."
        : "O provedor não confirmou o acesso à conta.",
    );
    this.requiresReconnect = requiresReconnect;
  }
}

async function tokenRequest(config: Config, params: Record<string, string>, request: typeof fetch) {
  const google = config.provider === "youtube";
  const response = await request(config.token, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      [google ? "client_id" : "client_key"]: config.clientId,
      client_secret: config.clientSecret,
      ...params,
    }),
    redirect: "error",
    signal: AbortSignal.timeout(12_000),
  });
  const token = await response.json().catch(() => null);
  const expiresAt = expiry(token?.expires_in);
  if (
    !response.ok ||
    token?.error ||
    typeof token?.access_token !== "string" ||
    !token.access_token ||
    !expiresAt
  ) {
    throw new SocialGrantError(["invalid_grant", "invalid_token"].includes(token?.error));
  }
  const scopes = typeof token.scope === "string" ? token.scope.trim().split(/[\s,]+/) : undefined;
  if (scopes && !config.scopes.every((scope) => scopes.includes(scope))) {
    throw new SocialGrantError(true);
  }
  return {
    accessToken: token.access_token,
    refreshToken: (typeof token.refresh_token === "string" && token.refresh_token) || undefined,
    expiresAt,
    refreshExpiresAt: expiry(google ? token.refresh_token_expires_in : token.refresh_expires_in),
    scopes,
    providerAccountId: typeof token.open_id === "string" ? token.open_id : undefined,
  } satisfies Grant;
}

export async function exchangeSocialCode(
  config: Config,
  code: string,
  verifier: string,
  request: typeof fetch = fetch,
) {
  const grant = await tokenRequest(
    config,
    {
      grant_type: "authorization_code",
      redirect_uri: config.callbackUrl.href,
      code,
      ...(config.provider === "youtube" ? { code_verifier: verifier } : {}),
    },
    request,
  );
  if (!grant.scopes || !grant.refreshToken) throw new SocialGrantError(true);

  const youtube = config.provider === "youtube";
  const profileUrl = youtube
    ? "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true&maxResults=2"
    : "https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name";
  const response = await request(profileUrl, {
    headers: { Authorization: `Bearer ${grant.accessToken}` },
    redirect: "error",
    signal: AbortSignal.timeout(12_000),
  });
  const profile = await response.json().catch(() => null);
  const channel = profile?.items?.[0];
  const user = profile?.data?.user;
  const providerAccountId = youtube ? channel?.id : user?.open_id;
  const displayName = youtube ? channel?.snippet?.title : user?.display_name;
  const username = youtube ? channel?.snippet?.customUrl : null;
  if (
    !response.ok ||
    typeof providerAccountId !== "string" ||
    !providerAccountId ||
    typeof displayName !== "string" ||
    !displayName ||
    (youtube
      ? profile.items.length !== 1 || !!profile.nextPageToken
      : profile?.error?.code !== "ok" || grant.providerAccountId !== providerAccountId)
  )
    throw new Error("O provedor não confirmou uma única conta para conectar.");
  return {
    ...grant,
    refreshToken: grant.refreshToken,
    scopes: grant.scopes,
    providerAccountId,
    displayName,
    username: typeof username === "string" ? username : null,
  };
}

export async function refreshSocialGrant(
  config: Config,
  refreshToken: string,
  request: typeof fetch = fetch,
) {
  return tokenRequest(
    config,
    { grant_type: "refresh_token", refresh_token: refreshToken },
    request,
  );
}
