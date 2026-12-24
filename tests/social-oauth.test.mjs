import assert from "node:assert/strict";
import { test } from "node:test";
import {
  exchangeSocialCode,
  refreshSocialGrant,
  socialAuthorizationUrl,
  socialOAuthConfig,
  socialStateHash,
} from "../src/lib/social-oauth-protocol.server.ts";

Object.assign(process.env, {
  YOUTUBE_CLIENT_ID: "test-google-id",
  YOUTUBE_CLIENT_SECRET: "test-google-secret",
  YOUTUBE_CALLBACK_URL: "https://example.com/api/social/youtube/oauth/callback",
  TIKTOK_CLIENT_KEY: "test-tiktok-key",
  TIKTOK_CLIENT_SECRET: "test-tiktok-secret",
  TIKTOK_CALLBACK_URL: "https://example.com/api/social/tiktok/oauth/callback",
  INSTAGRAM_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
});

test("YouTube requests offline upload and channel read with PKCE and no client secret in the URL", () => {
  const config = socialOAuthConfig("youtube");
  const url = new URL(socialAuthorizationUrl(config, "state", "challenge"));
  assert.equal(url.origin, "https://accounts.google.com");
  assert.equal(url.searchParams.get("scope"), config.scopes.join(" "));
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("access_type"), "offline");
  assert.equal(url.searchParams.get("code_challenge"), "challenge");
  assert.equal(url.searchParams.get("state"), "state");
  assert.ok(!url.href.includes(config.clientSecret));
});

test("YouTube exchanges the authorization code, identifies one channel and renews access", async () => {
  const config = socialOAuthConfig("youtube");
  const identity = await exchangeSocialCode(
    config,
    "oauth-code",
    "verifier",
    async (url, options) => {
      if (url === config.token) {
        assert.equal(options.body.get("client_id"), config.clientId);
        assert.equal(options.body.get("client_secret"), config.clientSecret);
        assert.equal(options.body.get("redirect_uri"), config.callbackUrl.href);
        assert.equal(options.body.get("code_verifier"), "verifier");
        return Response.json({
          access_token: "test-token",
          refresh_token: "test-refresh",
          expires_in: 3600,
          scope: config.scopes.join(" "),
        });
      }
      assert.equal(options.headers.Authorization, "Bearer test-token");
      assert.equal(new URL(url).searchParams.get("mine"), "true");
      return Response.json({
        items: [{ id: "UCtest", snippet: { title: "Canal", customUrl: "@canal" } }],
      });
    },
  );
  assert.equal(identity.providerAccountId, "UCtest");
  assert.equal(identity.username, "@canal");
  const renewed = await refreshSocialGrant(config, identity.refreshToken, async (_, options) => {
    assert.equal(options.body.get("grant_type"), "refresh_token");
    assert.equal(options.body.get("refresh_token"), "test-refresh");
    return Response.json({ access_token: "renewed", expires_in: 3600 });
  });
  assert.equal(renewed.accessToken, "renewed");
  await assert.rejects(
    refreshSocialGrant(config, identity.refreshToken, async () =>
      Response.json({ error: "invalid_grant" }, { status: 400 }),
    ),
    { requiresReconnect: true },
  );
});

test("TikTok verifies Direct Post consent and matches the granted Open ID to the profile", async () => {
  const config = socialOAuthConfig("tiktok");
  const url = new URL(socialAuthorizationUrl(config, "state", ""));
  assert.equal(url.searchParams.get("client_key"), config.clientId);
  assert.equal(url.searchParams.get("scope"), "user.info.basic,video.publish");
  const grant = {
    open_id: "open-test",
    access_token: "tiktok-access",
    refresh_token: "tiktok-refresh",
    expires_in: 86400,
    refresh_expires_in: 31536000,
    scope: "user.info.basic,video.publish",
  };
  const request = (openId) => async (url, options) => {
    if (url === config.token) {
      assert.equal(options.body.get("client_key"), config.clientId);
      return Response.json(grant);
    }
    assert.equal(options.headers.Authorization, "Bearer tiktok-access");
    return Response.json({
      error: { code: "ok" },
      data: { user: { open_id: openId, display_name: "Criador" } },
    });
  };
  const identity = await exchangeSocialCode(config, "code", "", request("open-test"));
  assert.equal(identity.displayName, "Criador");
  assert.ok(Date.parse(identity.refreshExpiresAt) > Date.parse(identity.expiresAt));
  await assert.rejects(exchangeSocialCode(config, "code", "", request("different-account")));
  await assert.rejects(
    exchangeSocialCode(config, "code", "", async () =>
      Response.json({ ...grant, scope: "user.info.basic" }),
    ),
    { requiresReconnect: true },
  );
});

test("OAuth state digest depends on both browser secret and returned state", async () => {
  assert.match(await socialStateHash("state.browser-secret"), /^[a-f0-9]{64}$/);
  assert.notEqual(
    await socialStateHash("state.browser-secret"),
    await socialStateHash("state.other-secret"),
  );
});
