import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { SOCIAL_PROVIDER_COMING_SOON } from "../src/lib/social-availability.ts";

const require = createRequire(import.meta.url);
const workspaceId = "00000000-0000-4000-8000-000000000001";
const scoped = { workspaceId, accountId: workspaceId, mediaAssetId: workspaceId };
const pilotWorkspaceId = "00000000-0000-4000-8000-000000000002";
let pilotScope;
let pilotRole = false;
let pilotReads = 0;

function unexpectedAccess() {
  assert.fail("Blocked provider attempted to access a backend or mutate OAuth cookies");
}

function createServerFn() {
  let validator;
  return {
    middleware() {
      return this;
    },
    validator(schema) {
      validator = schema;
      return this;
    },
    handler(handler) {
      return (data) =>
        handler({
          data: validator.parse(data),
          context: { userId: workspaceId, supabase: { rpc: unexpectedAccess } },
        });
    },
  };
}

function load(path) {
  const file = new URL("../src/" + path, import.meta.url);
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    fileName: path,
  });
  const module = { exports: {} };
  const resolve = (name) => {
    if (name === "@tanstack/react-start") return { createServerFn };
    if (name === "@tanstack/react-router") {
      return { createFileRoute: () => (options) => options, redirect: (options) => options };
    }
    if (name === "@tanstack/react-start/server") {
      return {
        deleteCookie: unexpectedAccess,
        getCookie: unexpectedAccess,
        setCookie: unexpectedAccess,
      };
    }
    if (name === "@/integrations/supabase/platform-middleware") return {};
    if (name === "@/lib/social-availability") return load("lib/social-availability.ts");
    if (name === "@/lib/tiktok-oauth-pilot.server")
      return {
        readTikTokOAuthPilot: () => pilotScope,
        isTikTokOAuthPilotAllowed: (workspace, user) =>
          workspace === pilotScope?.workspaceId && user === pilotScope?.userId,
      };
    if (name === "@/lib/social-queue.server" && pilotScope)
      return {
        socialQueueActorAllowed: async (workspace, user) => {
          assert.equal(workspace, pilotWorkspaceId);
          assert.equal(user, workspaceId);
          return pilotRole;
        },
        loadSocialQueue: async (workspace, provider, user) => {
          assert.equal(workspace, pilotWorkspaceId);
          assert.equal(provider, "tiktok");
          assert.equal(user, workspaceId);
          pilotReads++;
          return { publishingEnabled: false, media: [], jobs: [] };
        },
        loadTikTokOptions: async () => ({ privacyLevels: ["SELF_ONLY", "PUBLIC_TO_EVERYONE"] }),
        enqueueSocialPost: async (data, actor) => {
          assert.equal(data.settings.privacyLevel, "SELF_ONLY");
          assert.equal(data.workspaceId, pilotWorkspaceId);
          assert.equal(actor, workspaceId);
          return { id: "pilot-job" };
        },
      };
    if (name === "@/lib/social-oauth.server" && pilotScope)
      return {
        removeSocialConnection: async (workspace, id, provider) => {
          assert.equal(workspace, pilotWorkspaceId);
          assert.equal(id, workspaceId);
          assert.equal(provider, "tiktok");
          return { disconnected: true };
        },
        readSocialConnections: async (workspace, tiktokPilot) => {
          assert.equal(workspace, pilotWorkspaceId);
          assert.equal(tiktokPilot, true);
          return { configured: { youtube: false, tiktok: true }, accounts: [] };
        },
      };
    if (name === "@/lib/social-queue") return load("lib/social-queue.ts");
    if (name === "./SocialPreferences") return {SocialPreferences:unexpectedAccess};
    if (name === "@/lib/postkit-reel-batch") return { captionWithHashtags: unexpectedAccess };
    if (name === "./ScheduleSteps") return { ScheduleSteps: unexpectedAccess };
    if (name === "./SocialPlanner") return { SocialPlanner: unexpectedAccess };
    if (name === "./SocialVideo") return { SocialVideo: unexpectedAccess };
    if (name === "./TikTokOverview") return { TikTokOverview: unexpectedAccess };
    if (name === "./TikTokDriveImport") return { TikTokDriveImport: unexpectedAccess };
    if (name === "@/components/ui/button") return { Button: unexpectedAccess };
    if (name === "@/lib/api/social-oauth.functions")
      return load("lib/api/social-oauth.functions.ts");
    if (name === "@/lib/api/social-queue.functions")
      return load("lib/api/social-queue.functions.ts");
    if (["react", "react/jsx-runtime", "lucide-react", "zod"].includes(name)) return require(name);
    unexpectedAccess();
  };
  new Function("require", "module", "exports", outputText)(resolve, module, module.exports);
  return module.exports;
}

const settings = {
  tiktok: {
    title: "Vídeo de teste",
    creatorUsername: "fixture",
    privacyLevel: "SELF_ONLY",
    allowComments: false,
    allowDuet: false,
    allowStitch: false,
    brandOrganic: false,
    brandedContent: false,
    isAigc: false,
    acceptedMusicUsage: true,
  },
};

const oauth = load("lib/api/social-oauth.functions.ts");
const queue = load("lib/api/social-queue.functions.ts");
const callback = load("routes/api/social/$provider/oauth/callback.ts").Route.server.handlers.GET;

for (const provider of ["tiktok"]) {
  test(provider + " blocks OAuth start and direct callback", async () => {
    await assert.rejects(oauth.startSocialOAuth({ workspaceId, provider }), {
      message: SOCIAL_PROVIDER_COMING_SOON,
    });

    const response = await callback({
      params: { provider },
      request: new Request(
        "https://fixture.example.test/callback?code=fixture&state=" + "a".repeat(32),
      ),
    });
    assert.equal(response.status, 403);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.equal(response.headers.has("Location"), false);
    assert.equal(await response.text(), SOCIAL_PROVIDER_COMING_SOON);
  });

  test(provider + " blocks queue reads and changes even with valid input", async () => {
    const data = { ...scoped, provider };
    const blocked = { error: SOCIAL_PROVIDER_COMING_SOON };

    assert.deepEqual(await queue.listSocialQueue(data), {
      ...blocked,
      publishingEnabled: false,
      media: [],
      jobs: [],
    });
    assert.deepEqual(await queue.previewSocialMedia(data), blocked);
    assert.deepEqual(await queue.cancelSocialPost({ ...data, id: workspaceId }), blocked);
    assert.deepEqual(
      await queue.scheduleSocialPost({
        ...data,
        publishAt: "2099-01-01T12:00:00Z",
        approved: true,
        settings: settings[provider],
      }),
      blocked,
    );
  });
}

test("connection listing, disconnect and TikTok options honor the release gate", async () => {
  await assert.rejects(oauth.listSocialConnections(scoped), /attempted to access a backend/);
  await assert.rejects(
    oauth.disconnectSocialConnection({ workspaceId, connectionId: workspaceId, provider: "tiktok" }),
    { message: SOCIAL_PROVIDER_COMING_SOON },
  );
  assert.deepEqual(await queue.getTikTokOptions(scoped), { error: SOCIAL_PROVIDER_COMING_SOON });
});

test("TikTok pilot API is restricted to the configured actor, workspace, and editor role", async () => {
  const pilotData = { ...scoped, workspaceId: pilotWorkspaceId, provider: "tiktok" };
  const schedule = { ...pilotData, approved: true, publishAt: "2099-01-01T12:00:00Z" };
  const blocked = { error: SOCIAL_PROVIDER_COMING_SOON };
  try {
    pilotScope = { workspaceId: pilotWorkspaceId, userId: workspaceId };
    assert.deepEqual(await queue.getTikTokOptions(scoped), blocked);
    assert.deepEqual(await queue.getTikTokOptions(pilotData), {
      error: "Seu acesso não permite editar a fila deste espaço de trabalho.",
    });
    await assert.rejects(oauth.listSocialConnections(pilotData), {
      message: "Acesso à operação indisponível.",
    });
    const disconnect = { workspaceId: pilotWorkspaceId, connectionId: workspaceId, provider: "tiktok" };
    await assert.rejects(oauth.disconnectSocialConnection(disconnect), {
      message: "Acesso à operação indisponível.",
    });
    assert.equal(pilotReads, 0);

    pilotRole = true;
    assert.deepEqual(await queue.listSocialQueue(pilotData), {
      publishingEnabled: false,
      media: [],
      jobs: [],
    });
    assert.equal(pilotReads, 1);
    assert.deepEqual(await oauth.disconnectSocialConnection(disconnect), { disconnected: true });
    assert.deepEqual(await oauth.listSocialConnections(pilotData), {
      configured: { youtube: false, tiktok: true },
      accounts: [],
    });
    assert.deepEqual(await queue.getTikTokOptions(pilotData), {
      creator: { privacyLevels: ["SELF_ONLY"] },
    });
    assert.deepEqual(await queue.scheduleSocialPost({ ...schedule, settings: settings.tiktok }), {
      id: "pilot-job",
    });
    assert.deepEqual(
      await queue.scheduleSocialPost({
        ...schedule,
        settings: {
          ...settings.tiktok,
          privacyLevel: "PUBLIC_TO_EVERYONE",
        },
      }),
      { error: "O piloto do TikTok permite publicar apenas para você." },
    );

    pilotScope.userId = pilotWorkspaceId;
    assert.deepEqual(await queue.getTikTokOptions(pilotData), blocked);
  } finally {
    pilotScope = undefined;
    pilotRole = false;
  }
});

test("legacy TikTok URL goes through the gated Automatic Post route", () => {
  const { Route } = load("routes/automacao-tiktok.tsx");
  assert.throws(Route.beforeLoad, {
    to: "/automacao-instagram",
    search: { provider: "tiktok" },
    statusCode: 301,
    replace: true,
  });
});

test("direct workspace rendering shows Em breve without actionable publishing UI", () => {
  const { SocialWorkspace } = load("components/postkit/SocialWorkspace.tsx");
  for (const [provider, label] of [
    ["tiktok", "TikTok"],
  ]) {
    for (const section of ["accounts", "library", "schedule"]) {
      const html = renderToStaticMarkup(
        createElement(SocialWorkspace, {
          workspaceId,
          provider,
          section,
          onSection: unexpectedAccess,
        }),
      );
      assert.ok(html.includes(label + " · Em breve"));
      assert.ok(html.includes(SOCIAL_PROVIDER_COMING_SOON));
      assert.doesNotMatch(html, /<(a|button|form|input|select)\b/u);
    }
  }
});
