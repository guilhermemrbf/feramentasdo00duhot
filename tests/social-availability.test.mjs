import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

test("coming-soon destinations reject OAuth, queue and preview before touching integrations", async () => {
  const { outputFiles } = await build({
    stdin: {
      contents: `
        export * from "./src/lib/api/social-oauth.functions";
        export * from "./src/lib/api/social-queue.functions";
        export { Route } from "./src/routes/api/social/$provider/oauth/callback";
      `,
      resolveDir: process.cwd(),
    },
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
    plugins: [
      {
        name: "social-endpoint-fixtures",
        setup(builder) {
          const mocks = {
            "@/lib/tiktok-oauth-pilot.server": "export const isTikTokOAuthPilotAllowed = () => false, readTikTokOAuthPilot = () => null;",
            "@tanstack/react-start": `
              export const createServerFn = () => ({
                middleware() { return this; },
                validator(schema) { this.schema = schema; return this; },
                handler(fn) {
                  return async (data) => fn({
                    data: this.schema.parse(data),
                    context: { get supabase() { throw new Error("unexpected database access"); } },
                  });
                },
              });
            `,
            "@tanstack/react-start/server": `
              function unexpected() { throw new Error("unexpected OAuth access"); }
              export const getRequest = unexpected, setCookie = unexpected,
                getCookie = unexpected, deleteCookie = unexpected;
            `,
            "@tanstack/react-router": "export const createFileRoute = () => (options) => options;",
            "@/integrations/supabase/platform-middleware":
              "export const requirePlatformAccess = {};",
          };
          builder.onResolve(
            { filter: /^(@tanstack\/|@\/integrations\/supabase\/platform-middleware$)/ },
            ({ path }) => {
              return { path, namespace: "mocks" };
            },
          );
          builder.onResolve({ filter: /^@\/lib\/.*\.server$/ }, ({ path }) => {
            return { path, namespace: "mocks" };
          });
          builder.onLoad({ filter: /.*/, namespace: "mocks" }, ({ path }) => ({
            contents: mocks[path] ?? 'throw new Error("unexpected integration access");',
          }));
        },
      },
    ],
  });
  const api = await import(
    `data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString("base64")}`
  );
  const id = "44444444-4444-4444-8444-444444444444";
  const workspace = { workspaceId: id };
  const pending = /em breve/i;
  for (const provider of ["youtube", "tiktok"]) {
    const scope = { ...workspace, provider };
    await assert.rejects(() => api.startSocialOAuth(scope), pending);
    const queue = await api.listSocialQueue(scope);
    assert.match(queue.error, pending);
    assert.equal(queue.publishingEnabled, false);
    assert.deepEqual(queue.media, []);
    assert.deepEqual(queue.jobs, []);
    const settings =
      provider === "youtube"
        ? { title: "Demonstração", selfDeclaredMadeForKids: false }
        : {
            title: "Demonstração",
            creatorUsername: "fixture",
            privacyLevel: "SELF_ONLY",
            allowComments: false,
            allowDuet: false,
            allowStitch: false,
            brandOrganic: false,
            brandedContent: false,
            isAigc: false,
            acceptedMusicUsage: true,
          };
    const schedule = await api.scheduleSocialPost({
      ...scope,
      settings,
      accountId: id,
      mediaAssetId: id,
      publishAt: "2030-01-01T09:00:00-03:00",
      approved: true,
    });
    assert.match(schedule.error, pending);
    assert.match((await api.cancelSocialPost({ ...scope, id })).error, pending);
    assert.match((await api.previewSocialMedia({ ...scope, mediaAssetId: id })).error, pending);
    await assert.rejects(() => api.previewSocialMedia({ ...workspace, mediaAssetId: id }));
    const callback = await api.Route.server.handlers.GET({
      params: { provider },
      request: new Request(`http://localhost/api/social/${provider}/oauth/callback?code=fixture`),
    });
    assert.equal(callback.status, 403);
    assert.equal(callback.headers.get("cache-control"), "no-store");
    assert.match(await callback.text(), pending);
  }
  assert.deepEqual(await api.listSocialConnections(workspace), {
    configured: { youtube: false, tiktok: false },
    accounts: [],
  });
  await assert.rejects(
    () => api.disconnectSocialConnection({ ...workspace, connectionId: id }),
    pending,
  );
  assert.match((await api.getTikTokOptions({ ...workspace, accountId: id })).error, pending);
});
