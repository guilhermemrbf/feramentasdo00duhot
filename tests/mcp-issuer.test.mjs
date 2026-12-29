import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { decision, exchange, serverMetadata } from "../src/lib/mcp-issuer.server.ts";
import { handleMcp } from "../src/lib/mcp-http.server.ts";
const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const origin = "https://mousefy.example",
  user = "11111111-1111-4111-8111-111111111111";
const env = {
  MOUSEFY_MCP_ORIGIN: origin,
  MOUSEFY_MCP_ISSUER: origin,
  MOUSEFY_MCP_PUBLIC_JWK: JSON.stringify({
    ...publicKey.export({ format: "jwk" }),
    kid: "fixture",
  }),
  MOUSEFY_MCP_PRIVATE_JWK: JSON.stringify(privateKey.export({ format: "jwk" })),
  MOUSEFY_MCP_REDIRECT_URI: "http://127.0.0.1:54921/callback",
  MOUSEFY_MCP_CLIENT_ID: "codex",
};
const verifier = randomBytes(32).toString("base64url");
const base = {
  redirect_uri: env.MOUSEFY_MCP_REDIRECT_URI,
  client_id: "codex",
  resource: origin + "/api/mcp",
};
const query = {
  ...base,
  response_type: "code",
  scope: "mousefy.reels.read",
  state: "test",
  code_challenge_method: "S256",
  code_challenge: createHash("sha256").update(verifier).digest("base64url"),
};
const token = (code, extra = {}) =>
  new Request(origin + "/oauth/token", {
    method: "POST",
    body: new URLSearchParams({
      ...base,
      grant_type: "authorization_code",
      code_verifier: verifier,
      code,
      ...extra,
    }),
  });
test("OAuth só autoriza em aprovação explícita, valida cliente, usuário e recurso", async () => {
  const store = async () => {
    throw Error("unexpected write");
  };
  const metadata = await serverMetadata(env).json();
  assert.equal(metadata.issuer, origin);
  assert.deepEqual(metadata.scopes_supported, [
    "mousefy.reels.read",
    "mousefy:read",
    "mousefy:write",
  ]);
  for (const extra of [
    { resource: "https://other.example" },
    { redirect_uri: "https://other.example" },
    { client_id: "other" },
    { code_challenge_method: "plain" },
    { scope: "openid" },
  ]) {
    assert.equal(
      (await decision(new URLSearchParams({ ...query, ...extra }), "approve", user, store, env))
        .status,
      400,
    );
  }
  assert.equal(
    (await decision(new URLSearchParams(query), "approve", "unknown", store, env)).status,
    403,
  );
  assert.equal(
    (await decision(new URLSearchParams(query), "review", user, store, env)).status,
    200,
  );
  const denied = await (
    await decision(new URLSearchParams(query), "deny", user, store, env)
  ).json();
  assert.equal(new URL(denied.redirect).searchParams.get("error"), "access_denied");
});
test(
  "PKCE e consumo único em Postgres local até a ferramenta MCP",
  { skip: !process.env.MOUSEFY_TEST_PG },
  async () => {
    const { PGlite } = createRequire(
      resolve(process.env.INTELLIGENCE_PG_TEST_DEPS || ".", "package.json"),
    )("@electric-sql/pglite");
    const db = new PGlite();
    try {
      const space = "22222222-2222-4222-8222-222222222222",
        other = "33333333-3333-4333-8333-333333333333";
      await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key, active boolean default true, deleted_at timestamptz, banned_until timestamptz);
  create table public.workspaces(id uuid primary key,name text,owner_id uuid);
  create table public.workspace_members(workspace_id uuid,user_id uuid,role text);
  create table public.posts(workspace_id uuid,status text,scheduled_at timestamptz,content_type text);
  create function public.platform_approved_user(uuid) returns boolean language sql as $$select active from auth.users where id=$1$$;
  insert into auth.users(id) values('${user}'),('${other}');
  insert into public.workspaces values('${space}','A','${user}'),('${other}','B','${other}');
  insert into public.posts values('${space}','scheduled',now(),'reel'),('${other}','scheduled',now(),'reel');`);
      await db.exec(await readFile("supabase/migrations/20261219101000_mcp_code_once.sql", "utf8"));
      await db.exec(
        await readFile("supabase/migrations/20261228160000_mcp_write_scope.sql", "utf8"),
      );
      await db.exec("set role authenticated");
      await assert.rejects(
        db.query("select public.mcp_code_once('a','b','c',null,null)"),
        /permission denied/,
      );
      await assert.rejects(
        db.query("select public.mcp_code_scoped('a','b','c',null,null,null)"),
        /permission denied/,
      );
      await db.exec("set role service_role");
      const store = async (h, g, c, u = null, w = null, scope) => {
        const statement =
          scope === undefined
            ? "select public.mcp_code_once($1,$2,$3,$4,$5) value"
            : "select public.mcp_code_scoped($1,$2,$3,$4,$5,$6) value";
        const params = [h, g, c, u, w];
        if (scope !== undefined) params.push(scope);
        return (await db.query(statement, params)).rows[0].value;
      };
      const rpc = async (a, u, w = null, id = null) =>
        (await db.query("select public.mcp_access($1,$2,'codex',$3,$4) value", [a, u, w, id]))
          .rows[0].value;
      assert.equal(await store("a".repeat(64), "b".repeat(64), "codex", user, other), null);
      assert.deepEqual(await rpc("spaces", user), [{ id: space, name: "A" }]);
      const issue = async () =>
        new URL(
          (
            await (
              await decision(new URLSearchParams(query), "approve", user, store, env, space)
            ).json()
          ).redirect,
        ).searchParams.get("code");
      const code = await issue();
      for (const extra of [
        { resource: origin + "/wrong" },
        { client_id: "wrong" },
        { code_verifier: "z".repeat(43) },
      ])
        assert.equal((await exchange(token(code, extra), store, env)).status, 400);
      const [r1, r2] = await Promise.all([
        exchange(token(code), store, env),
        exchange(token(code), store, env),
      ]);
      assert.deepEqual([r1.status, r2.status].sort(), [200, 400]);
      const access = (await (r1.ok ? r1 : r2).json()).access_token;
      const run = () =>
        handleMcp(
          new Request(base.resource, {
            method: "POST",
            headers: { authorization: "Bearer " + access, "content-type": "application/json" },
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: 5,
              method: "tools/call",
              params: { name: "mousefy_reels_status" },
            }),
          }),
          async (g, c, action) => rpc(action, g.sub, g.wid, g.gid),
          env,
        );
      assert.equal((await (await run()).json()).result.structuredContent.scheduled, 1);
      const { grants } = await rpc("grants", user);
      const gid = grants[0].id;
      assert.equal(await rpc("check_read", user, space, gid), null);
      assert.equal(await rpc("check_write", user, space, gid), null);
      assert.equal(grants[0].scope, "mousefy.reels.read");
      assert.equal((await rpc("grants", other)).grants.length, 0);
      assert.equal((await rpc("revoke", other, null, gid)).revoked, false);
      assert.equal(await rpc("status", user, other, gid), null);
      assert.equal((await rpc("revoke", user, null, gid)).revoked, true);
      assert.equal((await run()).status, 401);
      const approved = "mousefy:read mousefy:write";
      const scopedQuery = new URLSearchParams({ ...query, scope: "mousefy:write mousefy:read" });
      const consent = (confirmed, who = user, workspace = space, params = scopedQuery) =>
        decision(params, "approve", who, store, env, workspace, confirmed);
      assert.equal((await consent(undefined)).status, 403);
      assert.equal((await consent("mousefy:read")).status, 403);
      assert.equal((await consent(approved, user, other)).ok, false);

      await db.exec(`reset role;
        insert into public.workspace_members values('${space}','${other}','editor');
        set role service_role;
      `);
      assert.equal((await consent(approved, other)).ok, false);
      const readQuery = new URLSearchParams({ ...query, scope: "mousefy:read" });
      const redeem = async (response) => {
        const { redirect } = await response.json();
        return exchange(token(new URL(redirect).searchParams.get("code")), store, env);
      };
      const detailed = await (
        await redeem(await consent("mousefy:read", other, space, readQuery))
      ).json();
      assert.equal(detailed.scope, "mousefy:read");
      const payload = (jwt) => JSON.parse(Buffer.from(jwt.split(".")[1], "base64url"));
      const readId = payload(detailed.access_token).gid;
      assert.equal(await rpc("check_read", other, space, readId), true);
      assert.equal(await rpc("check_write", other, space, readId), null);

      await db.exec(`reset role;
        update public.workspace_members set role='admin' where user_id='${other}';
        set role service_role;
      `);
      const write = await (await redeem(await consent(approved, other))).json();
      assert.equal(write.scope, approved);
      const writeId = payload(write.access_token).gid;
      assert.equal(await rpc("check_write", other, space, writeId), true);
      assert.equal(await rpc("check_write", other, other, writeId), null);
      assert.equal(await rpc("check_write", user, space, writeId), null);

      await db.exec(`begin;reset role;
        update auth.users set active=false where id='${user}';
        set role service_role;
      `);
      assert.equal(await rpc("check_write", other, space, writeId), null);
      assert.equal(await rpc("check_read", other, space, writeId), true);
      await db.exec("rollback");
      assert.equal(await rpc("check_write", other, space, writeId), true);
      assert.equal((await rpc("revoke", other, null, writeId)).revoked, true);
      assert.equal(await rpc("check_read", other, space, writeId), null);
      assert.equal(await rpc("check_write", other, space, writeId), null);

      const nextWrite = await (await redeem(await consent(approved, other))).json();
      const nextWriteId = payload(nextWrite.access_token).gid;
      const awaitingExchange = await consent(approved, other);
      await db.exec(`reset role;
        update public.workspace_members set role='editor' where user_id='${other}';
        set role service_role;
      `);
      assert.equal(await rpc("check_write", other, space, nextWriteId), null);
      assert.equal(await rpc("check_read", other, space, nextWriteId), true);
      assert.equal((await redeem(awaitingExchange)).status, 400);

      const expired = await issue();
      await db.exec(
        "reset role;update public.mcp_authorization_codes set expires_at=now()-interval '1 minute';set role service_role",
      );
      assert.equal((await exchange(token(expired), store, env)).status, 400);
    } finally {
      await db.close();
    }
  },
);
