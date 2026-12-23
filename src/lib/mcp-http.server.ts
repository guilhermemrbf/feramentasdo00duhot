import { createPublicKey, verify } from "node:crypto";
import type { Grant } from "./mcp-issuer.server.ts";
import { z } from "zod";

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
      scopes_supported: [scope],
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
      claims.scope.split(" ").includes(scope) &&
      Number.isSafeInteger(claims.exp) &&
      claims.exp > now &&
      Number.isSafeInteger(claims.iat) &&
      claims.iat <= now + 30 &&
      claims.exp > claims.iat &&
      claims.exp - claims.iat <= 3600 &&
      (claims.nbf === undefined || (Number.isSafeInteger(claims.nbf) && claims.nbf <= now)) &&
      ({ sub: claims.sub, wid: claims.wid, gid: claims.gid } as Grant)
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
const nuvemWorkspace = "038fa362-32c9-411c-8ba6-d34812bfb951";
const previewTool = {
  ...tool,
  name: "mousefy_preview_nuvem",
  description: "Consulta a prévia do Reel 02 NUVEM, com três botões e acompanhamento, sem salvar.",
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
  read: (g: Grant, client: string, action: "check" | "status" | "preview") => Promise<unknown>,
  env = process.env,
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
        serverInfo: { name: "mousefy-preview", version: "0.1.0" },
      },
    });
  if (method === "ping") return reply({ result: {} });
  if (method === "tools/list") return reply({ result: { tools: grant.wid === nuvemWorkspace ? [tool, previewTool] : [tool] } });
  if (method !== "tools/call")
    return reply({ error: { code: -32601, message: "Method not found" } });
  if (
    (params?.name !== tool.name && !(grant.wid === nuvemWorkspace && params?.name === previewTool.name)) ||
    !z.object({}).strict().optional().safeParse(params.arguments).success
  )
    return reply({ error: { code: -32602, message: "Invalid params" } });
  try {
    const data = await read(grant, c.MOUSEFY_MCP_CLIENT_ID, params.name === previewTool.name ? "preview" : "status");
    if (data) {
      return reply({
        result: {
          content: [{ type: "text", text: JSON.stringify(data) }],
          structuredContent: data,
        },
      });
    }
  } catch {
    /* No upstream error or credentials in the response. */
  }
  return reply({
    result: { isError: true, content: [{ type: "text", text: "Consulta indisponível." }] },
  });
}
