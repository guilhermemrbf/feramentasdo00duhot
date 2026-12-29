import { createPublicKey, verify } from "node:crypto";
import type { Grant } from "./mcp-issuer.server.ts";
import { z } from "zod";

import { operationTools, runOperation } from "./mcp-operations.server.ts";
import { queryTools } from "./mcp-queries.server.ts";
const scope = "mousefy.reels.read";
const envSchema = z.object({
  MOUSEFY_MCP_ORIGIN: z.string().url(),
  MOUSEFY_MCP_ISSUER: z.string().url(),
  MOUSEFY_MCP_PUBLIC_JWK: z.string(),
  MOUSEFY_MCP_CLIENT_ID: z.string().min(1),
});
type Config = z.infer<typeof envSchema>;
export function config(env: NodeJS.ProcessEnv) {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) return null;
  const c = parsed.data;
  const issuer = new URL(c.MOUSEFY_MCP_ISSUER);
  if (
    !c.MOUSEFY_MCP_ORIGIN.startsWith("https://") ||
    new URL(c.MOUSEFY_MCP_ORIGIN).origin !== c.MOUSEFY_MCP_ORIGIN ||
    issuer.protocol !== "https:" ||
    issuer.username ||
    issuer.password ||
    issuer.search ||
    issuer.hash
  )
    return null;
  return c;
}
const baseHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const empty = (status: number, extra = {}) =>
  new Response(null, { status, headers: { ...baseHeaders, ...extra } });
export function metadata(env = process.env) {
  const c = config(env);
  if (!c) return empty(503);
  return Response.json(
    {
      resource: c.MOUSEFY_MCP_ORIGIN + "/api/mcp",
      authorization_servers: [c.MOUSEFY_MCP_ISSUER],
      scopes_supported: [scope, "mousefy:read", "mousefy:write"],
      bearer_methods_supported: ["header"],
    },
    { headers: baseHeaders },
  );
}
function authorized(auth: string, c: Config) {
  if (auth.length > 8192 || !/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/i.test(auth)) return false;
  try {
    const [h, p, s] = auth.slice(7).split(".");
    const key = JSON.parse(c.MOUSEFY_MCP_PUBLIC_JWK);
    const header = JSON.parse(Buffer.from(h, "base64url").toString());
    if (
      !key.kid ||
      key.d ||
      key.kty !== "EC" ||
      key.crv !== "P-256" ||
      header.alg !== "ES256" ||
      header.kid !== key.kid ||
      header.crit ||
      header.b64 !== undefined
    )
      return false;
    if (
      !verify(
        "sha256",
        Buffer.from(h + "." + p),
        { key: createPublicKey({ key, format: "jwk" }), dsaEncoding: "ieee-p1363" },
        Buffer.from(s, "base64url"),
      )
    )
      return false;
    const claims = JSON.parse(Buffer.from(p, "base64url").toString());
    const now = Math.floor(Date.now() / 1000);
    return (
      claims.iss === c.MOUSEFY_MCP_ISSUER &&
      claims.aud === c.MOUSEFY_MCP_ORIGIN + "/api/mcp" &&
      claims.client_id === c.MOUSEFY_MCP_CLIENT_ID &&
      [claims.sub, claims.wid, claims.gid].every((x) => z.string().uuid().safeParse(x).success) &&
      typeof claims.scope === "string" &&
      [scope, "mousefy:read", "mousefy:read mousefy:write"].includes(claims.scope) &&
      Number.isSafeInteger(claims.exp) &&
      claims.exp > now &&
      Number.isSafeInteger(claims.iat) &&
      claims.iat <= now + 30 &&
      claims.exp > claims.iat &&
      claims.exp - claims.iat <= 3600 &&
      (claims.nbf === undefined || (Number.isSafeInteger(claims.nbf) && claims.nbf <= now)) &&
      ({ sub: claims.sub, wid: claims.wid, gid: claims.gid, scope: claims.scope } as Grant)
    );
  } catch {
    return false;
  }
}
const versions = ["2025-11-25", "2025-06-18", "2025-03-26"];
const tool = {
  name: "mousefy_reels_status",
  description: "Consulta quantidades e próximo horário dos Reels no espaço autorizado.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
};
function originAllowed(request: Request, c: Config) {
  const origin = request.headers.get("origin");
  return origin === null || origin === c.MOUSEFY_MCP_ORIGIN;
}

export function mcpGet(request: Request, env = process.env) {
  const c = config(env);
  if (!c) return empty(503);
  if (!originAllowed(request, c)) return empty(403);
  return empty(405, { Allow: "POST" });
}

export async function handleMcp(
  request: Request,
  read: (
    g: Grant,
    client: string,
    action: "check" | "status" | "check_read" | "check_write",
  ) => Promise<unknown>,
  env = process.env,
  query?: (wid: string, name: string, args: unknown) => Promise<unknown>,
  operate: typeof runOperation = runOperation,
) {
  const c = config(env);
  if (!c) return empty(503);
  if (!originAllowed(request, c)) return empty(403);
  if (request.method !== "POST") return empty(405, { Allow: "POST" });
  const grant = authorized(request.headers.get("authorization") ?? "", c);
  let allowed = false;
  try {
    if (grant) allowed = (await read(grant, c.MOUSEFY_MCP_CLIENT_ID, "check")) === true;
  } catch {
    return empty(503);
  }
  if (!grant || !allowed)
    return empty(401, {
      "WWW-Authenticate":
        'Bearer resource_metadata="' +
        c.MOUSEFY_MCP_ORIGIN +
        '/.well-known/oauth-protected-resource/api/mcp", scope="' +
        scope +
        '"',
    });
  const version = request.headers.get("mcp-protocol-version");
  if (version && !versions.includes(version)) return empty(400);
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
  )
    return empty(415);
  const reader = request.body?.getReader();
  if (!reader) return empty(400);
  const chunks: Uint8Array[] = [];
  let length = 0;
  let body;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > 16384) {
        void reader.cancel().catch(() => {});
        return empty(413);
      }
      chunks.push(value);
    }
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return empty(400);
  }
  if (body?.jsonrpc !== "2.0" || typeof body.method !== "string") return empty(400);
  const { id, method, params } = body;
  if (id === undefined) return empty(202);
  if (typeof id !== "string" && !Number.isSafeInteger(id)) return empty(400);
  const reply = (data: object) =>
    Response.json({ jsonrpc: "2.0", id, ...data }, { headers: baseHeaders });
  if (method === "initialize")
    return reply({
      result: {
        protocolVersion: versions.includes(params?.protocolVersion)
          ? params.protocolVersion
          : versions[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "mousefy", version: "1.0.0" },
      },
    });
  if (method === "ping") return reply({ result: {} });
  if (method !== "tools/list" && method !== "tools/call")
    return reply({ error: { code: -32601, message: "Method not found" } });
  const invalid = () =>
    reply({ error: { code: -32602, message: "Ferramenta ou argumentos indisponíveis." } });
  try {
    const client = c.MOUSEFY_MCP_CLIENT_ID;
    const isList = method === "tools/list";
    const name = params?.name;
    const isRead = queryTools.some((t) => t.name === name);
    const isWrite = operationTools.some((t) => t.name === name);
    const canRead =
      (isList || isRead) &&
      grant.scope !== scope &&
      (await read(grant, client, "check_read")) === true;
    const canWrite =
      (isList || isWrite) &&
      grant.scope === "mousefy:read mousefy:write" &&
      (await read(grant, client, "check_write")) === true;
    if (isList)
      return reply({
        result: {
          tools: [tool, ...(canRead ? queryTools : []), ...(canWrite ? operationTools : [])],
        },
      });
    const args = params?.arguments === undefined ? {} : params.arguments;
    let data: unknown;
    if (name === tool.name && z.strictObject({}).safeParse(args).success)
      data = await read(grant, client, "status");
    else if (isRead && canRead && query) data = await query(grant.wid, name, args);
    else if (isWrite && canWrite) data = await operate(name, args, { ...grant, client });
    else return invalid();
    if (data && typeof data === "object" && !Array.isArray(data))
      return reply({
        result: {
          ...("ok" in data && data.ok === false ? { isError: true } : {}),
          content: [{ type: "text", text: JSON.stringify(data) }],
          structuredContent: data,
        },
      });
  } catch {
    /* Never return upstream details. */
  }
  return reply({
    result: {
      isError: true,
      content: [{ type: "text", text: "Operação indisponível. Consulte a fila antes de repetir." }],
    },
  });
}
