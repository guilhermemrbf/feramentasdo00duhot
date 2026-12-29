import { createHash, createPrivateKey, createPublicKey, randomBytes, sign } from "node:crypto";
import { config } from "./mcp-http.server.ts";
const legacyScope = "mousefy.reels.read";
const readScope = "mousefy:read";
const writeScope = "mousefy:write";
const operationScope = readScope + " " + writeScope;
type Scope = typeof legacyScope | typeof readScope | typeof operationScope;
function requestedScope(input: string | null): Scope | null {
  if (input === legacyScope || input === readScope) return input;
  if (input === writeScope || input === operationScope || input === writeScope + " " + readScope)
    return operationScope;
  return null;
}
const reply = (data: object, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store", Pragma: "no-cache", "Referrer-Policy": "no-referrer" },
  });
const reject = (status = 400) =>
  reply({ error: status === 503 ? "temporarily_unavailable" : "invalid_request" }, status);
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const encode = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
export type Grant = { sub: string; wid: string; gid: string; scope?: string };
export type Store = (
  hash: string,
  grant: string,
  client: string,
  user?: string,
  space?: string,
  scope?: Scope | null,
) => Promise<Grant | null>;
function settings(env: NodeJS.ProcessEnv) {
  const c = config(env);
  if (
    !c ||
    c.MOUSEFY_MCP_ISSUER !== c.MOUSEFY_MCP_ORIGIN ||
    !env.MOUSEFY_MCP_REDIRECT_URI ||
    !env.MOUSEFY_MCP_PRIVATE_JWK
  )
    return null;
  try {
    const redirect = new URL(env.MOUSEFY_MCP_REDIRECT_URI);
    if (
      redirect.username ||
      redirect.password ||
      redirect.hash ||
      redirect.search ||
      redirect.href !== env.MOUSEFY_MCP_REDIRECT_URI ||
      !(
        redirect.protocol === "https:" ||
        (redirect.protocol === "http:" &&
          ["127.0.0.1", "[::1]", "localhost"].includes(redirect.hostname) &&
          redirect.port)
      )
    )
      return null;
    const key = createPrivateKey({ format: "jwk", key: JSON.parse(env.MOUSEFY_MCP_PRIVATE_JWK) });
    const pub = JSON.parse(c.MOUSEFY_MCP_PUBLIC_JWK);
    if (
      !pub.kid ||
      pub.d ||
      pub.crv !== "P-256" ||
      !createPublicKey(key).equals(createPublicKey({ format: "jwk", key: pub }))
    )
      return null;
    const resource = c.MOUSEFY_MCP_ORIGIN + "/api/mcp";
    return { c, key, kid: pub.kid, resource, redirect: redirect.href };
  } catch {
    return null;
  }
}
export function serverMetadata(env = process.env) {
  const cfg = settings(env);
  if (!cfg) return reject(503);
  const issuer = cfg.c.MOUSEFY_MCP_ORIGIN;
  return reply({
    issuer,
    authorization_endpoint: issuer + "/oauth/authorize",
    token_endpoint: issuer + "/oauth/token",
    scopes_supported: [legacyScope, readScope, writeScope],
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code"],
    code_challenge_methods_supported: ["S256"],
    authorization_response_iss_parameter_supported: true,
    token_endpoint_auth_methods_supported: ["none"],
  });
}
function binding(cfg: NonNullable<ReturnType<typeof settings>>, challenge: string, legacy = false) {
  return digest(
    JSON.stringify([
      cfg.c.MOUSEFY_MCP_CLIENT_ID,
      cfg.redirect,
      cfg.resource,
      legacy ? legacyScope : "mousefy:scoped:v1",
      challenge,
    ]),
  );
}
function base(q: URLSearchParams, cfg: NonNullable<ReturnType<typeof settings>>) {
  return (
    new Set(q.keys()).size === q.size &&
    q.get("client_id") === cfg.c.MOUSEFY_MCP_CLIENT_ID &&
    q.get("redirect_uri") === cfg.redirect &&
    q.get("resource") === cfg.resource
  );
}
export async function decision(
  q: URLSearchParams,
  action: string,
  user: string,
  store: Store,
  env = process.env,
  space?: string,
  approvedScope?: unknown,
) {
  const cfg = settings(env);
  if (!cfg) return reject(503);
  const scope = requestedScope(q.get("scope"));
  const challenge = q.get("code_challenge") || "",
    state = q.get("state") || "";
  if (!/^[a-f0-9-]{36}$/i.test(user)) return reject(403);
  if (
    !base(q, cfg) ||
    q.size !== 8 ||
    q.get("response_type") !== "code" ||
    !scope ||
    q.get("code_challenge_method") !== "S256" ||
    !/^[A-Za-z0-9_-]{43}$/.test(challenge) ||
    !state ||
    state.length > 1024
  )
    return reject();
  if (action === "review")
    return reply({ client: "Codex", callback: cfg.redirect, resource: cfg.resource, scope });
  const url = new URL(cfg.redirect);
  url.searchParams.set("state", state);
  url.searchParams.set("iss", cfg.c.MOUSEFY_MCP_ISSUER);
  if (action === "deny") url.searchParams.set("error", "access_denied");
  else if (action === "approve") {
    if (scope !== legacyScope && approvedScope !== scope) return reject(403);
    const code = randomBytes(32).toString("base64url");
    if (
      !space ||
      !(await store(
        digest(code),
        binding(cfg, challenge, scope === legacyScope),
        cfg.c.MOUSEFY_MCP_CLIENT_ID,
        user,
        space,
        scope === legacyScope ? undefined : scope,
      ))
    )
      return reject(scope === legacyScope ? 503 : 403);
    url.searchParams.set("code", code);
  } else return reject();
  return reply({ redirect: url.href });
}
export async function exchange(request: Request, store: Store, env = process.env) {
  const cfg = settings(env);
  if (!cfg) return reject(503);
  if (
    request.method !== "POST" ||
    request.headers.get("content-type")?.split(";")[0] !== "application/x-www-form-urlencoded" ||
    request.headers.has("authorization")
  )
    return reject();
  const reader = request.body?.getReader();
  if (!reader) return reject();
  let raw = Buffer.alloc(0);
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (raw.length + value.length > 8192) {
      void reader.cancel().catch(() => {});
      return reject();
    }
    raw = Buffer.concat([raw, value]);
  }
  const q = new URLSearchParams(raw.toString());
  const code = q.get("code") || "",
    verifier = q.get("code_verifier") || "";
  if (
    !base(q, cfg) ||
    q.size !== 6 ||
    q.get("grant_type") !== "authorization_code" ||
    !/^[\w-]{43}$/.test(code) ||
    !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)
  )
    return reject();
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const hash = digest(code);
  const client = cfg.c.MOUSEFY_MCP_CLIENT_ID;
  const scopedGrant = await store(
    hash,
    binding(cfg, challenge),
    client,
    undefined,
    undefined,
    null,
  );
  const grant = scopedGrant ?? (await store(hash, binding(cfg, challenge, true), client));
  const scope = scopedGrant?.scope ?? legacyScope;
  if (scopedGrant && scope !== readScope && scope !== operationScope)
    return reply({ error: "invalid_grant" }, 400);
  if (!grant) return reply({ error: "invalid_grant" }, 400);
  const iat = Math.floor(Date.now() / 1000);
  const input =
    encode({ alg: "ES256", typ: "at+jwt", kid: cfg.kid }) +
    "." +
    encode({
      iss: cfg.c.MOUSEFY_MCP_ISSUER,
      aud: cfg.resource,
      sub: grant.sub,
      wid: grant.wid,
      gid: grant.gid,
      client_id: cfg.c.MOUSEFY_MCP_CLIENT_ID,
      scope,
      iat,
      exp: iat + 600,
      jti: randomBytes(16).toString("hex"),
    });
  const signature = sign("sha256", Buffer.from(input), {
    key: cfg.key,
    dsaEncoding: "ieee-p1363",
  }).toString("base64url");
  return reply({
    access_token: input + "." + signature,
    token_type: "Bearer",
    expires_in: 600,
    scope,
  });
}
