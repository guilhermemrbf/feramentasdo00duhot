import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

test("TikTok media requires production, active pilot, verified prefix and server key", async () => {
  const env = { VERCEL_ENV: "production", TIKTOK_OAUTH_PILOT_ENABLED: "true" };
  const config = {
    prefix: "https://mousefy.online/api/social/tiktok/media/",
    media_key: "x".repeat(48),
  };
  let data = null;
  const supabaseAdmin = {
    rpc(name) {
      assert.equal(name, "tiktok_pilot_media_config");
      return { maybeSingle: async () => ({ data }) };
    },
  };
  const exports = {};
  const source = readFileSync("src/lib/tiktok-media.server.ts", "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
  new Function("exports", "require", "process", js)(
    exports,
    (name) => (name.includes("staging") ? { createTikTokStaging: () => "ok" } : { supabaseAdmin }),
    { env },
  );
  const check = exports.mousefyTikTokMedia;
  assert.equal(await check(), undefined);
  data = { ...config, prefix: "https://example.com/" };
  assert.equal(await check(), undefined);
  data = { ...config, media_key: "short" };
  assert.equal(await check(), undefined);
  data = config;
  assert.equal(await check(), "ok");
  env.VERCEL_ENV = "preview";
  assert.equal(await check(), undefined);
  env.VERCEL_ENV = "production";
  env.AUTOMATIC_POST_TIKTOK_ENABLED = "false";
  assert.equal(await check(), undefined);
});
