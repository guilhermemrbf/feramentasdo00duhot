import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { metadata, handleMcp, mcpGet } from "../src/lib/mcp-http.server.ts";
const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const origin = "https://mousefy.example",
  aud = origin + "/api/mcp",
  iss = "https://identity.example/auth/v1";
const sub = "11111111-1111-4111-8111-111111111111";
const env = {
  MOUSEFY_MCP_ORIGIN: origin,
  MOUSEFY_MCP_ISSUER: iss,
  MOUSEFY_MCP_PUBLIC_JWK: JSON.stringify({ ...publicKey.export({ format: "jwk" }), kid: "test" }),
  MOUSEFY_MCP_CLIENT_ID: "approved",
};
const encode = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
function jwt(extra = {}) {
  const iat = Math.floor(Date.now() / 1000);
  const data =
    encode({ alg: "ES256", kid: "test" }) +
    "." +
    encode({
      iss,
      aud,
      sub,
      wid: sub,
      gid: sub,
      iat,
      exp: iat + 900,
      scope: "mousefy.reels.read",
      client_id: "approved",
      ...extra,
    });
  return (
    "Bearer " +
    data +
    "." +
    sign("sha256", Buffer.from(data), { key: privateKey, dsaEncoding: "ieee-p1363" }).toString(
      "base64url",
    )
  );
}
const request = (msg, auth = jwt(), headers = {}) =>
  new Request(aud, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: auth, ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", ...msg }),
  });
const call = {
  method: "tools/call",
  id: 2,
  params: { name: "mousefy_reels_status", arguments: {} },
};
test("Streamable HTTP GET sem SSE valida Origin antes de devolver 405", () => {
  for (const headers of [{}, { origin }]) {
    const response = mcpGet(new Request(aud, { headers }), env);
    assert.equal(response.status, 405);
    assert.equal(response.headers.get("allow"), "POST");
  }
  assert.equal(mcpGet(new Request(aud, { headers: { origin: "null" } }), env).status, 403);
});

test("Aceita o esquema Bearer sem distinção entre maiúsculas e minúsculas", async () => {
  const response = await handleMcp(
    request({ id: 1, method: "ping" }, jwt().replace(/^Bearer/, "bearer")),
    async () => true,
    env,
  );
  assert.deepEqual(await response.json(), { jsonrpc: "2.0", id: 1, result: {} });
});

test("RFC9728, assinatura e audience exclusiva, sem fallback de sessão", async () => {
  let reads = 0;
  const read = async () => {
    reads++;
    return null;
  };
  const info = await metadata(env).json();
  assert.equal(info.resource, aud);
  assert.deepEqual(info.authorization_servers, [iss]);
  const denied = await handleMcp(request(call, ""), read, env);
  assert.equal(denied.status, 401);
  assert.match(denied.headers.get("www-authenticate"), /oauth-protected-resource\/api\/mcp/);
  for (const token of [
    jwt({ aud: "authenticated" }),
    jwt({ iss: "other" }),
    jwt({ client_id: "other" }),
    jwt({ scope: "openid" }),
    jwt({ sub: "other" }),
    jwt({ exp: 1 }),
    jwt({ nbf: Date.now() }),
    jwt().slice(0, -8) + "abcdefgh",
  ]) {
    assert.equal((await handleMcp(request(call, token), read, env)).status, 401);
  }
  assert.equal(
    (await handleMcp(request(call, jwt(), { origin: "https://attacker.example" }), read, env))
      .status,
    403,
  );
  assert.equal((await handleMcp(request(call), read, {})).status, 503);
  assert.equal(reads, 0);
});
test("Streamable HTTP sem sessão e sem argumentos que alterem a conta", async () => {
  let reads = 0;
  const read = async (grant, client, action) => {
    if (action === "check") return true;
    reads++;
    return { scheduled: 1 };
  };
  const invoke = async (msg) => (await handleMcp(request(msg), read, env)).json();
  assert.equal(
    (await invoke({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }))
      .result.protocolVersion,
    "2025-06-18",
  );
  assert.equal(
    (await handleMcp(request({ method: "notifications/initialized" }), read, env)).status,
    202,
  );
  const list = await invoke({ id: 2, method: "tools/list" });
  assert.equal(list.result.tools.length, 1);
  assert.ok(list.result.tools[0].annotations.readOnlyHint);
  assert.equal(
    (await invoke({ ...call, params: { ...call.params, arguments: { accountId: "other" } } })).error
      .code,
    -32602,
  );
  assert.equal((await invoke({ ...call, method: "publish" })).error.code, -32601);
  assert.equal(reads, 0);
  const data = (await invoke(call)).result.structuredContent;
  assert.equal(data.scheduled, 1);
  assert.equal(reads, 1);
  assert.ok(
    (
      await (
        await handleMcp(request(call), async (g, c, a) => (a === "check" ? true : null), env)
      ).json()
    ).result.isError,
  );
  assert.equal(
    (await handleMcp(request({ ...call, padding: "a".repeat(16384) }), read, env)).status,
    413,
  );
});

test("Catálogo por permissão, revogação e chamadas sem efeito colateral", async () => {
  const write = "mousefy:read mousefy:write";
  const calls = [];
  let revoked = false;
  const check = async (g, c, a) => a === "check" || !revoked;
  const execute = async (...args) => {
    calls.push(args);
    return { ok: true };
  };
  const invoke = async (scope, msg) =>
    handleMcp(request(msg, jwt({ scope })), check, env, execute, execute);
  for (const [scope, count] of [
    ["mousefy.reels.read", 1],
    ["mousefy:read", 10],
    [write, 15],
  ]) {
    const { result } = await (await invoke(scope, { method: "tools/list", id: 1 })).json();
    assert.equal(result.tools.length, count);
    for (const t of result.tools) assert.equal(t.inputSchema.additionalProperties, false);
  }
  const msg = { ...call, params: { name: "mousefy_cancel_post", arguments: { confirmed: true } } };
  for (const scope of ["mousefy.reels.read", "mousefy:read"]) {
    assert.equal((await (await invoke(scope, msg)).json()).error.code, -32602);
  }
  assert.equal((await invoke(write, { ...msg, id: undefined })).status, 202);
  revoked = true;
  assert.equal((await (await invoke(write, msg)).json()).error.code, -32602);
  assert.equal(calls.length, 0);
  revoked = false;
  await invoke(write, msg);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][2].client, "approved");
  assert.equal(calls[0][2].wid, sub);
  const data = await handleMcp(
    request({ ...call, params: { name: "mousefy_accounts" } }, jwt({ scope: write })),
    check,
    env,
    async () => {
      throw Error("secret");
    },
  );
  const result = await data.json();
  assert.ok(result.result.isError);
  assert.doesNotMatch(JSON.stringify(result), /secret/);
});
