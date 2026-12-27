import assert from "node:assert/strict";
import http from "node:http";
import https from "node:https";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { spawn } from "node:child_process";
import { instagramOAuthResult } from "../src/lib/instagram-oauth-result.ts";
import { oauthAttemptCookie } from "../src/lib/instagram-oauth.server.ts";
const require = createRequire(
  resolve(process.env.INTELLIGENCE_PG_TEST_DEPS || ".", "package.json"),
);
const { chromium, firefox, webkit } = require("playwright-core");
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
async function fixtureAttemptId(popup) {
  const state = new URL(popup.url()).searchParams.get("state");
  assert.ok(state);
  return (await oauthAttemptCookie("test", state)).slice(-22);
}
const user = {
  id: id(99),
  email: "fixture@example.test",
  role: "authenticated",
  is_anonymous: false,
  app_metadata: { provider: "google" },
  user_metadata: {},
};
const now = Math.floor(Date.now() / 1000),
  enc = (x) => Buffer.from(JSON.stringify(x)).toString("base64url");
const token =
  enc({ alg: "HS256" }) +
  "." +
  enc({ sub: user.id, role: "authenticated", iat: now, exp: now + 3600 }) +
  ".fixture";
const multipleAccountsSmoke = process.env.MOUSEFY_MULTIPLE_ACCOUNTS_SMOKE === "1";
const oauthTabSmoke = process.env.MOUSEFY_OAUTH_TAB_SMOKE === "1";
const oauthTlsDir = multipleAccountsSmoke || oauthTabSmoke
  ? process.env.MOUSEFY_OAUTH_TEST_TLS_DIR
  : undefined;
if ((multipleAccountsSmoke || oauthTabSmoke) && !oauthTlsDir) {
  throw new Error("Set MOUSEFY_OAUTH_TEST_TLS_DIR to a local test certificate directory (cert.pem, key.pem).");
}
const oauthTlsCert = oauthTlsDir ? readFileSync(resolve(oauthTlsDir, "cert.pem"), "utf8") : undefined;
const web = (oauthTlsDir ? "https" : "http") + "://127.0.0.1:4384",
  apiUrl = "http://127.0.0.1:4385";
const saved = [];
const calls = [];
let stories = 0;
let simulateIncompleteReport = false;
let workerActive = false;
let workerDestinationEnabled = false;
let accountVerifiedAt = "2026-11-15T00:00:00Z";
let accountBDisconnected = false;
let accountBExpired = false;
let disconnections = 0;
let firstAccountRead = true;
let freshWorkspace = false;
let appRow = null;
let freshAccount = null;
let googleCodeExchanged = false;
const connectReceiptSmoke = process.env.MOUSEFY_CONNECT_RECEIPT_SMOKE === "1";
let platformStatus = connectReceiptSmoke || process.env.MOUSEFY_STORY_DELIVERY_SMOKE === "1" ? "admin" : "approved";
let platformExpiry = null;
let createdInvite = false;
let leadDecision = "pending";
let emailLinkSent = false;
let newLeadSignedUp = false;
const fixtureInvite = "e".repeat(64);
const customerApp = "12345678901";
const customerConfig = "12345678902";
const customerSecret = "3".repeat(32);
const customerToken = "customer-access-token";
let releaseInitialAccounts;
const initialAccountsGate = new Promise((resolve) => {
  releaseInitialAccounts = resolve;
});
const library = new Map();
const copies = [];
const storyRows = [];
let storyProgram = null;
let storyProgramInput;
const storyDeliverySmoke = process.env.MOUSEFY_STORY_DELIVERY_SMOKE === "1";
const storyEditorWrites = [];
const cardsSmoke = process.env.MOUSEFY_CARDS_SMOKE === "1";
let visibleFixtureAccounts = 1;
let failFixtureAccountRead = false;
const overviewSmoke = process.env.MOUSEFY_OVERVIEW_SMOKE === "1";
const storyDriveSmoke = process.env.MOUSEFY_STORY_DRIVE_SMOKE === "1";
const storyFolderId = "FixtureStoriesFolder";
const driveImports = [];
const api = http.createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", web);
  res.setHeader(
    "Access-Control-Allow-Headers",
    "authorization,apikey,content-type,x-client-info,x-supabase-api-version,accept-profile,content-profile,prefer,range,x-upsert",
  );
  res.setHeader("Access-Control-Expose-Headers", "Content-Range");
  res.setHeader("Access-Control-Allow-Methods", "GET,HEAD,POST,PATCH,OPTIONS");
  res.setHeader("Content-Type", "application/json");
  if (req.method === "OPTIONS") return res.writeHead(204).end();
  const url = new URL(req.url, apiUrl),
    name = url.pathname.split("/").at(-1);
  calls.push(name);
  const chunks = [];
  for await (const c of req) chunks.push(c);
  let input = {};
  try {
    input = chunks.length ? JSON.parse(Buffer.concat(chunks)) : {};
  } catch {}
  let body = [];
  if (url.pathname.includes("/storage/v1/object/list/"))
    body = [...library.entries()]
      .filter(([key]) => key.startsWith(input.prefix + "/"))
      .slice(input.offset || 0, (input.offset || 0) + (input.limit || 100))
      .map(([key, value]) => ({
        name: key.slice(input.prefix.length + 1),
        id: key,
        metadata: { size: value.length, mimetype: "image/png" },
      }));
  else if (url.pathname === "/storage/v1/object/copy") {
    copies.push(input);
    body = { Key: input.destinationKey };
  } else if (url.pathname.includes("/storage/v1/object/sign/"))
    body = { signedURL: "/object/sign/postkit-media/fixture.png?token=fixture" };
  else if (url.pathname.startsWith("/storage/v1/object/postkit-media/") && req.method === "POST") {
    const key = decodeURIComponent(url.pathname.slice("/storage/v1/object/postkit-media/".length));
    library.set(key, Buffer.concat(chunks));
    body = { Key: key };
  }

  if (name === "platform_access_status") {
    body = {
      status: platformStatus,
      trial_expires_at: platformExpiry,
      server_now: new Date().toISOString(),
    };
  }
  if (name === "platform_is_approved") {
    body =
      ["approved", "admin"].includes(platformStatus) ||
      (platformStatus === "trial" && Date.parse(platformExpiry ?? "") > Date.now());
  }
  if (name === "sales_overview") {
    body = {
      approved: 0,
      gross_cents: 0,
      reported_net_cents: null,
      reversed_cents: 0,
      reversed: 0,
      refund_or_dispute_count: 0,
      with_net: 0,
      devices: 0,
      series: [],
      monthly: [],
      goal_cents: null,
      month_gross_cents: 0,
      recent: [],
      links: [],
    };
  }
  if (name === "get_postkit_dashboard_performance") {
    body = {
      published: 0,
      active: 0,
      connected: 0,
      views: freshWorkspace ? null : 800,
      measured: freshWorkspace ? 0 : 1,
      reels: freshWorkspace ? 0 : 2,
      accountNames: {},
      ranking: [],
    };
  }
  if (name === "platform_admin_leads") {
    body = [
      {
        id: id(123),
        name: "Lead Fixture",
        email: "lead@example.test",
        decision: leadDecision,
        created_at: new Date().toISOString(),
        verified_at: new Date().toISOString(),
      },
    ];
  }
  if (name === "platform_admin_decide") {
    assert.equal(input.p_user, id(123));
    assert.equal(input.p_decision, "approved");
    leadDecision = input.p_decision;
    body = null;
  }
  if (name === "platform_admin_invites") body = [];
  if (name === "platform_admin_create_invite") {
    assert.equal(input.p_email, "invite@example.test");
    createdInvite = true;
    body = fixtureInvite;
  }
  if (name === "platform_start_trial") {
    assert.equal(input.p_token, fixtureInvite);
    platformStatus = "trial";
    platformExpiry = new Date(Date.now() + 8000).toISOString();
    body = {
      status: platformStatus,
      trial_expires_at: platformExpiry,
      server_now: new Date().toISOString(),
    };
  }
  if (name === "signup") {
    assert.equal(input.email, "new-lead@example.test");
    assert.equal(input.data.full_name, "Lead de Teste");
    newLeadSignedUp = true;
    body = { ...user, email: input.email };
  }
  if (name === "otp") {
    assert.equal(input.email, "new-lead@example.test");
    emailLinkSent = true;
    body = {};
  }
  if (name === "user") body = user;
  if (name === "token" && url.searchParams.get("grant_type") === "password") {
    assert.equal(input.email, "fixture@example.test");
    assert.equal(input.password, "fixture-password-only");
    body = {
      access_token: token,
      refresh_token: "fixture",
      token_type: "bearer",
      expires_in: 3600,
      user,
    };
  }
  if (name === "token" && url.searchParams.get("grant_type") === "pkce") {
    assert.equal(input.auth_code, "google-fixture-code");
    assert.match(input.code_verifier, /^[a-zA-Z0-9._~-]{43,128}$/);
    googleCodeExchanged = true;
    body = {
      access_token: token,
      refresh_token: "fixture",
      token_type: "bearer",
      expires_in: 3600,
      user,
    };
  }
  if (name === "ensure_postkit_workspace")
    body = [
      {
        id: id(freshWorkspace ? 5 : 1),
        name: "Operação de teste",
        timezone: "America/Sao_Paulo",
        owner_id: user.id,
      },
    ];
  if (name === "has_workspace_role") body = true;
  if (name === "workspaces") body = [{ owner_id: user.id }];
  if (name === "workspace_members") body = [];
  if (name === "instagram_workspace_apps") {
    assert.equal(req.headers.apikey, "fixture-service");
    const config = freshWorkspace
      ? appRow
      : { revision: id(41), app_id: null, login_config_id: null };
    if (config && url.searchParams.get("select") !== "app_id,login_config_id,secret_ciphertext") {
      const { secret_ciphertext: _secret, ...publicConfig } = config;
      body = [publicConfig];
    } else body = config ? [config] : [];
  }
  if (name === "save_instagram_workspace_app") {
    assert.equal(req.headers.apikey, "fixture-service");
    assert.equal(input.p_workspace_id, id(5));
    assert.equal(input.p_user_id, user.id);
    assert.equal(input.p_app_id, customerApp);
    assert.match(input.p_secret_ciphertext, /^v1\./);
    assert.ok(!input.p_secret_ciphertext.includes(customerSecret));
    appRow = {
      revision: id(42),
      app_id: input.p_app_id,
      login_config_id: input.p_login_config_id,
      secret_ciphertext: input.p_secret_ciphertext,
    };
    body = true;
  }
  if (name === "save_workspace_instagram_grant") {
    assert.equal(req.headers.apikey, "fixture-service");
    assert.equal(input.p_workspace_id, id(5));
    assert.equal(input.p_revision, appRow.revision);
    assert.equal(input.p_accounts[0].id, "299");
    assert.equal(input.p_accounts[0].login_config_id, customerConfig);
    assert.match(input.p_token_ciphertext, /^v1\./);
    freshAccount = {
      id: id(6),
      username: input.p_accounts[0].username,
      instagram_user_id: "299",
      last_verified_at: new Date().toISOString(),
      connection_status: "connected",
      scopes: input.p_scopes,
    };
    body = true;
  }
  if (name === "instagram_worker_is_active") body = workerActive;
  if (name === "enable_instagram_worker") {
    workerActive = workerDestinationEnabled;
    body = workerActive;
  }
  if (name === "instagram_accounts" && firstAccountRead) {
    firstAccountRead = false;
    await initialAccountsGate;
  }
  if (name === "instagram_accounts")
    body = [
      {
        id: id(2),
        username: "conta_fixture_a",
        instagram_user_id: "122",
        connection_status: "connected",
        last_verified_at: accountVerifiedAt,
        account_type: "BUSINESS",
        auth_mode: "instagram_unified_login",
        scopes: ["instagram_basic", "instagram_content_publish"],
      },
      {
        id: id(3),
        username: "conta_fixture_b",
        instagram_user_id: "133",
        connection_status: accountBDisconnected
          ? "revoked"
          : accountBExpired
            ? "expired"
            : "connected",
        last_verified_at: "2026-11-15T00:00:00Z",
        account_type: "BUSINESS",
        auth_mode: "instagram_unified_login",
        scopes: accountBDisconnected ? [] : ["instagram_basic", "instagram_content_publish"],
      },
    ];
  if (multipleAccountsSmoke && name === "instagram_accounts" && Array.isArray(body)) {
    if (failFixtureAccountRead && url.searchParams.get("select")?.includes("connected_at")) {
      failFixtureAccountRead = false;
      return res.writeHead(500).end(JSON.stringify({ message: "Fixture account read unavailable" }));
    }
    body = [...body, {
      ...body[0], id: id(4), username: "conta_fixture_c", instagram_user_id: "144",
    }].slice(0, visibleFixtureAccounts);
  }
  if (name === "instagram_accounts" && url.searchParams.has("id")) {
    body = body.find((row) => row.id === url.searchParams.get("id").replace("eq.", "")) ?? null;
  }
  if (freshWorkspace && name === "instagram_accounts") body = freshAccount ? [freshAccount] : [];
  if (name === "instagram_accounts" && req.method === "HEAD") {
    assert.equal(url.searchParams.get("connection_status"), "eq.connected");
    const count = body.filter((row) => row.connection_status === "connected").length;
    res.setHeader("Content-Range", `*/${count}`);
  }
  if (name === "instagram_tokens") body = null;
  if (name === "disconnect_instagram_account") {
    assert.equal(input.p_account_id, id(3));
    accountBDisconnected = true;
    disconnections++;
    body = { disconnected: true, cancelledPosts: 0, cancelledStories: 0 };
  }
  if (name === "media_assets")
    body = (freshWorkspace ? [] : [2, 3]).flatMap((a) =>
      Array.from({ length: 20 }, (_, i) => ({
        id: id(a * 100 + i),
        original_filename: `conta-${a}-video-${i + 1}.mp4`,
        size_bytes: 1000,
        mime_type: "video/mp4",
        storage_path: "fixture",
        status: "uploaded",
        reel_account_id: id(a),
        import_position: i,
        import_folder: a === 3 && i === 19 ? null : "Teste",
        import_batch_id: a === 3 && i === 19 ? null : id(a * 10),
      })),
    );
  if (name === "media_assets" && req.method === "HEAD") {
    assert.equal(url.searchParams.get("archived_at"), "is.null");
    res.setHeader("Content-Range", `*/${freshWorkspace ? 0 : 40}`);
  }
  if (storyDriveSmoke && name === "instagram_drive_sources") {
    const linked = driveImports.find(({ p_account, p_content }) =>
      url.searchParams.get("account_id") === "eq." + p_account &&
      url.searchParams.get("content_kind") === "eq." + p_content,
    );
    body = linked ? [{ folder_id: linked.p_folder, folder_name: linked.p_name }] : [];
  }
  if (storyDriveSmoke && name === "media_assets" &&
    url.searchParams.get("storage_path") === "like.drive/story/%") {
    const linked = driveImports.find(({ p_account }) =>
      url.searchParams.get("reel_account_id") === "eq." + p_account,
    );
    body = (linked?.p_files ?? []).map((file) => ({ original_filename: file.filename }));
    res.setHeader("Content-Range", body.length ? `0-${body.length - 1}/${body.length}` : "*/0");
  }
  if (storyDriveSmoke && name === "sync_instagram_drive_library_for_content") {
    assert.equal(req.headers.apikey, "fixture-service");
    driveImports.push(input);
    body = input.p_files.length;
  }
  if (storyDeliverySmoke || process.env.MOUSEFY_STORIES_EXISTING === "1") {
    if (name === "instagram_accounts" && url.searchParams.get("select") === "id") body = [{ id: id(2) }];
    if (name === "instagram_drive_sources") body = [{ folder_id: "fixture", library_folder_id:id(855), folder_name: "Stories" }];
    if (name === "instagram_drive_files") body = [{ media_asset_id: id(812) }, { media_asset_id: id(813) }];
    if (name === "media_assets" && url.searchParams.get("select") === "id,original_filename,mime_type,size_bytes")
      body = [
        { id: id(812), original_filename: "story-teste.jpg", mime_type: "image/jpeg", size_bytes: 855 },
        { id: id(813), original_filename: "sem-figurinha.mp4", mime_type: "video/mp4", size_bytes: 855 },
      ];
    if (name === "schedule_drive_story_editor") {
      storyEditorWrites.push(input);
      for (const item of input.p_items.filter(({ assisted }) => assisted)) {
        storyRows.push({
          id: id(850 + storyRows.length),
          workspace_id: input.p_workspace,
          instagram_account_id: input.p_account,
          story_schedule_id: input.p_id,
          filename: "story-teste.jpg",
          scheduled_at: item.scheduled_at,
          state: "pending",
          audience: item.audience,
          stickers: item.stickers,
        });
      }
      body = input.p_items.length;
    }
  }
  if (name === "list_story_programs") body = storyProgram ? [storyProgram] : [];
  if (name === "activate_story_program") {
    storyProgramInput = input;
    storyProgram = {
      id: input.p_id, enabled: true, daily_limit: input.p_times.length,
      story_source: input.p_source, story_link: input.p_link, pending: 3,
      published: 0, confirmed: 0, next_at: "2027-01-05T15:00:00Z",
      failures: [], upcoming: [{ scheduled_at: "2027-01-05T15:00:00Z", filename: "oferta.mp4" }],
    };
    body = 3;
  }
  if (name === "set_story_program_enabled") {
    assert.equal(input.p_id, storyProgram.id);
    storyProgram.enabled = input.p_enabled;
    body = storyProgram.enabled;
  }
  if (name === "instagram_story_reminders") {
    if (req.method === "POST") {
      storyRows.push(...input.map((row) => ({ ...row, state: "pending" })));
      body = input;
    } else {
      body = freshWorkspace ? [] : storyRows;
      const stateFilter = url.searchParams.get("state");
      if (stateFilter === "eq.pending") body = body.filter((row) => row.state === "pending");
      if (stateFilter === "neq.pending") body = body.filter((row) => row.state !== "pending");
      res.setHeader("Content-Range", `*/${body.length}`);
    }
  }
  if (name === "schedule_reviewed_instagram_reels") {
    saved.push(input);
    body = input.p_posts.length;
  }
  if (name === "posts" && url.searchParams.get("select")?.includes("media_assets!")) {
    if (overviewSmoke && !freshWorkspace) {
      const published = url.searchParams.get("status") === "eq.published";
      const story = url.searchParams.get("content_type") === "eq.story";
      body = [{
        id: id(published ? (story ? 710 : 711) : (story ? 712 : 713)),
        scheduled_at: new Date(Date.now() + 86400000).toISOString(),
        published_at: published ? new Date().toISOString() : null,
        meta_media_id: published ? "confirmed-by-meta" : null,
        status: published ? "published" : "scheduled",
        content_type: story ? "story" : "reel",
        instagram_account_id: id(story ? 3 : 2),
        instagram_accounts: { username: story ? "conta_fixture_b" : "conta_fixture_a" },
        media_assets: { original_filename: published ? (story ? "story-publicado.png" : "reel-publicado.mp4") : story ? "story.png" : "reel.mp4" },
      }];
      res.setHeader("Content-Range", "0-0/1");
    } else if (!freshWorkspace && saved.length &&
      url.searchParams.get("content_type") !== "eq.story" &&
      url.searchParams.get("status") !== "eq.published") {
      body = [
        {
          id: id(700),
          instagram_account_id: id(2),
          scheduled_at: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
          status: "scheduled",
          content_type: "reel",
          instagram_accounts: { username: "conta_fixture_a" },
          media_assets: { original_filename: "reel-que-esta-na-fila.mp4" },
        },
      ];
      res.setHeader("Content-Range", "0-0/1");
    } else {
      res.setHeader("Content-Range", "*/0");
    }
  }
  if (name === "posts" && req.method === "HEAD") {
    const count = freshWorkspace
      ? 0
      : url.searchParams.get("status") === "eq.published"
        ? url.searchParams.has("content_type")
          ? 2
          : 3
        : 1;
    res.setHeader("Content-Range", `*/${count}`);
  }
  if (name === "get_instagram_analytics" || name === "get_instagram_top_posts") {
    const accounts = (freshWorkspace ? [] : [2, ...(accountBDisconnected ? [] : [3])]).map(
      (key) => ({
        id: id(key),
        username: key === 2 ? "conta_fixture_a" : "conta_fixture_b",
        auth_mode: "instagram_unified_login",
        connection_status: "connected",
        followers: key === 2 ? 120 : 80,
        following: 12,
        reel_views: key === 2 ? 800 : null,
        reels: 1,
        measured: key === 2 ? 1 : 0,
        issue: null,
        last_catalog_at: "2026-11-19T00:00:00Z",
        last_measured_at: key === 2 ? "2026-11-19T00:00:00Z" : null,
      }),
    );
    const profiles = accounts.filter(
      (profile) => !input.p_account || profile.id === input.p_account,
    );
    const totals = profiles.map((profile) => ({
      position: 1,
      username: profile.username,
      account_id: profile.id,
      media_id: "media-" + profile.id,
      published_at: "2026-11-18T00:00:00Z",
      permalink: null,
      views: profile.reel_views,
      likes: profile.followers,
      comments: 4,
      interactions: profile.followers + 4,
    }));
    const measured = profiles.filter((profile) => profile.reel_views != null).length;
    if (name === "get_instagram_analytics") {
      body = {
        accounts,
        profiles,
        reels: totals,
        statuses: [],
        totals: profiles.length
          ? [
              {
                kind: "reel",
                publications: profiles.length,
                measured,
                views: measured ? 800 : null,
              },
            ]
          : [],
      };
    } else {
      body = {
        accounts,
        ranking_basis: "engagement",
        ranking: totals,
        leader: null,
        totals: {
          reels: profiles.length,
          measured,
          views: measured ? 800 : null,
          likes: profiles.reduce((sum, profile) => sum + profile.followers, 0),
          comments: profiles.length * 4,
          likes_measured: profiles.length,
          comments_measured: profiles.length,
        },
      };
    }
  }
  if (process.env.MOUSEFY_TUTORIALS && name === "scalehot_meta_event_quality") body = {pixels:[],events:[],sample:0,coverage:{}};
  if (process.env.MOUSEFY_TUTORIALS && name === "scalehot_operation_report") body = {products:[],campaigns:[],series:[],approved:0,gross_cents:0};
  if (process.env.MOUSEFY_TUTORIALS && name === "sales_tracking_report") body = {series:[],campaigns:[],sources:[],approved:0,attributed:0,unattributed:0,gross_cents:0,gross_attributed_cents:0,reversed_attributed_cents:0};
  if (process.env.MOUSEFY_TUTORIALS && name === "mousefy_manage_telegram_license") body = {issued:false,accounts:[],limit:1};
  if (simulateIncompleteReport && ["scalehot_operation_report","sales_tracking_report","mousefy_manage_telegram_license"].includes(name)) body=[];
  if (name === "get_instagram_dashboard") body = {};
  res.end(JSON.stringify(body));
});
await new Promise((r) => api.listen(4385, "127.0.0.1", r));
const env = {
  ...process.env,
  VITE_SUPABASE_URL: apiUrl,
  VITE_SUPABASE_PUBLISHABLE_KEY: "fixture-anon",
  SUPABASE_URL: apiUrl,
  SUPABASE_PUBLISHABLE_KEY: "fixture-anon",
  SUPABASE_SERVICE_ROLE_KEY: "fixture-service",
  GOOGLE_DRIVE_SERVICE_ACCOUNT_EMAIL: storyDriveSmoke ? "reader@example.test" : "",
  GOOGLE_DRIVE_SERVICE_ACCOUNT_PRIVATE_KEY: storyDriveSmoke ? "fixture" : "",
  APP_BASE_URL: web,
  META_APP_ID: "fixture-id",
  META_APP_SECRET: "fixture-secret",
  META_GRAPH_API_VERSION: "v24.0",
  META_INSTAGRAM_LOGIN_CONFIG_ID: "123456",
  INSTAGRAM_OAUTH_STATE_SECRET: "fixture-only-state-secret-at-least-32-characters",
  INSTAGRAM_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
};
const metaFixture = `
  if (${storyDriveSmoke}) {
    const { pathToFileURL } = await import("node:url");
    const { resolve } = await import("node:path");
    const auth = await import(pathToFileURL(resolve(".output/server/_libs/google-auth-library.mjs")));
    auth.s.JWT.prototype.getAccessToken = async () => ({ token: "drive-fixture" });
  }
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (target, init) => {
    const url = new URL(target instanceof Request ? target.url : target);
    if (${storyDriveSmoke} && url.hostname === "www.googleapis.com") {
      const folder = "${storyFolderId}";
      const folderMime = "application/vnd.google-apps.folder";
      if (url.pathname.endsWith("/" + folder))
        return Promise.resolve(Response.json({ id: folder, name: "Stories da conta B", mimeType: folderMime }));
      const query = url.searchParams.get("q") || "";
      const marker = /MOUSEHOT-[a-f0-9]{32}/.exec(query)?.[0];
      if (marker) return Promise.resolve(Response.json({ files: [{ name: marker }] }));
      return Promise.resolve(Response.json({ files: [{
        id: "FixtureStoryVideo", name: "story-teste.mp4", mimeType: "video/mp4",
        parents: [folder], size: "100", headRevisionId: "fixture-1",
        md5Checksum: "a".repeat(32), capabilities: { canDownload: true },
      }] }));
    }
    if (url.hostname !== "graph.facebook.com") return originalFetch(target, init);
    const auth = new Headers(init?.headers).get("Authorization");
    if (url.pathname.endsWith("/${customerApp}"))
      return Promise.resolve(auth === "Bearer ${customerApp}|${customerSecret}" ?
        Response.json({ id: "${customerApp}" }) : Response.json({}, { status: 401 }));
    if (url.pathname.endsWith("/oauth/access_token") &&
      url.searchParams.get("client_id") === "${customerApp}" &&
      url.searchParams.get("client_secret") === "${customerSecret}" &&
      url.searchParams.get("code") === "authorized-fixture")
      return Promise.resolve(Response.json({ access_token: "${customerToken}" }));
    if (url.pathname.endsWith("/debug_token") &&
      auth === "Bearer ${customerApp}|${customerSecret}" &&
      url.searchParams.get("input_token") === "${customerToken}")
      return Promise.resolve(Response.json({ data: { app_id: "${customerApp}", is_valid: true, expires_at: 0, scopes: ["instagram_basic", "instagram_content_publish"] } }));
    if (url.pathname.endsWith("/me") && auth === "Bearer ${customerToken}")
      return Promise.resolve(Response.json({ client_business_id: "101" }));
    if (url.pathname.endsWith("/me/assigned_instagram_accounts") && auth === "Bearer ${customerToken}")
      return Promise.resolve(Response.json({ data: [{ id: "299", username: "cliente_fixture" }] }));
    return Promise.resolve(Response.json({}, { status: 403 }));
  };
`;
const monthlyTrialSmoke = process.env.MOUSEFY_MONTH_TRIAL_SMOKE === "1";
const storyBatchSmoke = process.env.MOUSEFY_STORY_BATCH_SMOKE === "1";
const storyProgramSmoke = process.env.MOUSEFY_STORY_PROGRAM_SMOKE === "1";
const resultsSmoke = process.env.MOUSEFY_INSTAGRAM_RESULTS_SMOKE === "1";
const loginHandoffSmoke = process.env.MOUSEFY_INSTAGRAM_LOGIN_HANDOFF_SMOKE === "1";
const navSmoke = process.env.MOUSEFY_NAV_SMOKE === "1";
const shellSmoke = process.env.MOUSEFY_SHELL_BROWSER;
const builtServer =
  cardsSmoke || multipleAccountsSmoke || shellSmoke ||
  process.env.MOUSEFY_ICON_SMOKE === "1" ||
  navSmoke ||
  process.env.MOUSEFY_TUTORIALS === "1" ||
  process.env.MOUSEFY_STORIES_EXISTING === "1" ||
  process.env.MOUSEFY_VISITOR_SMOKE === "1" ||
  storyDeliverySmoke ||
  storyBatchSmoke ||
  monthlyTrialSmoke ||
  storyProgramSmoke ||
  storyDriveSmoke ||
  oauthTabSmoke ||
  resultsSmoke ||
  loginHandoffSmoke;
const vite = spawn(
  process.execPath,
  [
    "--import=data:text/javascript;base64," + Buffer.from(metaFixture).toString("base64"),
    ...(builtServer
      ? [".output/server/index.mjs"]
      : ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", "4384", "--strictPort"]),
  ],
  {
    env: builtServer
      ? {
          ...env,
          NITRO_PORT: "4384",
          NITRO_HOST: "127.0.0.1",
          ...(oauthTlsDir
            ? {
                APP_BASE_URL: web,
                NITRO_SSL_CERT: oauthTlsCert,
                NITRO_SSL_KEY: readFileSync(resolve(oauthTlsDir, "key.pem"), "utf8"),
              }
            : { APP_BASE_URL: "https://mousefy.example.test" }),
        }
      : env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  },
);
let output = "";
vite.stdout.on("data", (x) => (output += x));
vite.stderr.on("data", (x) => (output += x));
let browser;
try {
  for (let i = 0; i < 120; i++) {
    try {
      const ready = oauthTlsDir
        ? await new Promise((resolve, reject) => {
            https.get(web, { ca: oauthTlsCert, signal: AbortSignal.timeout(3000) }, (response) => {
              response.resume();
              resolve(response.statusCode === 200);
            }).once("error", reject);
          })
        : (await fetch(web, { signal: AbortSignal.timeout(3000) })).ok;
      if (ready) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  const engine = shellSmoke === "firefox" ? firefox : shellSmoke === "webkit" ? webkit : chromium;
  browser = await engine.launch({
    ...(engine === chromium ? {channel: shellSmoke === "edge" ? "msedge" : "chrome"} : {}),
    headless: true,
  });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    ignoreHTTPSErrors: Boolean(oauthTlsDir),
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(
    ({ token, user, now }) =>
      localStorage.setItem(
        "sb-127-auth-token",
        JSON.stringify({
          access_token: token,
          refresh_token: "fixture",
          token_type: "bearer",
          expires_at: now + 3600,
          user,
        }),
      ),
    { token, user, now },
  );

  await page.context().route("https://business.facebook.com/**", (route) => route.fulfill({ body: "Meta de teste" }));
  await page.addInitScript(() => {
    window.__storyMetaAccount = "conta_fixture_a";
    const browser = window.chrome ??= {};
    Object.defineProperty(browser, "runtime", { configurable: true, value: {
      sendMessage(_extension, request, reply) {
        const username = window.__storyMetaAccount;
        const value = request.kind === "meta-story-login-status"
          ? request.usernames.includes(username) ? { username } : { unlinkedUsername: username }
          : request.kind === "meta-story-account" ? { username } : [];
        reply({ ok: true, value });
      },
    }});
  });
  async function connectStoryAccount(username = "conta_fixture_a") {
    await page.evaluate((profile) => { window.__storyMetaAccount = profile; }, username);
    const selector = page.getByRole("combobox", { name: "Instagram para Stories" });
    await selector.selectOption({ label: "@" + username });
    await page.getByText("Conectado como @" + username, { exact: true }).waitFor();
  }

  if (multipleAccountsSmoke) {
    releaseInitialAccounts();
    await page.addInitScript((workspace) => {
      localStorage.setItem("mousefy:instagram-connect-step:v2:" + workspace, "authorize");
    }, id(1));
    await page.context().route("https://www.facebook.com/**", (route) =>
      route.fulfill({ body: "<title>Meta fixture</title>" }),
    );
    for (const [index, width] of [[2, 1366], [3, 390]]) {
      await page.setViewportSize({ width, height: 950 });
      await page.goto(web + "/automacao-instagram?tab=nova-conta");
      const connect = page.getByRole("button", { name: "Conectar Instagram", exact: true });
      await connect.waitFor();
      const [popup] = await Promise.all([page.waitForEvent("popup"), connect.click()]);
      await popup.waitForURL("https://www.facebook.com/**");
      const attemptId = await fixtureAttemptId(popup);
      const confirmedIds = ["122", "133", "144"].slice(0, index);
      const callback = web + "/api/instagram/oauth/callback?fixture=multiple-" + index;
      await page.context().route(callback, async (route) => {
        const result = instagramOAuthResult("connected", undefined, {
          workspaceId: id(1), instagramAccountIds: confirmedIds,
        }, attemptId);
        await route.fulfill({ status: result.status, headers: Object.fromEntries(result.headers), body: await result.text() });
      });
      accountVerifiedAt = "2026-11-" + (15 + index) + "T00:00:00Z";
      await popup.goto(callback).catch((error) => {
        if (!/closed|aborted/i.test(error.message)) throw error;
      });
      await page.getByRole("heading", { name: "Verificando a conexão", exact: true }).waitFor();
      const success = page.getByRole("heading", { name: "Instagram conectado", exact: true });
      assert.equal(await success.count(), 0);
      visibleFixtureAccounts = index;
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await success.waitFor();
      const username = index === 2 ? "conta_fixture_b" : "conta_fixture_c";
      await page.getByRole("status").filter({ hasText: "@" + username + " conectada" }).waitFor();
      await page.goto(web + "/automacao-instagram?tab=contas");
      for (const letter of ["a", "b", "c"].slice(0, index))
        await page.getByRole("button", { name: "Abrir conta @conta_fixture_" + letter }).waitFor();
      await page.getByRole("button", { name: "Abrir conta @" + username }).press("Enter");
      await page.getByRole("region", { name: "Opções de @" + username }).waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    }
    failFixtureAccountRead = true;
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    const retry = page.getByRole("alert").getByRole("button", { name: "Tentar novamente" });
    await retry.waitFor();
    for (const letter of ["a", "b", "c"])
      assert.ok(await page.getByRole("button", { name: "Abrir conta @conta_fixture_" + letter }).isVisible());
    await retry.press("Enter");
    await retry.waitFor({ state: "hidden" });
    assert.deepEqual(errors, []);
    console.log("PASS: segunda e terceira contas, teclado, desktop, celular e recuperação da lista após erro");
  } else if (cardsSmoke) {
    releaseInitialAccounts();
    page.setDefaultTimeout(10000);
    await page.goto(web + "/automacao-instagram?tab=contas");
    await page.getByText(/conta_fixture_b/).first().waitFor({state:"attached"});
    accountBDisconnected = true;
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.getByText(/conta_fixture_b/).first().waitFor({state:"detached"});
    console.log("PASS disconnected on focus");
    for (const tab of ["dashboard","analytics","top-posts","contas","biblioteca","publicacoes","historico","alertas"]) {
      await page.goto(web + "/automacao-instagram?tab=" + tab);
      await page.getByRole("navigation",{ name:"Atalhos do Automatic Post" }).waitFor();
      await page.waitForLoadState("networkidle");
      for (const width of [1366,375]) {
        await page.setViewportSize({width,height:850});
        await page.evaluate(() => document.fonts.ready);
        const info = await page.evaluate(() => ({
          text: document.body.innerText,
          overflow: document.documentElement.scrollWidth - innerWidth,
          selectors: [...document.querySelectorAll("option")].map(o=>o.textContent).join(" "),
        }));
        assert.doesNotMatch(info.text + info.selectors, /conta_fixture_b/,tab);
        assert.ok(info.overflow<=1,tab+" overflow "+info.overflow);
        if (["analytics","top-posts","contas"].includes(tab)) assert.match(info.text + info.selectors,/conta_fixture_a/,tab+" "+info.text.slice(-250));
        if (process.env.MOUSEFY_CARDS_CAPTURE) await page.screenshot({path:resolve(process.env.MOUSEFY_CARDS_CAPTURE,tab+"-"+width+".png")});
      }
      console.log("PASS",tab);
    }
    assert.deepEqual(errors, []);
  } else if (shellSmoke) {
    releaseInitialAccounts();
    page.setDefaultTimeout(6000);
    await page.context().route("**/*", route =>
      new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
    const side = page.locator("aside.workspace-sidebar");
    const drawer = page.locator(".mobile-sidebar");
    const menu = page.getByRole("button",{name:"Abrir menu de ferramentas",exact:true});
    const capture = process.env.MOUSEFY_NAV_CAPTURE;
    for (const route of ["automacao-instagram","ferramentas","vendas/meta","painel"]) {
      await page.goto(web+"/"+route,{waitUntil:"domcontentloaded"});
      await side.locator('a[href="/automacao-instagram"]').first().waitFor({state:"attached", timeout:16000});
      if (route === "automacao-instagram")
        await page.getByRole("navigation",{name:"Atalhos do Automatic Post"}).waitFor({timeout:16000});
      await page.evaluate(()=>document.fonts.ready);
      for (const width of [1366,1024,1023,960,900,899,820,768,640,390,320]) {
        await page.setViewportSize({width,height:768});
        await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
        const label = shellSmoke+" "+route+" "+width;
        if(capture && route==="automacao-instagram" && [1366,960,390].includes(width))
          await page.screenshot({path:capture+shellSmoke+width+".png"});
        assert.equal(await side.isVisible(),width>=900,label+" sidebar");
        assert.equal(await menu.isVisible(),width<900,label+" trigger");
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),label+" overflow");
        if(width>=900){
          const rect=await side.evaluate(el=>el.getBoundingClientRect().toJSON());
          assert.ok(rect.x===0 && rect.width>=200 && rect.height>=760,label+" bounds");
          const left = await page.locator(".workspace-topbar").evaluate(el=>el.getBoundingClientRect().left);
          assert.ok(left >= rect.width - 1, label+" overlap "+left+"/"+rect.width);
        }
        if (width===820 || width===390) {
          await menu.click();
          await drawer.getByRole("navigation",{name:"Navegação principal"}).waitFor();
          if(width===820) await page.setViewportSize({width:1152,height:768});
          else await page.keyboard.press("Escape");
          await drawer.waitFor({state:"hidden"});
          await page.waitForFunction(()=>getComputedStyle(document.body).pointerEvents !== "none");
        }
      }
      await page.setViewportSize({width:1366,height:768});
      console.log("PASS",shellSmoke,browser.version(),route);
    }
    assert.deepEqual(errors,[]);
  } else if (process.env.MOUSEFY_ICON_SMOKE === "1") {
    releaseInitialAccounts();
    page.setDefaultTimeout(8000);
    await page.context().route("**/*", route =>
      new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
    const problems = [];
    for (const width of [1366,360]) {
      await page.setViewportSize({width, height:850});
      for (const path of ["/ferramentas","/vendas","/vendas/meta","/vendas/pixels","/vendas/eventos",
        "/vendas/produtos","/vendas/taxas","/vendas/despesas","/vendas/rastreamento",
        "/vendas/conexoes","/vendas/integracoes","/vendas/notificacoes"]) {
        const tools = path === "/ferramentas";
        await page.goto(web + path, {waitUntil:"domcontentloaded"});
        const wrappers = page.locator(tools ? ".workspace-feature-brand" : "main h1");
        try {
          await wrappers.first().waitFor();
          await page.waitForTimeout(350);
          const count = await wrappers.count();
          if (process.env.MOUSEFY_NAV_CAPTURE && ["/ferramentas","/vendas","/vendas/meta"].includes(path))
            await page.screenshot({path:process.env.MOUSEFY_NAV_CAPTURE+width+path.replaceAll("/","-")+".png"});
          if (tools) assert.ok(count > 5);
          const invalid = await wrappers.evaluateAll(nodes => nodes.filter(node => {
            const icon = node.querySelector(".mousefy-nav-icon");
            if (!icon || !icon.querySelector("svg")) return true;
            const rect = icon.getBoundingClientRect();
            return rect.width < 20 || rect.height < 20 || rect.right > innerWidth ||
              getComputedStyle(icon).backgroundImage === "none";
          }).map(node=>node.textContent.trim().slice(0,42)));
          assert.deepEqual(invalid,[]);
          assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"horizontal overflow");
          console.log("PASS",width,path,count);
        } catch (e) {
          problems.push([width,path,e.message.slice(0,120)]);
          console.log("FAIL",width,path,e.message.slice(0,120));
        }
      }
    }
    assert.deepEqual(problems,[]);
    assert.deepEqual(errors,[]);
  } else if (process.env.MOUSEFY_TUTORIALS === "1") {
    const { guides } = await import("../src/lib/tutorials.ts");
    releaseInitialAccounts();
    page.setDefaultTimeout(6500);
    const failures = [];
    await page.context().route("**/*", route => {
      const url = new URL(route.request().url());
      return url.hostname === "127.0.0.1" ? route.continue() : route.abort();
    });
    for (const width of [390, 1440]) {
      await page.setViewportSize({width,height:900});
      await page.goto(web + "/tutoriais");
      const search=page.getByRole("searchbox", {name:"Buscar tutorial"});
      await search.fill("Stories");
      await page.locator("main").getByText("Prepare e agende Stories",{exact:true}).click();
      await page.locator("main h1").getByText("Prepare e agende Stories").waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
      await page.goto(web+"/automacao-instagram?tab=stories");
      const trigger=page.locator('a[target="_blank"][href^="/tutoriais?guia="]');
      await page.getByRole("combobox",{name:"Instagram para Stories"}).waitFor();
      const [other]=await Promise.all([page.waitForEvent("popup"),trigger.click()]);
      await other.getByRole("heading",{name:"Prepare e agende Stories"}).waitFor();
      assert.equal(await other.evaluate(()=>!!window.opener),false);
      await other.close();
      console.log("PASS tutorial popup",width);
    }
    await page.setViewportSize({width:390,height:844});
    for(const key of Object.keys(guides)){
      if(["/aprovacoes","/automacao-instagram?tab=setup","/automacao-instagram?tab=dashboard","/traqueamento-avancado"].includes(key))continue;
      try{
        await page.goto(web+(key==="/hot-profiles"?key+"?mode=local":key),{waitUntil:"domcontentloaded"});
        const expected="/tutoriais?guia="+encodeURIComponent(key);
        const button=page.locator('a[target="_blank"][href="'+expected+'"]');
        await button.waitFor({timeout:4500});
        if(key==="/telegram-sync") await page.getByRole("button",{name:"Gerar código da licença"}).waitFor();
        if(key==="/vendas/rastreamento") await page.getByRole("heading",{name:"Evolução da receita"}).waitFor();
        if(key==="/automacao-instagram") await page.getByRole("button",{name:"Ver fila de Stories"}).waitFor();
        await button.click({trial:true});
        const box=await button.boundingBox();
        assert.ok(box && box.x>=0 && box.x+box.width<=391, JSON.stringify(box));
        await page.goto(web+expected,{waitUntil:"domcontentloaded"});
        await page.getByRole("heading",{name:guides[key].title,exact:true,level:1}).waitFor();
        assert.equal(await page.locator("main article ol li").count(),guides[key].steps.length);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        console.log("PASS",key);
      }catch(e){failures.push(key);console.log("FAIL",key,e.message.slice(0,160),(await page.locator("body").innerText()).slice(-130));}
    }
    for (const [route,retry,success] of [
      ["/telegram-sync","Tentar consultar a licença novamente","Gerar código da licença"],
      ["/vendas/rastreamento","Tentar novamente","Evolução da receita"],
    ]) {
      simulateIncompleteReport=true;
      await page.goto(web+route);
      const recover=page.getByRole("button",{name:retry,exact:true});
      await recover.waitFor({timeout:25000});
      simulateIncompleteReport=false;
      await recover.click();
      await page.getByText(success,{exact:true}).first().waitFor();
      console.log("PASS recuperação",route);
    }
    console.log("Page errors", [...new Set(errors)].slice(0,6));
    assert.deepEqual(failures,[]);
    assert.deepEqual(errors,[]);
  } else if (process.env.MOUSEFY_REELS_TRIAL_SMOKE === "1") {
    releaseInitialAccounts();
    page.setDefaultTimeout(12000);
    await page.goto(web + "/automacao-instagram?tab=fila");
    const trial = page.getByRole("checkbox", {name:/Publicar .* de teste/});
    try {
      await trial.waitFor();
      assert.equal(await trial.isChecked(),false);
      await trial.check();
      await page.getByRole("button", {name:/Um Reel Escolha/}).click();
      assert.equal(await trial.isChecked(),true);
      await page.setViewportSize({width:375,height:810});
      await trial.uncheck();
      assert.equal(await trial.isChecked(),false);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      console.log("PASS modos Reel e lote, desktop e mobile");
    } catch (e) {
      console.log((await page.locator("body").innerText()).slice(-950));
      throw e;
    }
  } else if (navSmoke) {
    releaseInitialAccounts();
    page.setDefaultTimeout(8000);
    await page.goto(web + "/automacao-instagram");
    const top = page.getByRole("navigation", {name:"Atalhos do Automatic Post"});
    await top.waitFor({timeout:20000});
    async function checkNavIcons(nav, count, checkText) {
      const buttons = nav.getByRole("button");
      assert.equal(await buttons.count(), count);
      const problems = await buttons.evaluateAll((items, checkText) => {
        const overflow = [];
        for (const button of items) {
          const label = button.getAttribute("aria-label") || button.textContent.trim();
          const bounds = button.getBoundingClientRect();
          const icons = button.querySelectorAll(".mousefy-nav-icon");
          if (icons.length !== 1) {
            overflow.push(`${label}: esperado um ícone, encontrados ${icons.length}`);
            continue;
          }
          const icon = icons[0].getBoundingClientRect();
          const contains = (rect) => rect.left >= bounds.left - 1 &&
            rect.right <= bounds.right + 1 && rect.top >= bounds.top - 1 &&
            rect.bottom <= bounds.bottom + 1;
          if (!icon.width || !icon.height || !contains(icon)) {
            overflow.push(`${label}: ícone cortado ou invisível`);
          }
          if (!checkText) continue;
          if (button.scrollWidth > button.clientWidth + 1 ||
              button.scrollHeight > button.clientHeight + 1) {
            overflow.push(`${label}: conteúdo excede o botão`);
          }
          const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
          while (walker.nextNode()) {
            const node = walker.currentNode;
            if (!node.textContent.trim()) continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            for (const rect of range.getClientRects()) {
              if (rect.width && rect.height && !contains(rect)) {
                overflow.push(`${label}: texto cortado (${node.textContent.trim()})`);
              }
            }
          }
        }
        return overflow;
      }, checkText);
      assert.deepEqual(problems, []);
    }
    for (const [width, height] of [[1440, 900], [1366, 768], [360, 900]]) {
      await page.setViewportSize({width, height});
      await page.reload();
      await top.waitFor({timeout:20000});
      await page.waitForTimeout(400);
      if (width >= 1024) {
        const primary = page.locator(".workspace-sidebar-primary");
        const side = primary.getByRole("navigation", {name:"Seções da automação Instagram"});
        await side.waitFor();
        await checkNavIcons(side, 15, true);
        assert.ok(await side.evaluate(nav => {
          const link = nav.previousElementSibling;
          return link?.matches('a[href="/automacao-instagram"]') &&
            link.textContent.trim() === "Automatic Post" &&
            nav.parentElement === link.parentElement;
        }), "O submenu deve vir imediatamente após o link Automatic Post no mesmo elemento pai");
        const geometry = await side.evaluate(nav => ({
          bottom: nav.lastElementChild.lastElementChild.getBoundingClientRect().bottom,
          viewport: nav.closest(".workspace-sidebar-scroll").getBoundingClientRect().bottom,
          overflow: nav.scrollWidth-nav.clientWidth,
        }));
        assert.ok(geometry.bottom <= geometry.viewport && geometry.overflow <= 1, "Todas as opções devem caber sem rolar");
        const firstOption = side.getByRole("button").first();
        assert.equal(await firstOption.innerText(), "Visão geral");
        assert.ok(await firstOption.evaluate(button => {
          const scroll = button.closest(".workspace-sidebar-scroll");
          const rect = button.getBoundingClientRect();
          const bounds = scroll.getBoundingClientRect();
          return scroll.scrollTop === 0 && rect.width > 0 && rect.height > 0 &&
            rect.top >= Math.max(bounds.top, 0) &&
            rect.bottom <= Math.min(bounds.bottom, innerHeight);
        }), "A primeira opção deve estar totalmente visível sem rolar a barra lateral");
      }
      if (process.env.MOUSEFY_NAV_CAPTURE)
        await page.screenshot({path: process.env.MOUSEFY_NAV_CAPTURE + width + ".png"});
      await checkNavIcons(top, 3, width >= 1024);
      assert.ok(await top.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      if (width === 1440) {
        const themeControl = page.getByRole("button", {name: "Tema claro", exact: true});
        const workspace = page.locator(".app-workspace");
        if (await workspace.getAttribute("data-workspace-theme") !== "light") await themeControl.click();
        await page.waitForFunction(() =>
          document.querySelector(".app-workspace")?.getAttribute("data-workspace-theme") === "light");
        await checkNavIcons(page.locator(".workspace-sidebar-primary").getByRole("navigation", {
          name: "Seções da automação Instagram",
        }), 15, true);
        await checkNavIcons(top, 3, true);
        if (process.env.MOUSEFY_NAV_CAPTURE)
          await page.screenshot({path: process.env.MOUSEFY_NAV_CAPTURE + width + "-light.png"});
        await themeControl.click();
        await page.waitForFunction(() =>
          document.querySelector(".app-workspace")?.getAttribute("data-workspace-theme") === "dark");
      }
      for (const [name, tab] of [["Agendar Reels","fila"],["Conectar nova conta","nova-conta"],["Stories","stories"]]) {
        const action = top.getByRole("button",{name,exact:true});
        await action.click();
        await page.waitForURL(url => url.searchParams.get("tab") === tab);
        assert.equal(await action.getAttribute("aria-current"),"page");
        await page.getByRole("button",{name:"Voltar à visão geral do Automatic Post"}).click();
        await page.waitForURL(url => url.searchParams.get("tab") === "dashboard");
      }
      await page.getByRole("button",{name:"Mais funções",exact:true}).click();
      const more = page.getByRole("navigation",{name:"Mais funções do Automatic Post"});
      await more.getByRole("button",{name:"Contas conectadas",exact:true}).click();
      await page.waitForURL(url => url.searchParams.get("tab") === "contas");
      assert.equal(await more.isVisible(),false);
      if (width < 900) await page.getByRole("button",{name:"Abrir menu de ferramentas"}).click();
      const side = page.getByRole("navigation", {name:"Seções da automação Instagram"});
      await side.getByRole("button",{name:"Conectar nova conta",exact:true}).click();
      await page.waitForURL(url => url.searchParams.get("tab") === "nova-conta");
      await page.getByRole("button",{name:"Voltar à visão geral do Automatic Post"}).click();
      await page.waitForURL(url => url.searchParams.get("tab") === "dashboard");
      assert.equal(await page.getByRole("link",{name:"Voltar para Ferramentas",exact:true}).first().getAttribute("href"),"/ferramentas");
      console.log("PASS navigation",width);
    }
    assert.deepEqual(errors,[]);
  } else if (process.env.MOUSEFY_STORIES_EXISTING === "1") {
    releaseInitialAccounts();
    await page.addInitScript(() => {
      window.__storyCalls = [];
      Object.defineProperty(window.chrome, "runtime", { configurable: true, value: {
        sendMessage(_id, request, reply) {
          window.__storyCalls.push(request.kind);
          reply({ok:false, error:"Extensão ausente"});
        }
      }});
    });
    await page.goto(web + "/automacao-instagram?tab=stories");
    const selector = page.getByRole("combobox", { name: "Instagram para Stories" });
    await selector.waitFor({timeout: 15000});
    assert.equal(await selector.inputValue(), "");
    await connectStoryAccount("conta_fixture_b");
    await page.getByRole("heading", {name:"Biblioteca do Google Drive",exact:true}).waitFor();
    assert.equal(await selector.inputValue(), id(3));
    await connectStoryAccount();
    assert.equal(await selector.inputValue(), id(2));
    await page.getByRole("button", {name:"Ver tutorial",exact:true}).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("radio",{name:/Microsoft Edge/}).check();
    assert.equal(await dialog.locator('img[src*="edge-"]').count(),2);
    await page.keyboard.press("Escape");
    await page.getByRole("button", {name:"Editar Stories",exact:true}).click({timeout:12000});
    await page.getByRole("button", {name:"Revisar horários",exact:true}).click();
    await page.getByRole("button", {name:"Agendar 2 Stories",exact:true}).click();
    await page.getByText(/Publicação automática agendada/).first().waitFor({timeout:10000});
    assert.equal(storyEditorWrites.length,1);
    assert.equal(storyEditorWrites[0].p_account,id(2));
    assert.ok(storyEditorWrites[0].p_items.every(item => !item.assisted));
    assert.deepEqual(await page.evaluate(() => window.__storyCalls.filter(k => k !== "meta-pilot-scheduled" && k !== "receipts")), []);
    accountBExpired = true;
    await page.reload();
    await page.getByText("Conectado como @conta_fixture_a", {exact:true}).waitFor();
    assert.equal(await selector.inputValue(), id(2));
    assert.equal(await selector.locator("option").count(), 1);
    freshWorkspace = true;
    await page.reload();
    await page.getByRole("button", {name:"Vincular Instagram à Mousefy"}).waitFor();
    assert.equal(await selector.count(),0);
    assert.deepEqual(errors, []);
    assert.equal(storyEditorWrites.length, 1);
    console.log("PASS existing accounts, switch, auto-select, expiry, empty workspace without extension");
  } else if (process.env.MOUSEFY_VISITOR_SMOKE === "1") {
    platformStatus = "free";
    releaseInitialAccounts();
    page.setDefaultTimeout(12000);
    await page.goto(web + "/painel");
    await page.getByRole("heading", { name: "Indicadores da operação" }).waitFor({timeout:45000});
    assert.equal(await page.getByText("Explore a Mousefy").count(), 0);
    await page.getByRole("button", { name: "Ontem", exact: true }).click();
    assert.equal(new URL(page.url()).pathname, "/painel");
    await page.goto(web + "/automacao-instagram");
    await page.getByText("Nenhum Reel na fila.", { exact: true }).waitFor();
    assert.equal(await page.getByText(/Carregando (métricas|a programação|publicações)…/).count(), 0);
    await page.getByRole("button", { name: "Ver guia", exact: true }).click();
    await page.getByRole("region", { name: "Passo a passo por conta" }).waitFor();
    for (const [path, label] of [
      ["/automacao-instagram?tab=stories", "Conectar para postar Stories"],
      ["/automacao-instagram?tab=stories", "Baixar extensão (.zip)"],
      ["/automacao-instagram?tab=fila", "Conectar minha primeira conta"],
      ["/automacao-instagram?tab=contas", "Adicionar conta"],
      ["/automacao-instagram?tab=biblioteca", "Conectar conta do Instagram"],
      ["/automacao-instagram?tab=nova-conta", "Conectar Instagram"],
      ["/mouse-hot-downloader", "Baixar extensão (.zip)"],
    ]) {
      await page.goto(web + path);
      if (path.endsWith("tab=stories") && label.startsWith("Baixar")) {
        await page.getByText(/Mousefy Connect · extensão para recursos adicionais/).click();
      }
      const action = page.getByText(label, { exact: true }).filter({visible:true}).last();
      await action.waitFor();
      assert.equal(new URL(page.url()).pathname, path.split("?")[0]);
      await action.click();
      await page.waitForURL(web + "/assinatura");
      console.log("PASS", path, label);
    }
    assert.deepEqual(errors, []);
  } else if (overviewSmoke) {
    releaseInitialAccounts();
    await page.goto(web + "/automacao-instagram");
    const reel = page.getByRole("region", { name: "Reels", exact: true });
    const story = page.getByRole("region", { name: "Stories", exact: true });
    const accounts = page.getByRole("region", { name: "Contas conectadas", exact: true });
    const ranking = page.getByRole("region", { name: "Contas com mais visualizações", exact: true });
    await reel.getByText("reel.mp4", { exact: true }).waitFor();
    await story.getByText("story.png", { exact: true }).waitFor();
    assert.equal(await reel.getByText("story.png").count(), 0);
    assert.equal(await story.getByText("reel.mp4").count(), 0);
    for (const [card, publishedFile, otherPublishedFile] of [
      [reel, "reel-publicado.mp4", "story-publicado.png"],
      [story, "story-publicado.png", "reel-publicado.mp4"],
    ]) {
      await card.getByRole("heading", { name: "Próxima publicação", exact: true }).waitFor();
      await card.getByRole("heading", { name: "Publicado no Instagram", exact: true }).waitFor();
      await card.getByText(publishedFile, { exact: true }).waitFor();
      assert.equal(await card.getByText(otherPublishedFile, { exact: true }).count(), 0);
      assert.equal(await card.getByText("Publicado", { exact: true }).count(), 1);
    }
    assert.equal(await page.getByRole("region", { name: "Publicado no Instagram", exact: true }).count(), 0);
    await reel.getByRole("button", { name: "Ver fila de Reels", exact: true }).waitFor();
    assert.equal(await story.getByText("Agendado", { exact: true }).count(), 1);
    await ranking.waitFor();
    const firstAccount = accounts.getByRole("button", { name: "Abrir conta @conta_fixture_a" });
    const secondAccount = accounts.getByRole("button", { name: "Abrir conta @conta_fixture_b" });
    await firstAccount.getByText("Conectada", { exact: true }).waitFor();
    await firstAccount.getByText(/vídeos? na biblioteca/).waitFor();
    await firstAccount.getByText("800 visualizações", { exact: true }).waitFor();
    await firstAccount.getByText("1 Reel publicado", { exact: true }).waitFor();
    await secondAccount.getByText("— visualizações", { exact: true }).waitFor();
    const [reelBox, storyBox, accountsBox, rankingBox, firstBox, secondBox] =
      await Promise.all([reel, story, accounts, ranking, firstAccount, secondAccount]
        .map((element) => element.boundingBox()));
    assert.equal(reelBox.y, storyBox.y);
    assert.ok(reelBox.x < storyBox.x && reelBox.width > 400 && storyBox.width > 400);
    assert.ok(firstBox.x === secondBox.x && firstBox.y < secondBox.y && firstBox.height < 80);
    assert.ok(rankingBox.y + rankingBox.height <= accountsBox.y);
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok((await story.boundingBox()).y > (await reel.boundingBox()).y);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await story.getByRole("button", { name: "Ver fila de Stories" }).click();
    await page.getByRole("heading", { name: "Próximas publicações de Stories", exact: true }).waitFor();
    const settings = page.getByRole("region", { name: "Conta de publicação", exact: true });
    await connectStoryAccount();
    await connectStoryAccount("conta_fixture_b");
    assert.deepEqual(errors, []);
    console.log("PASS Visão geral do Automatic Post: 2 cards, agendados e publicados, métricas por conta e layout móvel.");
  } else if (connectReceiptSmoke) {
    releaseInitialAccounts();
    storyProgram = { id: id(290), enabled: true, upcoming: [], failures: [], pending: 1, next_at: null };
    const scheduledAt = new Date(Date.now() + 86400000).toISOString();
    for (const number of [2, 3]) {
      storyRows.push({ id: id(80 + number), workspace_id: id(1), instagram_account_id: id(number),
        filename: "story-" + number + ".jpg", scheduled_at: scheduledAt, state: "pending",
        story_schedule_id: number === 2 ? storyProgram.id : null,
        audience: "story", link_url: "https://example.com/" + number, link_title: "Teste Mousefy",
        sticker_x: 50, sticker_y: 75, stickers: null });
    }
    storyRows.push(
      { ...storyRows[0], id: id(86), filename: "lote-cancelado.jpg", state: "cancelled" },
      { ...storyRows[0], id: id(87), filename: "foto-pendente.jpg",
        scheduled_at: new Date(Date.now() - 3600000).toISOString() },
    );
    await page.goto(web + "/automacao-instagram?tab=stories");
    await connectStoryAccount();
    await page.getByText("foto-pendente.jpg", { exact: true }).waitFor({ timeout: 60000 });
    assert.equal(await page.getByText("lote-cancelado.jpg", { exact: true }).count(), 0);
    assert.equal(await page.getByText(/Stories? (está|estão) no horário de postar/).count(), 0);
    for (const name of ["Ativar avisos no navegador", "Baixar para meu calendário",
      "Exportar para Mousefy Connect", "Buscar confirmações da extensão", "Enviar lote à extensão"]) {
      assert.equal(await page.getByRole("button", { name, exact: true, includeHidden: true }).count(), 0);
    }
    assert.equal(await page.getByText("Status dos Stories", { exact: true }).count(), 0);
    assert.equal(await page.getByText("Ações da extensão", { exact: true }).count(), 0);
    assert.equal(await page.getByLabel("Importar confirmação do Mousefy Connect").count(), 0);
    const first = { version: 1, workspaceId: id(1), accountId: id(2), username: "conta_fixture_a",
      kind: "mousefy-connect-receipt",
      items: [{ id: id(82), workspaceId: id(1), accountId: id(2), mediaName: "story-2.jpg",
        scheduledAt, link: "https://example.com/2", title: "Teste Mousefy", x: 50, y: 75,
        status: "scheduled-reported" }],
    };
    await page.evaluate(() => {
      window.__mousefyConnectTest = { receipts: {}, requests: [] };
      const browser = window.chrome ?? {};
      Object.defineProperty(browser, "runtime", { configurable: true, value: {
        sendMessage(_id, request, reply) {
          const test = window.__mousefyConnectTest;
          test.requests.push(request);
          reply({ ok: true, value: ["meta-story-account", "meta-story-login-status"].includes(request.kind)
            ? { username: window.__storyMetaAccount }
            : test.receipts[request.username] ?? [] });
        },
      }});
    });
    const requestCount = (username) => page.evaluate(
      (profile) => window.__mousefyConnectTest.requests.filter(
        (request) => request.kind === "receipts" && request.username === profile,
      ).length, username,
    );
    const switchAccount = (letter) => connectStoryAccount("conta_fixture_" + letter);
    const firstStory = page.getByText("story-2.jpg", { exact: true });
    const secondStory = page.getByText("story-3.jpg", { exact: true });
    await firstStory.waitFor();
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.waitForFunction(() => window.__mousefyConnectTest.requests.length > 0);
    assert.equal(await firstStory.count(), 1, "An empty reply leaves the Story pending");
    await page.evaluate((receipt) => {
      window.__mousefyConnectTest.receipts.conta_fixture_b = [receipt];
    }, first);
    await switchAccount("b");
    await secondStory.waitFor();
    await page.waitForFunction(() => window.__mousefyConnectTest.requests.some(
      ({ username }) => username === "conta_fixture_b",
    ));
    assert.equal(await secondStory.count(), 1, "A different account cannot confirm this Story");
    await switchAccount("a");
    await firstStory.waitFor();
    const requests = await requestCount("conta_fixture_a");
    await page.evaluate((receipt) => {
      window.__mousefyConnectTest.receipts.conta_fixture_a = [receipt];
      window.dispatchEvent(new Event("focus"));
    }, first);
    await firstStory.waitFor({ state: "detached" });
    assert.ok(await requestCount("conta_fixture_a") > requests);
    await switchAccount("b");
    await secondStory.waitFor();
    await switchAccount("a");
    await page.getByText("foto-pendente.jpg", { exact: true }).waitFor();
    assert.equal(await firstStory.count(), 0);
    await page.reload();
    await page.getByText("foto-pendente.jpg", { exact: true }).waitFor();
    assert.equal(await firstStory.count(), 0, "The same tab keeps a valid receipt on reload");
    assert.deepEqual(errors, []);
    console.log("PASS: confirmações consultadas sem clique, perfis isolados e retorno preservado.");
  } else if (storyDeliverySmoke) {
    releaseInitialAccounts();
    await page.route("**/_serverFn/**", async route => {
      if (!route.request().postData()?.includes(id(812))) return route.continue();
      return route.fulfill({json:{result:{url:"data:image/jpeg;base64,/9j/2Q==",mime:"image/jpeg"},context:{}}});
    });
    await page.addInitScript(() => {
      window.__sentStories = [];
      const runtime = window.chrome.runtime;
      const original = runtime.sendMessage;
      runtime.sendMessage = (ext,request,reply) => {
        if (request.kind === "meta-pilot-deliver") {
          window.__sentStories.push(request.batch);
          return reply({ok:true,value:true});
        }
        if (request.kind === "meta-pilot-status")
          return reply({ok:true,value:{active:false,states:["scheduled"]}});
        return original(ext,request,reply);
      };
    });
    await page.goto(web + "/automacao-instagram?tab=stories", { waitUntil: "domcontentloaded", timeout: 90000 });
    await connectStoryAccount();
    page.setDefaultTimeout(9000);
    const quick = page.getByLabel("Link para todas as fotos");
    await quick.fill("javascript:alert(1)");
    const apply = page.getByRole("button",{name:/Aplicar em 1 foto/});
    assert.ok(await apply.isDisabled());
    await quick.fill("example.com/offer");
    await page.evaluate(() => { window.__storyMetaAccount = "outra_conta"; });
    await apply.click();
    const save = page.getByRole("button", { name: "Agendar Story",exact:true });
    await page.getByText(/Meta est.*@outra_conta/).first().waitFor();
    assert.ok(await save.isDisabled());
    assert.equal(await page.evaluate(()=>window.__sentStories.length),0);
    await page.evaluate(() => { window.__storyMetaAccount = "conta_fixture_a"; });
    await page.getByRole("button",{name:"Verificar novamente",exact:true}).click();
    await page.getByText(/Tudo pronto para agendar/).waitFor();
    await page.setViewportSize({width:375,height:812});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth));
    await save.click();
    try {
      await page.getByText(/Agendado para @conta_fixture_a/).first().waitFor();
    } catch(error) {
      console.log((await page.locator("body").innerText()).slice(-1200));
      throw error;
    }
    const batches = await page.evaluate(()=>window.__sentStories);
    assert.equal(batches.length,1);
    assert.equal(batches[0].accountId,id(2));
    assert.equal(batches[0].items.length,1);
    assert.equal(batches[0].items[0].link,"https://example.com/offer");
    assert.equal(storyEditorWrites.length,0);
    assert.deepEqual(errors,[]);
    console.log("PASS: URL, lote misto, perfil divergente, nova verificação, agendamento e confirmação simulados.");
  } else if (storyDriveSmoke) {
    releaseInitialAccounts();
    await page.goto(web + "/automacao-instagram?tab=stories");
    await connectStoryAccount("conta_fixture_b");
    const accountSelector = page.getByRole("combobox", { name: "Instagram para Stories" });
    const driveSummary = page.getByText("Google Drive para Stories", { exact: true });
    const storyDrive = driveSummary.locator("..");
    await driveSummary.waitFor();
    const accountComesFirst = await accountSelector.evaluate((element) => {
      const summary = [...document.querySelectorAll("summary")].find(
        (item) => item.textContent === "Google Drive para Stories",
      );
      return !!(summary && (element.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING));
    });
    assert.equal(accountComesFirst, true, "The account selector must appear before Drive import.");
    const input = storyDrive.getByRole("textbox", { name: "Link da pasta do Google Drive" });
    await input.waitFor();
    assert.equal(await driveSummary.count(), 1, "Only the selected account's Drive should render.");
    await input.fill("https://drive.google.com/drive/folders/" + storyFolderId);
    await storyDrive.getByRole("button", { name: "Gerar nome de confirmação" }).click();
    await storyDrive.getByRole("button", { name: "Conectar e importar vídeos" }).click();
    await storyDrive.getByText("story-teste.mp4", { exact: true }).waitFor();
    assert.equal(driveImports[0].p_account, id(3));
    assert.equal(driveImports[0].p_content, "story");
    assert.equal(driveImports[0].p_connect, true);
    assert.equal(await page.getByText(/Sem mídias já salvas/).count(), 0);
    await storyDrive.getByRole("button", { name: "Atualizar vídeos" }).click();
    await storyDrive.getByText("1 vídeo(s) do Drive na biblioteca.", { exact: true }).waitFor();
    assert.equal(driveImports.length, 2);
    assert.equal(driveImports[1].p_connect, false);
    await page.reload();
    await storyDrive.getByText("story-teste.mp4", { exact: true }).waitFor();
    console.log("PASS: importação e atualização do Drive de Stories na conta escolhida");
  } else if (loginHandoffSmoke) {
    releaseInitialAccounts();
    const login = "https://www.instagram.com/accounts/login/?force_authentication=1";
    await page.context().route("https://www.instagram.com/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "<title>Instagram fixture</title>" }),
    );
    await page.goto(web + "/automacao-instagram?tab=nova-conta");
    const start = page.getByRole("link", { name: "Conectar Instagram", exact: true });
    const originalUrl = page.url();
    const newTab = page.waitForEvent("popup", { timeout: 5000 });
    await start.click();
    await (await newTab).waitForURL(login);
    const meta = page.getByRole("link", { name: "Abrir configuração da Meta" });
    await meta.waitFor({ timeout: 5000 });
    assert.equal(page.url(), originalUrl);
    assert.equal(
      await page
        .getByRole("link", { name: "Abrir configuração de conta profissional" })
        .getAttribute("target"),
      "_blank",
    );
    await page.reload();
    await meta.waitFor({ timeout: 5000 });
    await page.getByRole("button", { name: "O convite foi enviado · continuar" }).click();
    await page
      .getByRole("link", { name: "Abrir convites do Instagram" })
      .waitFor({ timeout: 5000 });
    console.log("PASS: login em outra aba, etapa da Meta imediata e convite disponível");
  } else if (resultsSmoke) {
    releaseInitialAccounts();
    await page.goto(web + "/automacao-instagram?tab=analytics");
    const card = (label) =>
      page.locator(".metric-card").filter({ has: page.getByText(label, { exact: true }) });
    for (const [label, value] of [
      ["Total de seguidores", "200"],
      ["Conta com mais seguidores", "120"],
      ["Conta com mais visualizações de Reels", "800"],
      ["Média de visualizações", "800"],
    ]) {
      await card(label).getByText(value, { exact: true }).waitFor({ timeout: 10_000 });
    }
    assert.match(await card("Conta com mais visualizações de Reels").innerText(), /1 de 2 contas/);
    await page.getByText(/Para liberar as visualizações, habilite/).waitFor();
    console.log("PASS: seguidores, rankings, média e orientação de Insights em Resultados");
  } else if (oauthTabSmoke) {
    releaseInitialAccounts();
    await page.addInitScript((workspace) => {
      localStorage.setItem("mousefy:instagram-connect-step:v2:" + workspace, "authorize");
    }, id(1));
    await page.context().route("https://www.facebook.com/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "<title>Meta fixture</title>" }),
    );
    await page.goto(web + "/automacao-instagram?tab=nova-conta");
    const originalUrl = page.url();
    const popupEvent = page.waitForEvent("popup", { timeout: 7000 });
    await page.getByRole("button", { name: "Conectar Instagram", exact: true }).click();
    const popup = await popupEvent;
    await popup.waitForURL("https://www.facebook.com/**");
    assert.equal(page.url(), originalUrl);
    assert.equal(await popup.evaluate(() => window.opener), null);
    await page.getByRole("heading", { name: "Autorize no Instagram", exact: true }).waitFor();
    const callback = web + "/api/instagram/oauth/callback?fixture=tab-success";
    const attemptId = await fixtureAttemptId(popup);
    await page.context().route(callback, async (route) => {
      const result = instagramOAuthResult("connected", undefined, {
        workspaceId: id(1), instagramAccountIds: ["122"],
      }, attemptId);
      await route.fulfill({ status: result.status, headers: Object.fromEntries(result.headers), body: await result.text() });
    });
    accountVerifiedAt = "2026-11-16T00:00:00Z";
    await popup.goto(callback).catch((error) => {
      if (!/closed|aborted/i.test(error.message)) throw error;
    });
    await page.getByRole("heading", { name: "Instagram conectado", exact: true }).waitFor();
    assert.equal(page.url(), originalUrl);
    console.log("PASS: login em outra aba e conta confirmada na aba original");
  } else if (storyProgramSmoke) {
    releaseInitialAccounts();
    await page.goto(web + "/automacao-instagram?tab=stories");
    await connectStoryAccount();
    const program = page.getByRole("region", { name: "Programação de Stories" });
    await page.getByText("Google Drive para Stories", { exact: true }).waitFor();
    assert.equal(await page.locator('input[type="file"]').count(), 0);
    await program.getByRole("combobox", { name: /Stories por dia/ }).selectOption("3");
    await program.getByLabel("Horário diário 2", { exact: true }).fill("16:00");
    await program.getByLabel("Horário diário 3", { exact: true }).fill("20:00");
    await program.getByLabel("Link da programação (opcional)").fill("https://example.com/oferta");
    await program.getByRole("slider", { name: /Posição horizontal/ }).press("ArrowRight");
    await program.getByRole("slider", { name: /Posição vertical/ }).press("ArrowUp");
    await program.getByRole("button", { name: "Ativar lembretes com link" }).click();
    await program.getByText(/Lembretes agendados: 3/).waitFor();
    assert.deepEqual(storyProgramInput.p_times, ["12:00", "16:00", "20:00"]);
    assert.equal(storyProgramInput.p_source, "drive");
    assert.equal(storyProgramInput.p_link, "https://example.com/oferta");
    assert.equal(storyProgramInput.p_x, 51);
    assert.equal(storyProgramInput.p_y, 76);
    await program.getByRole("button", { name: "Pausar programação" }).click();
    await program.getByRole("button", { name: "Retomar programação" }).waitFor();
    await page.reload();
    await page.setViewportSize({ width: 390, height: 844 });
    await program.getByRole("button", { name: "Retomar programação" }).click();
    await program.getByRole("button", { name: "Pausar programação" }).waitFor();
    await program.getByText("Próximos Stories", { exact: true }).click();
    await program.getByText(/oferta.mp4/).waitFor();
    assert.deepEqual(errors, []);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.getByRole("button", { name: "Biblioteca de Reels", exact: true }).click();
    await page.getByRole("button", { name: /@conta_fixture_b/ }).click();
    await page.getByText("Google Drive para Reels", { exact: true }).waitFor();
    assert.equal(await page.locator('input[type="file"]').count(), 0);
    console.log("PASS: Drive como única origem nova para Reels e Stories, com pausa e retomada");
  } else if (storyBatchSmoke) {
    releaseInitialAccounts();
    await page.goto(web + "/automacao-instagram?tab=stories");
    const stories = page.getByRole("region", { name: "Stories", exact: true });
    const buffer = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
      "base64",
    );
    ["primeiro.png", "segundo.png", "terceiro.png"].forEach((name, index) =>
      library.set(id(1) + "/stories/" + id(2) + "/" + id(800 + index) + "--" + name, buffer),
    );
    await page.reload();
    await connectStoryAccount();
    const legacy = stories.getByRole("region", { name: "Biblioteca exclusiva de Stories" });
    await legacy.getByRole("button", { name: "Selecionar até 45" }).click();
    await legacy.getByRole("button", { name: "Preparar 3 Stories selecionados" }).click();
    assert.equal(await stories.locator('input[type="file"]').count(), 0);
    await stories.getByLabel("Link do lote", { exact: true }).fill("https://example.com/oferta");
    await stories.getByLabel(/Texto da figurinha em todos/).fill("Ver oferta");
    const sticker = stories.getByRole("button", { name: "Link. Use as setas para mover." });
    await sticker.press("ArrowLeft");
    await stories.getByRole("button", { name: "Próximo", exact: true }).click();
    await sticker.press("ArrowRight");
    assert.equal(await stories.getByLabel("Link do lote", { exact: true }).inputValue(), "https://example.com/oferta");

    const frequency = stories.getByRole("heading", { name: "3. Frequência do lote" }).locator("..");
    await frequency.getByRole("button", { name: "Amanhã", exact: true }).click();
    await frequency.getByRole("combobox", { name: /Stories por dia/ }).selectOption("2");
    await frequency.getByLabel("Horário diário 1", { exact: true }).fill("15:15");
    await frequency.getByLabel("Horário diário 2", { exact: true }).fill("18:00");
    await stories.getByRole("button", { name: "Ver a agenda antes de salvar" }).click();
    await stories.getByText(/3 Stories em 2 dias?/).waitFor();

    await frequency.getByRole("combobox", { name: /Stories por dia/ }).selectOption("1");
    await stories.getByRole("button", { name: "Ver a agenda antes de salvar" }).click();
    await stories.getByText(/3 Stories em 3 dias?/).waitFor();
    assert.ok(await stories.getByRole("button", { name: "Agendar publicação" }).isDisabled());
    await page.setViewportSize({ width: 390, height: 844 });
    await stories.getByRole("button", { name: "Agendar lembretes" }).click();
    await stories.getByRole("status").filter({ hasText: /Lembretes salvos/ }).waitFor();
    assert.equal(storyRows.length, 3);
    assert.deepEqual(storyRows.map((row) => row.link_url), Array(3).fill("https://example.com/oferta"));
    assert.deepEqual(storyRows.map((row) => row.link_title), Array(3).fill("Ver oferta"));
    assert.deepEqual(storyRows.map((row) => row.sticker_x), [48, 52, 50]);
    assert.equal(new Set(storyRows.map((row) => row.scheduled_at.slice(0, 10))).size, 3);
    assert.equal(new Set(storyRows.map((row) => row.scheduled_at.slice(11))).size, 1);
    assert.deepEqual(errors, []);
    console.log("PASS: 1 ou 2 Stories por dia, link único, posição por mídia e lembretes persistidos");
  } else if (monthlyTrialSmoke) {
    platformStatus = "trial";
    platformExpiry = new Date(Date.now() + 31 * 86400_000).toISOString();
    freshWorkspace = true;
    releaseInitialAccounts();
    await page.goto(web + "/automacao-instagram?tab=stories");
    await page.getByRole("heading", { name: "Preparar e agendar Stories", exact: true }).waitFor({ timeout: 8000 });
    await page.getByRole("button", { name: "Vincular Instagram à Mousefy", exact: true }).click();
    await page.getByRole("heading", { name: "Conectar conta para Stories", exact: true }).waitFor();
    await page.goto(web + "/automacao-instagram?tab=fila");
    await page.getByRole("heading", { name: "Conecte uma conta para publicar Reels", exact: true }).waitFor({ timeout: 8000 });
    platformStatus = "free";
    platformExpiry = new Date(Date.now() - 86400_000).toISOString();
    await page.goto(web + "/assinatura");
    await page.getByRole("heading", { name: "Seu período grátis terminou", exact: true }).waitFor();
    console.log("PASS: telas de Stories, conexão e Reels no convite ativo e aviso de expiração no Free");
  } else {
  await page.goto(web + "/automacao-instagram?tab=nova-conta");
  await page.getByRole("region", { name: "Passo a passo por conta" }).waitFor({ timeout: 60000 });
  assert.equal(
    await page.getByRole("button", { name: "Carregando suas contas…", exact: true }).isDisabled(),
    true,
  );
  releaseInitialAccounts();
  await page.getByRole("button", { name: "Conectar Instagram", exact: true }).waitFor();
  await page.getByRole("button", { name: "Contas conectadas", exact: true }).click();
  const pagesBeforeConnection = page.context().pages().length;
  await page.getByRole("button", { name: "Adicionar conta", exact: true }).click();
  await page.getByRole("button", { name: "Conectar Instagram", exact: true }).waitFor();
  assert.equal(page.context().pages().length, pagesBeforeConnection);
  await page.getByText("Opções de navegador", { exact: true }).click();
  await page.getByRole("checkbox", { name: /Usar uma sess/ }).check();
  await page.getByRole("button", { name: "Conectar Instagram", exact: true }).first().click();
  await page.getByRole("region", { name: "Conectar navegador local" }).waitFor();
  await page.getByRole("button", { name: "Cancelar", exact: true }).first().click();
  await page.getByRole("checkbox", { name: /Usar uma sess/ }).uncheck();
  await page.context().route("https://www.facebook.com/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<title>Meta authorization fixture</title>",
    }),
  );
  const inviteGuide = page.getByText("Recebi um convite de teste", { exact: true });
  await inviteGuide.click();
  const inviteUrl = "https://www.instagram.com/accounts/manage_access/";
  const openInvites = page.getByRole("link", { name: "Abrir convites no Instagram", exact: true });
  assert.equal(await openInvites.getAttribute("href"), inviteUrl);
  assert.equal(await openInvites.getAttribute("target"), "_blank");
  await page.context().route(inviteUrl, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<title>Instagram invitation fixture</title>",
    }),
  );
  const invitePopupEvent = page.waitForEvent("popup");
  await openInvites.click();
  const invitePopup = await invitePopupEvent;
  await invitePopup.waitForURL(inviteUrl);
  await invitePopup.close();
  assert.equal(
    await page.getByRole("button", { name: "Conectar Instagram", exact: true }).isEnabled(),
    true,
  );
  await inviteGuide.click();
  await page.getByText("Minha conta ainda é pessoal", { exact: true }).click();
  const professionalGuide = page.getByLabel("Preparar conta profissional", { exact: true });
  assert.equal(
    await professionalGuide
      .getByRole("link", { name: "Abrir configuração no Instagram", exact: true })
      .getAttribute("href"),
    "https://www.instagram.com/accounts/convert_to_professional_account/",
  );
  const continueProfessional = professionalGuide.getByRole("button", {
    name: "Continuar com Instagram",
    exact: true,
  });
  assert.equal(await professionalGuide.getByRole("checkbox").count(), 0);
  assert.equal(await continueProfessional.isEnabled(), true);
  const professionalPopupEvent = page.waitForEvent("popup");
  await continueProfessional.click();
  const professionalPopup = await professionalPopupEvent;
  await professionalPopup.waitForURL("https://www.facebook.com/**");
  assert.equal(await continueProfessional.isDisabled(), true);
  await page.getByRole("button", { name: "Cancelar esta tentativa", exact: true }).click();
  await page.getByRole("button", { name: "Conectar Instagram", exact: true }).waitFor();
  assert.equal(
    await page.getByRole("button", { name: "Conectar Instagram", exact: true }).isEnabled(),
    true,
  );
  // Cross-origin opener isolation can prevent the parent from closing Meta's tab.
  // Cancellation must stop waiting; fixture cleanup closes any remaining tab.
  await professionalPopup.close();
  const deniedPopupEvent = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Conectar Instagram", exact: true }).click();
  const deniedPopup = await deniedPopupEvent;
  await deniedPopup.waitForURL("https://www.facebook.com/**");
  const deniedAuthorization = new URL(deniedPopup.url());
  const deniedCallback = new URL(deniedAuthorization.searchParams.get("redirect_uri"));
  deniedCallback.searchParams.set("error", "access_denied");
  deniedCallback.searchParams.set("state", deniedAuthorization.searchParams.get("state"));
  await deniedPopup.goto(deniedCallback.href).catch((error) => {
    if (!/closed/i.test(error.message)) throw error;
  });
  await page
    .getByRole("alert")
    .filter({ hasText: /autorização foi cancelada ou negada/ })
    .waitFor();
  const popupEvent = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Tentar novamente", exact: true }).click();
  const popup = await popupEvent;
  // Local fixture stops external navigation; this proves the real button reaches OAuth.
  await page
    .getByRole("status")
    .filter({ hasText: /Autoriza.*aberta/ })
    .waitFor();
  assert.equal(await page.getByRole("region", { name: "Conectar navegador local" }).count(), 0);
  await popup.waitForURL("https://www.facebook.com/**");
  await page
    .getByRole("heading", { name: "Autorize no Instagram ou Facebook", exact: true })
    .waitFor();
  const platformOAuth = new URL(popup.url());
  assert.equal(platformOAuth.searchParams.get("client_id"), env.META_APP_ID);
  assert.equal(platformOAuth.searchParams.get("config_id"), env.META_INSTAGRAM_LOGIN_CONFIG_ID);
  assert.equal(platformOAuth.searchParams.get("prompt"), "login");
  await page.getByText(/confira o perfil selecionado e confirme as permissões/i).waitFor();
  assert.equal(await popup.evaluate(() => window.opener === null), true);
  await page.evaluate((attemptId) => {
    const channel = new BroadcastChannel("mausehot-instagram-connection");
    channel.postMessage({
      type: "oauth-result",
      id: crypto.randomUUID(),
      success: false,
      recovery: "meta_asset_setup",
      attemptId,
    });
    channel.close();
  }, await fixtureAttemptId(popup));
  const metaAssetSetup = page.getByRole("region", { name: "Adicionar conta na Meta" });
  await metaAssetSetup.waitFor();
  assert.equal(
    await metaAssetSetup
      .getByRole("link", { name: "Abrir contas do Instagram na Meta", exact: true })
      .getAttribute("href"),
    "https://business.facebook.com/latest/settings/instagram-accounts",
  );
  assert.equal(
    await metaAssetSetup
      .getByRole("button", { name: "Já adicionei — continuar", exact: true })
      .isEnabled(),
    true,
  );
  const resumePopupEvent = page.waitForEvent("popup");
  await metaAssetSetup
    .getByRole("button", { name: "Já adicionei — continuar", exact: true })
    .click();
  const resumePopup = await resumePopupEvent;
  await resumePopup.waitForURL("https://www.facebook.com/**");
  const attemptId = await fixtureAttemptId(resumePopup);
  await popup.close();
  const workspaceReadsBeforeRefresh = calls.filter(
    (name) => name === "ensure_postkit_workspace",
  ).length;
  await page.evaluate(async () => {
    const authChannel = new BroadcastChannel("sb-127-auth-token");
    authChannel.postMessage({
      event: "TOKEN_REFRESHED",
      session: JSON.parse(localStorage.getItem("sb-127-auth-token")),
    });
    authChannel.close();
    await new Promise((resolve) => setTimeout(resolve, 150));
  });
  assert.equal(
    calls.filter((name) => name === "ensure_postkit_workspace").length,
    workspaceReadsBeforeRefresh,
    "Renovar a sessão da mesma pessoa não deve reabrir a operação",
  );
  await page.getByRole("button", { name: "Cancelar esta tentativa", exact: true }).waitFor();
  // A callback notification alone cannot manufacture a connected account.
  const rechecked = page.waitForResponse((response) =>
    response.url().includes("/rest/v1/instagram_accounts"),
  );
  await page.evaluate((attemptId) => {
    const channel = new BroadcastChannel("mausehot-instagram-connection");
    channel.postMessage({ type: "oauth-result", id: crypto.randomUUID(), success: true, attemptId });
    channel.close();
  }, attemptId);
  await rechecked;
  await page.getByRole("heading", { name: "Verificando a conexão", exact: true }).waitFor();
  assert.equal(
    await page.getByRole("heading", { name: "Instagram conectado", exact: true }).count(),
    0,
  );
  await page.getByRole("button", { name: "Cancelar esta tentativa", exact: true }).waitFor();
  assert.equal(
    await page
      .getByRole("status")
      .filter({ hasText: /@conta_fixture_a conectada/ })
      .count(),
    0,
  );
  accountVerifiedAt = "2026-11-16T00:00:00Z";
  await page
    .context()
    .route(web + "/api/instagram/oauth/callback?fixture=success", async (route) => {
      const result = instagramOAuthResult("connected", undefined, {
        workspaceId: id(1),
        instagramAccountIds: ["122"],
      }, attemptId);
      await route.fulfill({
        status: result.status,
        headers: Object.fromEntries(result.headers),
        body: await result.text(),
      });
    });
  const closed = resumePopup.waitForEvent("close");
  await resumePopup.goto(web + "/api/instagram/oauth/callback?fixture=success").catch((error) => {
    if (!/closed/i.test(error.message)) throw error;
  });
  await closed;
  await page
    .getByRole("status")
    .filter({ hasText: /A autorização de @conta_fixture_a foi renovada\. Nenhum perfil novo foi adicionado\./ })
    .waitFor();
  assert.equal(
    await page.getByRole("button", { name: "Cancelar esta tentativa", exact: true }).count(),
    0,
  );
  await page.getByRole("heading", { name: "Instagram conectado", exact: true }).waitFor();
  await page
    .getByRole("button", { name: "Continuar para a biblioteca de Reels", exact: true })
    .click();
  await page.getByRole("button", { name: "Próximo: configurar Reels", exact: true }).click();
  await page.getByRole("button", { name: "Próximo: legenda e capa", exact: true }).click();
  await page.getByRole("button", { name: "Próximo: dias e horários", exact: true }).click();
  await page.getByRole("button", { name: "Ordem aleatória", exact: true }).click();
  await page.getByRole("button", { name: "Próximo: revisar Reels", exact: true }).click();
  const activate = page.getByRole("button", { name: "Salvar agendamento", exact: true });
  await activate.waitFor();
  assert.equal(await activate.isDisabled(), true);
  await page.getByRole("button", { name: "Ativar publicação automática", exact: true }).click();
  await page
    .getByRole("status")
    .filter({ hasText: /destino de publicação no Supabase/ })
    .waitFor();
  assert.equal(workerActive, false);
  assert.equal(await page.getByLabel("Vou preparar Stories", { exact: false }).count(), 0);
  await page.getByLabel("Conferi a conta, os vídeos", { exact: false }).check();
  await page.waitForTimeout(1500);
  if (await activate.isDisabled())
    throw new Error(
      "Activation disabled: " + (await page.locator("main").innerText()).slice(-5000),
    );
  await activate.click();
  await page
    .getByRole("status")
    .filter({ hasText: /Agendamento salvo.*desativada/ })
    .waitFor();
  await page.getByRole("button", { name: "Próximo: acompanhar na fila", exact: true }).waitFor();
  assert.equal(saved.length, 1);
  assert.equal(saved[0].p_stories, "skip");
  assert.equal(saved[0].p_posts.length, 20);
  workerDestinationEnabled = true;
  await page.getByRole("button", { name: "Ativar publicação automática", exact: true }).click();
  await page
    .getByRole("status")
    .filter({ hasText: /Processamento autom.*ativado/ })
    .waitFor();
  assert.equal(workerActive, true);
  assert.ok(
    saved[0].p_posts.every(
      (p) => p.instagram_account_id === id(2) && Number(p.media_asset_id.slice(-12)) < 300,
    ),
  );
  if (process.env.INSTAGRAM_BROWSER_SCREENSHOTS)
    await page.screenshot({
      path: resolve(process.env.INSTAGRAM_BROWSER_SCREENSHOTS, "automatic-post-desktop.png"),
      fullPage: true,
    });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    true,
  );
  if (process.env.INSTAGRAM_BROWSER_SCREENSHOTS)
    await page.screenshot({
      path: resolve(process.env.INSTAGRAM_BROWSER_SCREENSHOTS, "automatic-post-mobile.png"),
      fullPage: true,
    });
  await page.getByRole("button", { name: "Abrir menu de ferramentas", exact: true }).click();
  const mobileNav = page.getByRole("dialog", { name: "Menu de ferramentas", exact: true });
  await mobileNav
    .getByRole("navigation", { name: "Seções da automação Instagram" })
    .getByRole("button", { name: "Visão geral", exact: true })
    .click();
  await mobileNav.waitFor({ state: "hidden" });
  const isolated = await browser.newContext();
  const resultPage = await isolated.newPage();
  await resultPage.goto(web + "/api/instagram/oauth/callback?error=access_denied");
  await resultPage.getByText(/autoriza.*cancelada/).waitFor();
  assert.equal(await resultPage.getByRole("button", { name: "Continuar com Google" }).count(), 0);
  await isolated.close();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole("button", { name: "Visão geral", exact: true }).click();
  const navigation = page.getByRole("navigation", { name: "Seções da automação Instagram" });
  await page.getByText("App Meta da plataforma vinculado à operação", { exact: true }).waitFor();
  await navigation.getByRole("button", { name: "Agendar Reels", exact: true }).waitFor();
  await navigation.getByRole("button", { name: "Stories", exact: true }).waitFor();
  await navigation.getByRole("button", { name: "Biblioteca de Reels", exact: true }).waitFor();
  assert.equal(
    await navigation
      .getByRole("button", { name: /Nova publicação|Lote de vídeos|Notificações/ })
      .count(),
    0,
  );
  await page.getByText("reel-que-esta-na-fila.mp4", { exact: true }).waitFor();
  const views = page
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: "Visualizações de Reels", exact: true }) });
  assert.match(await views.innerText(), /800/);
  const summary = page.getByRole("region", { name: "Resumo da operação" });
  const summaryCard = (name) =>
    summary.getByRole("article").filter({ has: page.getByRole("heading", { name, exact: true }) });
  for (const [label, count] of [
    ["Contas conectadas", 2],
    ["Publicações na fila", 1],
    ["Vídeos na biblioteca", 40],
    ["Publicações no período", 3],
  ]) {
    await summaryCard(label).getByText(String(count), { exact: true }).waitFor();
  }
  await summaryCard("Publicações no período")
    .getByText("2 Reels publicados no período", { exact: true })
    .waitFor();
  await page.getByText("1 publicação precisa de atenção neste período.", { exact: true }).waitFor();
  const rankingPreview = page.getByRole("region", { name: "Contas com mais visualizações" });
  assert.match(await rankingPreview.innerText(), /@conta_fixture_a/);
  assert.doesNotMatch(await rankingPreview.innerText(), /@conta_fixture_b/);
  const dateSwitch = page.waitForResponse((response) =>
    response.url().includes("/rpc/get_instagram_analytics"),
  );
  await page.getByRole("button", { name: "7 dias", exact: true }).click();
  const dateInput = (await dateSwitch).request().postDataJSON();
  assert.ok(Date.parse(dateInput.p_end) - Date.parse(dateInput.p_start) >= 7 * 23 * 3600 * 1000);
  await views.getByText("800", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Personalizado", exact: true }).click();
  await page.getByLabel("Data inicial").fill("2026-11-01");
  await page.getByLabel("Data final").fill("2026-11-02");
  const customRange = page.waitForResponse((response) =>
    response.url().includes("/rpc/get_instagram_analytics"),
  );
  await page.getByRole("button", { name: "Aplicar período", exact: true }).click();
  const submittedRange = (await customRange).request().postDataJSON();
  assert.equal(submittedRange.p_start, "2026-11-01T03:00:00.000Z");
  assert.equal(submittedRange.p_end, "2026-11-03T03:00:00.000Z");
  await views.getByText("800", { exact: true }).waitFor();
  if (process.env.INSTAGRAM_BROWSER_SCREENSHOTS)
    await page.screenshot({
      path: resolve(process.env.INSTAGRAM_BROWSER_SCREENSHOTS, "instagram-overview-desktop.png"),
      fullPage: true,
    });
  await page.getByRole("button", { name: "Biblioteca de Reels", exact: true }).click();
  await page.getByRole("button", { name: /@conta_fixture_b/ }).click();
  await page.getByText("Google Drive para Reels", { exact: true }).click();
  await page
    .getByText("A integração com Google Drive ainda não foi ativada nesta instalação.", {
      exact: true,
    })
    .waitFor();
  await page.getByText("Google Drive para Reels", { exact: true }).click();
  const folders = page.getByRole("region", { name: "Pastas da biblioteca" });
  const catalog = page.getByRole("region", { name: "Vídeos desta pasta" });
  await folders.getByRole("button", { name: "Teste 19", exact: true }).click();
  assert.equal(await catalog.getByRole("checkbox").count(), 19);
  await folders.getByRole("button", { name: "Sem pasta 1", exact: true }).click();
  assert.equal(await catalog.getByRole("checkbox").count(), 1);
  await catalog.getByRole("checkbox", { name: "Usar conta-3-video-20.mp4" }).uncheck();
  assert.equal(
    await catalog.getByRole("button", { name: "Próximo: configurar Reels" }).isDisabled(),
    true,
  );
  await folders.getByRole("button", { name: "Todos os vídeos 20", exact: true }).click();
  await catalog.getByRole("searchbox", { name: "Buscar vídeos" }).fill("CONTA-3-VIDEO-11");
  assert.equal(await catalog.getByRole("checkbox").count(), 1);
  assert.equal(
    await catalog.getByRole("checkbox", { name: "Usar conta-3-video-11.mp4" }).count(),
    1,
  );
  await catalog.getByRole("searchbox", { name: "Buscar vídeos" }).clear();
  await catalog.getByRole("searchbox", { name: "Buscar vídeos" }).blur();
  await page.getByText("Google Drive para Reels", { exact: true }).waitFor();
  assert.equal(await page.locator('input[type="file"]').count(), 0);
  if (process.env.INSTAGRAM_BROWSER_SCREENSHOTS)
    await page.screenshot({
      path: resolve(process.env.INSTAGRAM_BROWSER_SCREENSHOTS, "instagram-library-desktop.png"),
      fullPage: true,
    });
  await page.setViewportSize({ width: 390, height: 844 });
  const mobileFolders = folders.getByRole("combobox", { name: "Pasta da biblioteca" });
  await mobileFolders.click();
  await page.getByRole("option", { name: "Sem pasta (1)", exact: true }).click();
  assert.equal(await catalog.getByRole("checkbox").count(), 1);
  await mobileFolders.click();
  await page.getByRole("option", { name: "Todos os vídeos (20)", exact: true }).click();
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    true,
  );
  if (process.env.INSTAGRAM_BROWSER_SCREENSHOTS)
    await page.screenshot({
      path: resolve(process.env.INSTAGRAM_BROWSER_SCREENSHOTS, "instagram-library-mobile.png"),
      fullPage: true,
    });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole("button", { name: "Contas conectadas", exact: true }).click();
  assert.equal(
    await page
      .getByRole("main")
      .getByRole("button", { name: "Biblioteca de Reels", exact: true })
      .count(),
    0,
  );
  await page.getByRole("button", { name: "Abrir conta @conta_fixture_b", exact: true }).click();
  const optionsB = page.getByRole("region", { name: "Opções de @conta_fixture_b" });
  await optionsB.getByRole("button", { name: "Biblioteca de Reels", exact: true }).click();
  await page.getByRole("heading", { name: /Biblioteca.*conta_fixture_b/ }).waitFor();
  await page.getByRole("button", { name: "Contas conectadas", exact: true }).click();
  await page.getByRole("button", { name: "Abrir conta @conta_fixture_b", exact: true }).click();
  await page.getByRole("button", { name: "Ver resultados", exact: true }).click();
  await page.getByText("80 seguidores · 12 seguindo").waitFor();
  assert.equal(await page.getByText("120 seguidores · 12 seguindo").count(), 0);
  await page.getByRole("button", { name: "Melhores publicações", exact: true }).click();
  await page.getByRole("heading", { name: "Top 10 Reels por engajamento", exact: true }).waitFor();
  const ranking = page.getByRole("list", { name: "Ranking de Reels" });
  assert.match(await ranking.innerText(), /@conta_fixture_a/);
  assert.match(await ranking.innerText(), /@conta_fixture_b/);
  await page.getByRole("button", { name: "Contas conectadas", exact: true }).click();
  await page.getByRole("button", { name: "Abrir conta @conta_fixture_b", exact: true }).click();
  const detailsB = page.locator('details[aria-label="Conexão de @conta_fixture_b"]');
  await detailsB.locator("summary").click();
  await detailsB.getByRole("button", { name: "Verificar acesso", exact: true }).click();
  await detailsB
    .getByRole("status")
    .filter({ hasText: /Não foi possível verificar/ })
    .waitFor();
  assert.equal(accountBDisconnected, false); // A missing token fixture is never called verified.
  accountBExpired = true;
  await page.reload();
  await page.getByRole("button", { name: "Contas conectadas", exact: true }).click();
  const cardB = page.getByRole("button", { name: "Abrir conta @conta_fixture_b", exact: true });
  const disconnectB = page.getByRole("button", {
    name: "Desconectar @conta_fixture_b",
    exact: true,
  });
  assert.match(await cardB.innerText(), /Acesso expirado/);
  await disconnectB.click();
  await page
    .getByRole("alertdialog", { name: "Desconectar @conta_fixture_b?", exact: true })
    .waitFor();
  assert.equal(await optionsB.count(), 0);
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Manter conectada", exact: true })
    .click();
  assert.equal(disconnections, 0);
  await cardB.click();
  await optionsB.waitFor();
  await disconnectB.click();
  const disconnectedResponse = page.waitForResponse(
    (response) => response.url().includes("/_serverFn/") && response.request().method() === "POST",
  );
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Confirmar desconexão", exact: true })
    .click();
  await disconnectedResponse;
  await page.getByRole("alertdialog").waitFor({ state: "detached" });
  await cardB.waitFor({ state: "detached" });
  await optionsB.waitFor({ state: "detached" });
  assert.equal(await disconnectB.count(), 0);
  await page
    .getByRole("status")
    .filter({ hasText: /@conta_fixture_b foi desconectada/ })
    .waitFor();
  const cardA = page.getByRole("button", { name: "Abrir conta @conta_fixture_a", exact: true });
  assert.match(await cardA.innerText(), /Conectada/);
  assert.equal(disconnections, 1);
  await page.reload();
  await page.getByRole("button", { name: "Contas conectadas", exact: true }).click();
  await cardA.waitFor();
  assert.equal(await cardB.count(), 0);
  assert.equal(await disconnectB.count(), 0);
  await page.getByRole("button", { name: "Biblioteca de Reels", exact: true }).click();
  await page.getByRole("button", { name: /@conta_fixture_b/ }).click();
  await page
    .getByRole("heading", { name: "Biblioteca de @conta_fixture_b", exact: true })
    .waitFor();
  await page.getByRole("button", { name: "Contas conectadas", exact: true }).click();
  assert.equal(await page.getByRole("region", { name: "Passo a passo por conta" }).count(), 0);
  await page.getByRole("button", { name: "Abrir conta @conta_fixture_a", exact: true }).click();
  await page.getByRole("button", { name: "Configurar Stories", exact: true }).click();
  await page.getByRole("region", { name: "Biblioteca exclusiva de Stories" }).waitFor();
  assert.equal(await page.getByRole("region", { name: "Passo a passo por conta" }).count(), 0);
  library.set(id(1) + "/stories/" + id(2) + "/" + id(799) + "--story-fixture.png", Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64",
  ));
  assert.equal(library.size, 1);
  assert.ok([...library.keys()][0].startsWith(`${id(1)}/stories/${id(2)}/`));
  await page.goto(web + "/automacao-instagram?tab=stories");
  await connectStoryAccount();
  await page.getByRole("button", { name: "Selecionar até 45", exact: true }).click();
  await page.getByRole("button", { name: "Preparar 1 Stories selecionados", exact: true }).click();
  await page
    .getByRole("status")
    .filter({ hasText: /Mídia carregada/ })
    .waitFor();
  assert.equal(
    await page.getByRole("combobox", { name: "Instagram para Stories" }).count(),
    1,
  );
  await page.getByRole("heading", { name: "3. Frequência do lote" }).locator("..").getByRole("button", { name: "Amanhã", exact: true }).click();
  await page.getByRole("button", { name: "Ver a agenda antes de salvar", exact: true }).click();
  await page.getByRole("button", { name: "Agendar lembretes", exact: true }).click();
  await page
    .getByRole("status")
    .filter({ hasText: /Lembretes salvos/ })
    .waitFor();
  assert.equal(copies.length, 1);
  assert.equal(storyRows.length, 1);
  assert.equal(storyRows[0].instagram_account_id, id(2));
  assert.equal(library.size, 1);
  assert.equal(saved.length, 1); // No additional Reel scheduling from Stories.
  storyRows.push({ ...storyRows[0], id: id(701), filename: "concluido.png", state: "done" });
  storyRows.push({ ...storyRows[0], id: id(702), filename: "cancelado.png", state: "cancelled" });
  await page.getByRole("button", { name: "Visão geral", exact: true }).click();
  const upcomingStories = page.getByRole("region", { name: "Stories", exact: true });
  await upcomingStories.getByText("Nenhum Story na fila.", { exact: true }).waitFor();
  assert.equal(await upcomingStories.getByText(/concluido.png|cancelado.png/).count(), 0);
  await summaryCard("Publicações na fila").getByText("1", { exact: true }).waitFor();
  await summaryCard("Contas conectadas").getByText("1", { exact: true }).waitFor();
  await upcomingStories.getByRole("button", { name: "Ver fila de Stories" }).click();
  await page.getByRole("region", { name: "Biblioteca exclusiva de Stories" }).waitFor();

  await page.getByRole("button", { name: "Vincular Instagram à Mousefy", exact: true }).click();
  await page.getByRole("region", { name: "Passo a passo por conta" }).waitFor();
  await page.getByRole("heading", { name: "Conectar conta para Stories", exact: true }).waitFor();
  await page.getByRole("button", { name: "Voltar para Stories", exact: true }).click();
  await page.getByRole("region", { name: "Biblioteca exclusiva de Stories" }).waitFor();
  freshWorkspace = true;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(web + "/automacao-instagram");
  await page.getByRole("heading", { name: "Primeiros passos" }).waitFor();
  assert.equal(await page.getByText("App Meta da plataforma vinculado à operação").count(), 0);
  assert.equal(
    await page
      .getByRole("progressbar", { name: "Progresso dos primeiros passos" })
      .getAttribute("value"),
    "0",
  );
  assert.equal(
    await page.getByRole("region", { name: "Biblioteca exclusiva de Stories" }).count(),
    0,
  );
  assert.equal(
    await page.getByRole("button", { name: "Conectar Instagram", exact: true }).isDisabled(),
    true,
  );
  await page.getByRole("heading", { name: "Reels", exact: true }).waitFor();
  assert.equal(await page.locator('input[name="appSecret"]').count(), 0);
  await page.getByRole("button", { name: "Ocultar primeiros passos", exact: true }).click();
  await page.reload();
  await page.getByRole("button", { name: "Mostrar primeiros passos", exact: true }).click();
  await page.getByRole("region", { name: "Primeiros passos", exact: true }).waitFor();
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    true,
  );
  if (process.env.INSTAGRAM_BROWSER_SCREENSHOTS)
    await page.screenshot({
      path: resolve(process.env.INSTAGRAM_BROWSER_SCREENSHOTS, "primeiros-passos-mobile.png"),
      fullPage: true,
    });
  await page.getByRole("button", { name: "Cadastrar app Meta", exact: true }).click();
  const setupGuide = page.getByRole("region", { name: "Guia de configuração do Meta" });
  await setupGuide.getByRole("heading", { name: "Crie o app na Meta" }).waitFor();
  assert.equal(
    await setupGuide
      .getByRole("link", { name: "Abrir developers.facebook.com" })
      .getAttribute("href"),
    "https://developers.facebook.com/apps/",
  );
  const firstImage = setupGuide.getByRole("img", { name: /Tela Criar um app/ });
  await firstImage.evaluate((image) => image.decode());
  assert.equal(
    await firstImage.locator("xpath=ancestor::a[1]").getAttribute("href"),
    "/tutorial-meta/meta-01-criar-app.webp",
  );
  if (process.env.INSTAGRAM_BROWSER_SCREENSHOTS)
    await page.screenshot({
      path: resolve(process.env.INSTAGRAM_BROWSER_SCREENSHOTS, "cadastro-meta-mobile.png"),
      fullPage: true,
    });
  assert.equal(
    await setupGuide.getByRole("button", { name: "Voltar", exact: true }).isDisabled(),
    true,
  );
  await setupGuide.getByRole("button", { name: "Próximo", exact: true }).click();
  await setupGuide.getByRole("heading", { name: "Escolha o caso de uso e crie o app" }).waitFor();
  await setupGuide.getByRole("button", { name: "Voltar", exact: true }).click();
  await setupGuide.getByRole("heading", { name: "Crie o app na Meta" }).waitFor();
  for (let step = 2; step <= 7; step += 1) {
    await setupGuide.getByRole("button", { name: new RegExp(`Etapa ${step} de 7`) }).click();
    const images = await setupGuide.getByRole("img").all();
    assert.ok(images.length > 0, `Etapa ${step} sem captura`);
    await Promise.all(images.map((image) => image.evaluate((asset) => asset.decode())));
  }
  await setupGuide.getByRole("button", { name: /Etapa 5 de 7/ }).click();
  await setupGuide.getByText(web + "/api/instagram/oauth/callback", { exact: true }).waitFor();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: web });
  await setupGuide.getByRole("button", { name: "Copiar endereço", exact: true }).click();
  await setupGuide.getByText("Endereço copiado.", { exact: true }).waitFor();
  assert.equal(
    await page.evaluate(() => navigator.clipboard.readText()),
    web + "/api/instagram/oauth/callback",
  );
  await setupGuide.getByRole("button", { name: /Etapa 7 de 7/ }).click();
  assert.equal(await setupGuide.getByRole("button", { name: "Próximo", exact: true }).count(), 0);
  assert.equal(await page.getByRole("form", { name: "Cadastro do app Meta" }).count(), 0);
  await setupGuide.getByRole("button", { name: "Ir para o cadastro", exact: true }).click();
  await page.getByRole("form", { name: "Cadastro do app Meta" }).waitFor();
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    true,
  );
  await page.getByRole("button", { name: "Voltar à visão geral", exact: true }).click();
  await page.getByRole("button", { name: "Cadastrar app Meta", exact: true }).click();
  await setupGuide.getByRole("heading", { name: "Copie as três credenciais do seu app" }).waitFor();
  await page.locator('input[name="appId"]').fill(customerApp);
  await page.locator('input[name="configId"]').fill(customerConfig);
  await page.locator('input[name="appSecret"]').fill("4".repeat(32));
  await page.getByRole("button", { name: "Validar e salvar app" }).click();
  await page
    .getByRole("alert")
    .filter({ hasText: /Meta não aceitou/ })
    .waitFor();
  assert.equal(appRow, null);
  assert.equal(
    await setupGuide.getByRole("button", { name: /Etapa 6 de 7/ }).getAttribute("aria-current"),
    "step",
  );
  await page.locator('input[name="appSecret"]').fill(customerSecret);
  await page.getByRole("button", { name: "Validar e salvar app" }).click();
  await page.getByRole("button", { name: "Conectar a primeira conta", exact: true }).click();
  await page.getByRole("region", { name: "Passo a passo por conta" }).waitFor();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.getByRole("button", { name: "Visão geral", exact: true }).click();
  const firstSteps = page.getByRole("region", { name: "Primeiros passos" });
  await firstSteps.getByRole("button", { name: "Conectar Instagram" }).waitFor();
  assert.equal(await firstSteps.getByRole("progressbar").getAttribute("value"), "1");
  assert.equal(
    await page.getByRole("region", { name: "Biblioteca exclusiva de Stories" }).count(),
    0,
  );
  assert.equal(await page.locator('input[name="appSecret"]').count(), 0);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await firstSteps.getByRole("button", { name: "Conectar Instagram" }).click();
  const newLogin = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Conectar Instagram", exact: true }).click();
  const freshPopup = await newLogin;
  await freshPopup.waitForURL("https://www.facebook.com/**");
  const auth = new URL(freshPopup.url());
  assert.equal(auth.searchParams.get("client_id"), customerApp);
  assert.equal(auth.searchParams.get("config_id"), customerConfig);
  assert.ok(!auth.href.includes(customerSecret));
  const cb = new URL(auth.searchParams.get("redirect_uri"));
  cb.searchParams.set("state", auth.searchParams.get("state"));
  cb.searchParams.set("code", "authorized-fixture");
  await freshPopup.goto(cb.href).catch((error) => {
    if (!/closed/i.test(error.message)) throw error;
  });
  await page
    .getByRole("status")
    .filter({ hasText: /@cliente_fixture conectada/ })
    .waitFor();
  await page.getByRole("heading", { name: "Instagram conectado", exact: true }).waitFor();
  await page.goto(web + "/automacao-instagram");
  await page.getByRole("button", { name: "Abrir conta @cliente_fixture" }).waitFor();
  assert.equal(await firstSteps.getByRole("progressbar").getAttribute("value"), "2");
  assert.deepEqual(errors, []);
  const googlePage = await browser.newPage();
  await googlePage.context().route(apiUrl + "/auth/v1/authorize?**", (route) => {
    const query = new URL(route.request().url()).searchParams;
    assert.equal(query.get("provider"), "google");
    assert.equal(query.get("code_challenge_method"), "s256");
    assert.match(query.get("code_challenge") ?? "", /^[a-zA-Z0-9_-]{43}$/);
    const destination = new URL(query.get("redirect_to"));
    assert.equal(destination.origin, web);
    assert.equal(destination.pathname, "/");

    destination.searchParams.set("code", "google-fixture-code");
    return route.fulfill({ status: 302, headers: { location: destination.href } });
  });
  await googlePage.goto(web);
  await googlePage.waitForFunction(() =>
    [...document.querySelectorAll("button")].some(
      (button) =>
        button.getAttribute("aria-label") === "Continuar com Google" &&
        button.textContent.includes("Recomendado") &&
        Object.keys(button).some((key) => key.startsWith("__reactProps")),
    ),
  );
  await googlePage.getByRole("button", { name: "Continuar com Google", exact: true }).click();
  await googlePage
    .getByRole("heading", { level: 1, name: /^(Bom dia|Boa tarde|Boa noite)(?:, .+)?!$/ })
    .waitFor();
  await googlePage.goto(web + "/automacao-instagram?tab=nova-conta");
  await googlePage.getByRole("region", { name: "Passo a passo por conta" }).waitFor();
  assert.equal(googleCodeExchanged, true);
  await googlePage.close();

  const visitor = await browser.newPage({ viewport: { width: 390, height: 844 } });

  await visitor.goto(web);
  const landing = visitor.locator(".organic-landing");
  const headline = landing.getByRole("heading", {
    name: "sua operação digital em um só lugar",
    exact: true,
  });
  const comparison = visitor.locator("#frentes");
  const access = visitor.locator("#acesso");
  await headline.waitFor();
  await visitor.waitForFunction(
    () => document.querySelector("button.saas-button-primary[type=submit]")?.disabled === false,
  );
  assert.equal(await visitor.getByRole("button", { name: "Continuar com Google" }).count(), 1);
  assert.equal(await comparison.locator(".operation-card").count(), 11);
  assert.equal(await comparison.locator(".operation-card-link img").count(), 10);
  const logoCards = comparison.locator(".operation-primary");
  await logoCards.getByRole("link", { name: "ScaleReels", exact: true }).waitFor();
  await logoCards.getByRole("link", { name: "Metricool", exact: true }).waitFor();
  for (const name of ["AttriOn", "mLabs", "PostBot"]) {
    assert.equal(await comparison.getByRole("link", { name, exact: true }).count(), 0);
  }
  assert.equal(await landing.getByRole("dialog").count(), 0);

  for (const width of [320, 390, 768, 1024, 1440]) {
    await visitor.setViewportSize({ width, height: 900 });
    await visitor.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    assert.ok(await visitor.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (process.env.UI_TEST_SCREENSHOTS && [390, 1440].includes(width)) {
      await visitor.screenshot({
        path: resolve(process.env.UI_TEST_SCREENSHOTS, `mousefy-landing-${width}.png`),
        fullPage: true,
      });
    }
  }
  const demo = landing.locator(".mousefy-demo");
  await demo.getByText("R$ 238,00").waitFor();
  await demo.getByRole("button", { name: "Fila de Reels" }).click();
  await demo.getByRole("list", { name: "Publicações por conta" }).waitFor();
  assert.equal(await demo.getByRole("listitem").count(), 3);
  await landing.getByText("O Automatic Post publica Stories sozinho?", { exact: true }).click();
  await landing
    .locator("#faq")
    .getByText(/publique manualmente/)
    .waitFor();
  await visitor.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(
    await landing
      .locator(".animate-marquee")
      .evaluate((element) => getComputedStyle(element).animationName),
    "none",
  );

  await landing.getByRole("banner").getByRole("link", { name: "Criar conta", exact: true }).click();
  await visitor.waitForFunction(() => location.hash === "#acesso");
  await landing
    .locator("#acesso")
    .getByRole("button", { name: "Criar conta", exact: true })
    .click();
  await visitor.getByLabel("Nome", { exact: true }).fill("Lead de Teste");
  await visitor.getByLabel("E-mail", { exact: true }).fill("new-lead@example.test");
  await visitor.getByLabel("Senha", { exact: true }).fill("fixture-password-only");
  await visitor.getByRole("button", { name: "Criar minha conta", exact: true }).click();
  await visitor
    .getByText(/Verifique seu e-mail para confirmar/)
    .or(visitor.getByRole("alert"))
    .waitFor();
  assert.equal(
    await visitor.getByRole("alert").count(),
    0,
    await visitor.getByRole("alert").allTextContents(),
  );
  assert.equal(newLeadSignedUp, true);
  await visitor.getByRole("button", { name: "Link por e-mail", exact: true }).click();
  await visitor.getByLabel("E-mail", { exact: true }).fill("new-lead@example.test");
  await visitor.getByRole("button", { name: "Enviar link de acesso", exact: true }).click();
  await visitor.getByText(/Enviamos um link de acesso/).waitFor();
  assert.equal(emailLinkSent, true);
  await visitor.goto(web + "/automacao-instagram");
  await visitor.getByRole("heading", { name: "Entre para usar o Mousefy" }).waitFor();
  await visitor.goto(web + "/#acesso");
  const loginForm = visitor.locator("#acesso .access-form-panel");
  await loginForm.getByRole("button", { name: "Entrar", exact: true }).click();
  await loginForm.getByLabel("E-mail", { exact: true }).fill("fixture@example.test");
  await loginForm.getByLabel("Senha", { exact: true }).fill("fixture-password-only");
  await loginForm.locator("form").getByRole("button", { name: "Entrar", exact: true }).click();
  await visitor
    .getByRole("heading", { level: 1, name: /^(Bom dia|Boa tarde|Boa noite)(?:, .+)?!$/ })
    .waitFor();
  await visitor.close();

  platformStatus = "pending";
  await page.goto(web + "/aprovacoes");
  await page.getByRole("heading", { name: "Área da administração" }).waitFor();
  assert.equal(await page.getByRole("heading", { name: "Aprovações e convites" }).count(), 0);
  await page.goto(web + "/convite#" + fixtureInvite);
  await page.getByRole("button", { name: "Iniciar meus 15 minutos" }).click();
  const toolsLink = page.getByRole("link", { name: "Ver todas as ferramentas", exact: true });
  await toolsLink.waitFor();
  assert.equal(new URL(page.url()).pathname, "/painel");
  await toolsLink.click();
  await page.getByRole("heading", { name: "Ferramentas" }).waitFor();
  const overview = page.locator(".workspace-overview");
  const overviewLinks = await overview
    .getByRole("link", { name: /^Abrir / })
    .evaluateAll((links) => links.map((link) => link.getAttribute("href")));
  for (const href of [
    "/automacao-instagram",
    "/gerar-preview",
    "/limpar-metadados",
    "/otimizar-criativos",
  ])
    assert.ok(overviewLinks.includes(href));
  await page.getByRole("link", { name: "Automatic Post", exact: true }).waitFor();
  await page.getByText("Modo de visita", { exact: true }).waitFor();

  platformStatus = "admin";
  platformExpiry = null;
  await page.goto(web + "/painel");
  await page
    .getByRole("heading", { level: 1, name: /^(Bom dia|Boa tarde|Boa noite)(?:, .+)?!$/ })
    .waitFor();
  const publishingCard = overview.getByRole("article", { name: "Automatic Post · Instagram" });
  assert.equal(await publishingCard.count(), 0);
  await toolsLink.click();
  await publishingCard.waitFor();
  assert.equal(
    await publishingCard
      .getByRole("link", { name: "Abrir Automatic Post · Instagram" })
      .getAttribute("href"),
    "/automacao-instagram",
  );
  assert.equal(await page.getByRole("button", { name: "Gerar link de 15 minutos" }).count(), 0);
  assert.equal(
    await page
      .locator(".app-workspace")
      .evaluate((element) => getComputedStyle(element).getPropertyValue("--background").trim()),
    "#0c0f14",
  );
  await page.getByRole("link", { name: "Aprovações e convites", exact: true }).click();
  await page.getByRole("heading", { name: "Aprovações e convites", exact: true }).waitFor();
  await page.getByText("Lead Fixture", { exact: true }).waitFor();
  const inviteCard = page.getByRole("region", { name: "Convites de 15 minutos" });
  await inviteCard.getByLabel("E-mail do convidado").fill("invite@example.test");
  await inviteCard.getByRole("button", { name: "Gerar link de 15 minutos" }).click();
  const link = await inviteCard.getByLabel("Link do convite").inputValue();
  assert.equal(link, web + "/convite#" + fixtureInvite);
  assert.equal(new URL(page.url()).pathname, "/aprovacoes");
  assert.equal(createdInvite, true);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: web });
  await inviteCard.getByRole("button", { name: "Copiar link" }).click();
  await inviteCard.getByText("Link copiado.", { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), link);
  await page.getByRole("button", { name: "Aprovar", exact: true }).click();
  await page.getByText("Cadastro aprovado.", { exact: true }).waitFor();
  assert.equal(leadDecision, "approved");
  await page.getByLabel("Mostrar").selectOption("approved");
  await page.getByText("Lead Fixture", { exact: true }).waitFor();
  if (process.env.INSTAGRAM_BROWSER_SCREENSHOTS) {
    await page.screenshot({
      path: resolve(process.env.INSTAGRAM_BROWSER_SCREENSHOTS, "aprovacoes-desktop.png"),
    });
  }
  assert.deepEqual(errors, []);
  console.log(
    "PASS: signup, password, email link, Google PKCE, access gates, trial expiry, admin invite, Instagram OAuth, library and scheduling; fixtures only",
  );
  }
} catch (e) {
  if ((process.env.MOUSEFY_STORIES_EXISTING || multipleAccountsSmoke) && browser) {
    const failedPage = browser.contexts()[0]?.pages()[0];
    console.error((await failedPage?.locator("body").innerText())?.slice(-1300));
  }
  console.error(e.stack || e.message);
  console.error("API calls:", [...new Set(calls)].join(","));
  console.error(output.slice(-6500));
  process.exitCode = 1;
} finally {
  releaseInitialAccounts();
  await browser?.close();
  vite.kill();
  api.closeAllConnections();
  await new Promise((r) => api.close(r));
}
