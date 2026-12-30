import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import ts from "typescript";

const require = createRequire(import.meta.url);
const workspaceId = "00000000-0000-4000-8000-000000000001";
const userId = "00000000-0000-4000-8000-000000000002";
const otherId = "00000000-0000-4000-8000-000000000003";
const origin = "https://mousefy.example.test";
const startUrl = origin + "/api/social/tiktok/oauth/pilot/start";
const callbackUrl = origin + "/api/social/tiktok/oauth/callback";
const state = "a".repeat(32);
const verifier = "b".repeat(43);
const authorizationUrl = "https://www.tiktok.com/v2/auth/authorize/";
const env = {
  TIKTOK_OAUTH_PILOT_ENABLED: "true",
  TIKTOK_OAUTH_PILOT_WORKSPACE_ID: workspaceId,
  TIKTOK_OAUTH_PILOT_USER_ID: userId,
  SUPABASE_URL: "https://db.example.test",
  SUPABASE_PUBLISHABLE_KEY: "fixture",
};

function setupEnv(t) {
  const previous = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  Object.assign(process.env, env);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

function load(path, mocks = {}) {
  const source = readFileSync(new URL("../src/" + path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  });
  const module = { exports: {} };
  const resolve = (name) => (name in mocks ? mocks[name] : require(name));
  new Function("require", "module", "exports", outputText)(resolve, module, module.exports);
  return module.exports;
}

test("pilot start is disabled by default and restricted to the configured authenticated pair", async (t) => {
  setupEnv(t);
  const gate = load("lib/tiktok-oauth-pilot.server.ts", {
    "@/integrations/supabase/client.server": {
      supabaseAdmin: {
        rpc(name) {
          assert.equal(name, "tiktok_pilot_owner");
          return {
            maybeSingle: async () => ({
              data: {
                workspace_id: process.env.TIKTOK_OAUTH_PILOT_WORKSPACE_ID,
                user_id: process.env.TIKTOK_OAUTH_PILOT_USER_ID,
              },
            }),
          };
        },
      },
    },
  });
  let identity = userId;
  const begin = t.mock.fn(async () => ({ authorizationUrl, state, verifier }));
  const setCookie = t.mock.fn();
  const getUser = t.mock.fn(async () => ({ data: { user: identity ? { id: identity } : null } }));
  const { startTikTokOAuthPilot } = load("lib/tiktok-oauth-pilot-start.server.ts", {
    "./tiktok-oauth-pilot.server": gate,
    "./social-oauth.server": {
      beginSocialOAuth: begin,
      socialOAuthCookie: (...args) => {
        assert.deepEqual(args, ["tiktok", state, true]);
        return { name: "pilot-verifier", options: { httpOnly: true } };
      },
    },
    "@supabase/supabase-js": { createClient: () => ({ auth: { getUser } }) },
    "@tanstack/react-start/server": { setCookie },
  });
  const request = (workspace = workspaceId, token = "abc.def.ghi") =>
    new Request(startUrl, {
      method: "POST",
      body: JSON.stringify({ workspaceId: workspace }),
      headers: token ? { Authorization: "Bearer " + token } : {},
    });

  delete process.env.TIKTOK_OAUTH_PILOT_ENABLED;
  assert.equal((await startTikTokOAuthPilot(request())).status, 404);
  process.env.TIKTOK_OAUTH_PILOT_ENABLED = "true";
  process.env.TIKTOK_OAUTH_PILOT_USER_ID = "invalid";
  assert.equal((await startTikTokOAuthPilot(request())).status, 404);
  process.env.TIKTOK_OAUTH_PILOT_USER_ID = userId;
  assert.equal((await startTikTokOAuthPilot(request(workspaceId, ""))).status, 401);
  assert.equal(getUser.mock.callCount(), 1);
  identity = null;
  assert.equal((await startTikTokOAuthPilot(request())).status, 401);
  const check = () =>
    startTikTokOAuthPilot(
      new Request(startUrl + "?workspaceId=" + workspaceId, {
        headers: { Authorization: "Bearer abc.def.ghi" },
      }),
    );
  identity = otherId;
  assert.equal((await check()).status, 403);
  assert.equal((await startTikTokOAuthPilot(request())).status, 403);
  identity = userId;
  assert.equal((await startTikTokOAuthPilot(request(otherId))).status, 403);
  assert.equal((await check()).status, 204);
  assert.equal(begin.mock.callCount(), 0);
  assert.equal(setCookie.mock.callCount(), 0);

  const response = await startTikTokOAuthPilot(request());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), { authorizationUrl });
  assert.deepEqual(begin.mock.calls[0].arguments, ["tiktok", workspaceId, userId, origin, true]);
  assert.deepEqual(setCookie.mock.calls[0].arguments, [
    "pilot-verifier",
    verifier,
    { httpOnly: true },
  ]);
});

test("callback rejects ordinary or revoked pilot states and completes only a valid single-use state", async (t) => {
  setupEnv(t);
  let entry = { workspace_id: workspaceId, user_id: otherId };
  let browserVerifier;
  const finish = t.mock.fn(async () => {});
  const consume = t.mock.fn(async (...args) => {
    assert.deepEqual(args, ["tiktok", state, verifier, true]);
    const current = entry;
    entry = null;
    return current;
  });
  const gate = load("lib/tiktok-oauth-pilot.server.ts", {
    "@/integrations/supabase/client.server": {
      supabaseAdmin: {
        rpc(name) {
          assert.equal(name, "tiktok_pilot_owner");
          return {
            maybeSingle: async () => ({
              data: {
                workspace_id: process.env.TIKTOK_OAUTH_PILOT_WORKSPACE_ID,
                user_id: process.env.TIKTOK_OAUTH_PILOT_USER_ID,
              },
            }),
          };
        },
      },
    },
  });
  const { Route } = load("routes/api/social/$provider/oauth/callback.ts", {
    "@tanstack/react-router": { createFileRoute: () => (options) => options },
    "@tanstack/react-start/server": {
      getCookie: (name) => (name === "pilot-verifier" ? browserVerifier : null),
      deleteCookie: () => {},
    },
    "@/lib/social-availability": {
      isSocialProviderAvailable: () => false,
      SOCIAL_PROVIDER_COMING_SOON: "Em breve",
    },
    "@/lib/tiktok-oauth-pilot.server": gate,
    "@/lib/social-oauth-protocol.server": {
      socialOAuthConfig: () => ({ callbackUrl: new URL(callbackUrl) }),
    },
    "@/lib/social-oauth.server": {
      consumeSocialState: consume,
      finishSocialOAuth: finish,
      socialOAuthCookie: (...args) => {
        assert.deepEqual(args, ["tiktok", state, true]);
        return { name: "pilot-verifier" };
      },
    },
  });
  const callback = (provider = "tiktok") =>
    Route.server.handlers.GET({
      params: { provider },
      request: new Request(`${callbackUrl}?state=${state}&code=fixture`, {
        headers: { cookie: "mousefy-social-tiktok-pilot-state=1" },
      }),
    });

  assert.equal((await callback("youtube")).status, 403);
  assert.equal(
    (await callback()).headers.get("Location"),
    "/piloto-tiktok?social_oauth=error&reason=invalid_state",
  );
  assert.equal(consume.mock.callCount(), 0);
  browserVerifier = verifier;
  assert.equal(
    (await callback()).headers.get("Location"),
    "/piloto-tiktok?social_oauth=error&reason=invalid_state",
  );
  assert.equal(finish.mock.callCount(), 0);

  entry = { workspace_id: workspaceId, user_id: userId };
  delete process.env.TIKTOK_OAUTH_PILOT_ENABLED;
  assert.equal((await callback()).status, 403);
  assert.equal(consume.mock.callCount(), 1);
  process.env.TIKTOK_OAUTH_PILOT_ENABLED = "true";
  const success = await callback();
  assert.equal(success.status, 303);
  assert.equal(success.headers.get("Location"), "/piloto-tiktok?social_oauth=success");
  assert.equal(
    (await callback()).headers.get("Location"),
    "/piloto-tiktok?social_oauth=error&reason=invalid_state",
  );
  assert.equal(finish.mock.callCount(), 1);
  assert.deepEqual(finish.mock.calls[0].arguments, [
    "tiktok",
    workspaceId,
    userId,
    "fixture",
    verifier,
    true,
  ]);
});
