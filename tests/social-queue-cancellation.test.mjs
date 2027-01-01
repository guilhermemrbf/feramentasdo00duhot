import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { createClient } from "@supabase/supabase-js";

const queueModule = new URL("../src/lib/social-queue.server.ts", import.meta.url).href;
const mockDependencies = {
  "./social-pages": ["socialPages"],
  "./shorts-metrics.server": ["shortLink", "shortsMetrics"],
  "./tiktok-oauth-pilot.server": ["isTikTokOAuthPilotAllowed", "readTikTokOAuthPilot"],
  "./tiktok-media.server": ["mousefyTikTokMedia"],
  "./social-receipts.server": ["publicationVerdict", "reconcilePublicationReceipt"],
  "./automatic-post-dispatch.server": ["dispatchDestination"],
  "./automatic-post-tiktok.server": [
    "queryTikTokCreatorInfo", "TikTokPostingError", "validateTikTokConsent", "validateTikTokVideo",
  ],
  "./instagram-drive.server": ["createDriveReader"],
  "./instagram-drive-publishing.server": ["stageDriveStoryPreview"],
  "./social-oauth.server": ["getSocialAccessToken", "getSocialConnection"],
  "./social-queue": ["fitsSocialVideo", "socialScheduleInput"],
  "./social-availability": ["isSocialProviderAvailable"],
  "./social-oauth-protocol.server": ["socialOAuthConfig"],
};

const dbKey = Symbol.for("social-queue-cancellation.test");
let fetchResult;
globalThis[dbKey] = createClient("https://database.example.test", "test-key", {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: (...args) => fetchResult(...args) },
});

const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL === queueModule) {
      const names = mockDependencies[specifier];
      const source =
        specifier === "@/integrations/supabase/client.server"
          ? 'export const supabaseAdmin = globalThis[Symbol.for("social-queue-cancellation.test")];'
          : names?.map((name) => `export const ${name} = undefined;`).join("\n");
      if (source) {
        return { url: "data:text/javascript," + encodeURIComponent(source), shortCircuit: true };
      }
    }
    return next(specifier, context);
  },
});

const { removeSocialAccountQueue } = await import(queueModule);
hooks.deregister();
delete globalThis[dbKey];

test("cancel all uses one scoped update and counts across pages", async () => {
  const scope = {
    workspace_id: "eq.workspace",
    external_account: "eq.account",
    state: "eq.queued",
    lease: "is.null",
    remote_id: "is.null",
  };
  let requests = 0;
  for (const provider of ["youtube", "tiktok"]) {
    fetchResult = async (url, request) => {
      requests += 1;
      const parsed = new URL(url);
      assert.equal(parsed.pathname, "/rest/v1/automatic_post_destinations");
      assert.equal(request.method, "PATCH");
      assert.equal(new Headers(request.headers).get("prefer"), "count=exact");
      assert.deepEqual(JSON.parse(request.body), { state: "cancelled" });
      assert.deepEqual(Object.fromEntries(parsed.searchParams), {
        ...scope,
        provider: `eq.${provider}`,
        ...(provider === "tiktok"
          ? { approved_by: "eq.actor", "settings->>privacyLevel": "eq.SELF_ONLY" }
          : {}),
      });
      return new Response(null, { status: 204, headers: { "content-range": "*/1205" } });
    };
    assert.deepEqual(await removeSocialAccountQueue("workspace", provider, "account", "actor"), {
      cancelledCount: 1205,
    });
  }
  assert.equal(requests, 2);
});

test("empty or already cancelled queues return zero and failed writes return an error", async () => {
  fetchResult = async () =>
    new Response(null, { status: 204, headers: { "content-range": "*/0" } });
  assert.deepEqual(await removeSocialAccountQueue("workspace", "youtube", "account", "actor"), {
    cancelledCount: 0,
  });
  fetchResult = async () => new Response(null, { status: 500 });
  assert.match(
    (await removeSocialAccountQueue("workspace", "youtube", "account", "actor")).error,
    /Não foi possível cancelar/,
  );
});
