import assert from "node:assert/strict";
import test from "node:test";
import {
  adsAuthorizationUrl,
  exchangeMetaAdsGrant,
  listMetaAdAccounts,
  MetaAdsProviderError,
  readMetaAdSpend,
  sealMetaAdsToken,
  openMetaAdsToken,
} from "../src/lib/tracking/meta-ads.ts";

const config = {
  appId: "123",
  secret: "test-only-secret",
  version: "v27.0",
  redirect: "https://loja.example/api/vendas/ads/meta/callback",
};

test("starts a separate session requesting read-only Marketing API access", () => {
  const result = adsAuthorizationUrl(config, "nonce");
  assert.equal(result.origin, "https://www.facebook.com");
  assert.equal(result.searchParams.get("scope"), "ads_read");
  assert.equal(result.searchParams.get("redirect_uri"), config.redirect);
  assert.equal(result.searchParams.get("state"), "nonce");
});

test("exchanges the code and verifies that the token belongs to the app and has ads_read", async () => {
  const calls = [];
  const provider = async (url, init) => {
    calls.push([url, new Headers(init?.headers)]);
    assert.equal(url.origin, "https://graph.facebook.com");
    if (url.searchParams.has("code")) return Response.json({ access_token: "short" });
    if (url.searchParams.has("fb_exchange_token")) return Response.json({ access_token: "long" });
    return Response.json({
      data: { app_id: "123", is_valid: true, expires_at: 2000000000, scopes: ["ads_read"] },
    });
  };
  assert.deepEqual(await exchangeMetaAdsGrant(config, "code", provider, 1000), {
    token: "long",
    expiresAt: "2033-05-18T03:33:20.000Z",
  });
  assert.equal(calls[1][0].searchParams.get("fb_exchange_token"), "short");
  assert.equal(calls[2][1].get("authorization"), "Bearer 123|test-only-secret");
  await assert.rejects(
    exchangeMetaAdsGrant(
      config,
      "code",
      async (url) =>
        url.pathname.endsWith("debug_token")
          ? Response.json({
              data: { app_id: "123", is_valid: true, scopes: [], expires_at: 2000000000 },
            })
          : Response.json({ access_token: "token" }),
      1000,
    ),
    { message: "permission" },
  );
});

test("paginates accounts by cursor without following an untrusted next URL", async () => {
  const provider = async (url, init) => {
    assert.equal(url.origin, "https://graph.facebook.com");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer token");
    assert.equal(url.searchParams.has("access_token"), false);
    const account = (n) => ({
      id: "act_" + n,
      name: "Conta " + n,
      currency: "BRL",
      timezone_name: "America/Sao_Paulo",
      account_status: 1,
    });
    return Response.json(
      url.searchParams.has("after")
        ? { data: [account(2)] }
        : {
            data: [account(1)],
            paging: { next: "https://another.example/", cursors: { after: "cursor" } },
          },
    );
  };
  assert.deepEqual(
    (await listMetaAdAccounts(config, "token", provider)).map((item) => item.id),
    ["act_1", "act_2"],
  );
});

test("retains only operation and numeric Meta error metadata for OAuth diagnosis", async () => {
  await assert.rejects(
    exchangeMetaAdsGrant(config, "private-grant", async () =>
      Response.json(
        { error: { code: 100, error_subcode: 36008, message: "private provider details" } },
        { status: 400 },
      ),
    ),
    (error) => {
      assert.ok(error instanceof MetaAdsProviderError);
      assert.equal(error.message, "unavailable");
      assert.equal(error.operation, "exchange_code");
      assert.equal(error.httpStatus, 400);
      assert.equal(error.providerCode, 100);
      assert.equal(error.providerSubcode, 36008);
      assert.doesNotMatch(JSON.stringify(error), /private|test-only-secret/);
      return true;
    },
  );
});

test("uses the earliest valid Meta expiry even when the absolute token expiry is absent", async () => {
  const now = 1000;
  const grant = (data, lifetime) =>
    exchangeMetaAdsGrant(
      config,
      "code",
      async (url) =>
        url.pathname.endsWith("debug_token")
          ? Response.json({
              data: { ...data, app_id: "123", is_valid: true, scopes: ["ads_read"] },
            })
          : Response.json({ access_token: "token", expires_in: lifetime }),
      now,
    );
  assert.equal(
    (await grant({ expires_at: 0, data_access_expires_at: 100 }, 200)).expiresAt,
    new Date(100_000).toISOString(),
  );
  assert.equal((await grant({}, 200)).expiresAt, new Date(201_000).toISOString());
  assert.equal((await grant({})).expiresAt, new Date(now + 3_600_000).toISOString());
  await assert.rejects(grant({ data_access_expires_at: 1 }, 200), { message: "expired" });
});

test("converts spend and distinguishes missing insights from an error", async () => {
  const period = { since: "2026-11-17", until: "2026-11-23" };
  const provider = async (url) => {
    assert.equal(url.pathname, "/v27.0/act_1/insights");
    assert.deepEqual(JSON.parse(url.searchParams.get("time_range")), period);
    return Response.json({ data: [{ spend: "12.30", impressions: "500", clicks: "40" }] });
  };
  assert.deepEqual(await readMetaAdSpend(config, "token", "act_1", period, provider), {
    spend: 12.3,
    impressions: 500,
    clicks: 40,
  });
  assert.equal(
    await readMetaAdSpend(config, "token", "act_1", period, async () =>
      Response.json({ data: [] }),
    ),
    null,
  );
  await assert.rejects(
    readMetaAdSpend(config, "token", "act_1", period, async () =>
      Response.json({ error: { code: 190, message: "never show" } }, { status: 400 }),
    ),
    { message: "expired" },
  );
  await assert.rejects(
    readMetaAdSpend(config, "token", "act_1", period, async () =>
      Response.json({ data: [{ spend: "bad", impressions: "0", clicks: "0" }] }),
    ),
    { message: "unavailable" },
  );
});

test("seals credentials so they cannot be transferred between owners", () => {
  const key = Buffer.alloc(32, 4);
  const value = sealMetaAdsToken("raw-token", key, "owner-1:123");
  assert.notEqual(value, "raw-token");
  assert.equal(openMetaAdsToken(value, key, "owner-1:123"), "raw-token");
  assert.throws(() => openMetaAdsToken(value, key, "owner-2:123"));
});

test("uses permissions from the business login configuration when present", () => {
  const url = adsAuthorizationUrl({ ...config, configId: "789", includePages: true }, "nonce");
  assert.equal(url.searchParams.get("config_id"), "789");
  assert.equal(url.searchParams.get("scope"), null);
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(url.searchParams.get("override_default_response_type"), "true");
});

test("requests Page listing only when the legacy login explicitly enables it", () => {
  const url = adsAuthorizationUrl({ ...config, includePages: true }, "nonce");
  assert.equal(url.searchParams.get("scope"), "ads_read,pages_show_list");
  assert.equal(url.searchParams.get("config_id"), null);
});

test("requests additional Page Insights permissions only when explicitly enabled", () => {
  const url = adsAuthorizationUrl({ ...config, includePageInsights: true }, "nonce");
  assert.equal(
    url.searchParams.get("scope"),
    "ads_read,pages_show_list,read_insights,pages_read_engagement",
  );
});

test("returns the owning business only for accounts that supply it", async () => {
  const basic = {
    id: "act_1",
    name: "Conta",
    currency: "BRL",
    timezone_name: "America/Sao_Paulo",
    account_status: 1,
  };
  const provider = async (url) => {
    assert.match(url.searchParams.get("fields"), /business\{id,name\}/);
    return Response.json({
      data: [basic, { ...basic, id: "act_2", business: { id: "12", name: "Empresa" } }],
    });
  };
  const accounts = await listMetaAdAccounts(config, "token", provider);
  assert.deepEqual(accounts[0], {
    id: "act_1",
    name: "Conta",
    currency: "BRL",
    timezone: "America/Sao_Paulo",
    active: true,
  });
  assert.deepEqual(accounts[1].business, { id: "12", name: "Empresa" });
});

test("keeps the account list available when Meta denies access to business details", async () => {
  const provider = async (url) => {
    if (url.searchParams.get("fields").includes("business")) {
      return Response.json({ error: { code: 200 } }, { status: 403 });
    }
    return Response.json({
      data: [
        {
          id: "act_1",
          name: "Conta",
          currency: "BRL",
          timezone_name: "America/Sao_Paulo",
          account_status: 1,
        },
      ],
    });
  };
  assert.deepEqual(await listMetaAdAccounts(config, "token", provider), [
    {
      id: "act_1",
      name: "Conta",
      currency: "BRL",
      timezone: "America/Sao_Paulo",
      active: true,
    },
  ]);
});

test("returns effective delivery status, hierarchy, and date-range ad metrics", async () => {
  const { listMetaHubObjects } = await import("../src/lib/tracking/meta-ads.ts");
  const period = { since: "2026-11-01", until: "2026-11-30" };
  const requests = [];
  const provider = async (url, init) => {
    requests.push(url);
    assert.equal(url.origin, "https://graph.facebook.com");
    assert.equal(url.searchParams.has("access_token"), false);
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer token");
    if (url.pathname === "/v27.0/34") {
      assert.equal(url.searchParams.get("fields"), "account_id,campaign_id");
      return Response.json({ id: "34", account_id: "1", campaign_id: "12" });
    }
    assert.equal(url.pathname, "/v27.0/34/ads");
    assert.match(
      url.searchParams.get("fields"),
      /insights\.time_range\(\{"since":"2026-11-01","until":"2026-11-30"\}\)\{spend,impressions,clicks,actions,action_values,inline_link_clicks,reach,frequency,cpm,cpc,ctr,purchase_roas\}/,
    );
    if (url.searchParams.get("after") === "cursor") return Response.json({ data: [] });
    return Response.json({
      data: [
        {
          id: "56",
          name: "Anúncio",
          status: "ACTIVE",
          effective_status: "CAMPAIGN_PAUSED",
          campaign_id: "12",
          adset_id: "34",
          insights: { data: [{ spend: "10.30", impressions: "500", clicks: "3" }] },
        },
      ],
      paging: { next: "https://untrusted.example/traversal", cursors: { after: "cursor" } },
    });
  };
  const options = { campaignId: "12", adSetId: "34" };
  assert.deepEqual(
    await listMetaHubObjects(config, "token", "act_1", "ads", period, options, provider),
    {
      items: [
        {
          id: "56",
          name: "Anúncio",
          status: "CAMPAIGN_PAUSED",
          campaignId: "12",
          adSetId: "34",
          metrics: { spend: 10.3, impressions: 500, clicks: 3 },
        },
      ],
      nextCursor: "cursor",
    },
  );
  assert.deepEqual(
    await listMetaHubObjects(
      config,
      "token",
      "act_1",
      "ads",
      period,
      { ...options, after: "cursor" },
      provider,
    ),
    {
      items: [],
      nextCursor: null,
    },
  );
  assert.equal(requests.length, 4);
});

test("denies a hierarchy filter outside the selected ad account", async () => {
  const { listMetaHubObjects } = await import("../src/lib/tracking/meta-ads.ts");
  const period = { since: "2026-11-01", until: "2026-11-30" };
  const provider = async (url) => {
    assert.equal(url.pathname, "/v27.0/88");
    assert.equal(url.searchParams.get("fields"), "account_id");
    return Response.json({ id: "88", account_id: "2" });
  };
  await assert.rejects(
    listMetaHubObjects(config, "token", "act_1", "adsets", period, { campaignId: "88" }, provider),
    { message: "permission" },
  );
});

test("lists campaigns and ad sets with unavailable insights represented as null", async () => {
  const { listMetaHubObjects } = await import("../src/lib/tracking/meta-ads.ts");
  const period = { since: "2026-11-01", until: "2026-11-30" };
  for (const [kind, parent] of [
    ["campaigns", {}],
    ["adsets", { campaignId: "88" }],
  ]) {
    const provider = async (url) => {
      assert.equal(url.pathname, "/v27.0/act_1/" + kind);
      return Response.json({
        data: [
          { id: "77", name: "Grupo", effective_status: "PAUSED", campaign_id: parent.campaignId },
        ],
      });
    };
    assert.deepEqual(
      await listMetaHubObjects(config, "token", "act_1", kind, period, {}, provider),
      {
        items: [{ id: "77", name: "Grupo", status: "PAUSED", metrics: null, ...parent }],
        nextCursor: null,
      },
    );
  }
});

test("rejects invalid hub paths and date expansions before requesting Meta", async () => {
  const { listMetaHubObjects } = await import("../src/lib/tracking/meta-ads.ts");
  const period = { since: "2026-11-01", until: "2026-11-30" };
  const provider = async () => assert.fail("An invalid query contacted Meta");
  await assert.rejects(
    listMetaHubObjects(config, "token", "act_1/../me", "ads", period, {}, provider),
    { message: "permission" },
  );
  await assert.rejects(
    listMetaHubObjects(config, "token", "act_1", "../me", period, {}, provider),
    { message: "permission" },
  );
  await assert.rejects(
    listMetaHubObjects(
      config,
      "token",
      "act_1",
      "ads",
      { ...period, since: "2026-11-31" },
      {},
      provider,
    ),
    { message: "permission" },
  );
});

test("lists managed pages by cursor without requesting or returning page tokens", async () => {
  const { listMetaHubPages } = await import("../src/lib/tracking/meta-ads.ts");
  const provider = async (url) => {
    assert.equal(url.origin + url.pathname, "https://graph.facebook.com/v27.0/me/accounts");
    assert.equal(url.searchParams.get("fields"), "id,name");
    if (url.searchParams.get("after") === "cursor") {
      return Response.json({ data: [{ id: "45", name: "Segunda página" }] });
    }
    return Response.json({
      data: [{ id: "23", name: "Página", access_token: "never expose" }],
      paging: { next: "https://untrusted.example/", cursors: { after: "cursor" } },
    });
  };
  assert.deepEqual(await listMetaHubPages(config, "token", provider), [
    { id: "23", name: "Página" },
    { id: "45", name: "Segunda página" },
  ]);
});

test("returns the most recent seven-day engagement while preserving pages with unavailable insights", async () => {
  const { listMetaHubPages } = await import("../src/lib/tracking/meta-ads.ts");
  const paths = [];
  const provider = async (url, init) => {
    paths.push(url.pathname);
    const authorization = new Headers(init?.headers).get("authorization");
    assert.equal(url.origin, "https://graph.facebook.com");
    assert.equal(url.searchParams.has("access_token"), false);
    if (url.pathname.endsWith("/me/accounts")) {
      assert.equal(authorization, "Bearer user-token");
      assert.equal(url.searchParams.get("fields"), "id,name,access_token,tasks");
      return Response.json({
        data: [
          { id: "12", name: "Página A", access_token: "page-token", tasks: ["ANALYZE"] },
          { id: "23", name: "Página B", access_token: "limited-token", tasks: ["ANALYZE"] },
          { id: "34", name: "Página C", access_token: "other-token", tasks: ["ADVERTISE"] },
        ],
      });
    }
    assert.equal(url.searchParams.get("metric"), "page_post_engagements");
    assert.equal(url.searchParams.get("period"), "week");
    if (url.pathname === "/v27.0/23/insights") {
      assert.equal(authorization, "Bearer limited-token");
      return Response.json({ error: { code: 200 } }, { status: 403 });
    }
    assert.equal(url.pathname, "/v27.0/12/insights");
    assert.equal(authorization, "Bearer page-token");
    return Response.json({
      data: [
        {
          name: "page_post_engagements",
          period: "week",
          values: [
            { end_time: "2026-11-30T08:00:00+0000", value: 0 },
            { end_time: "2026-11-29T08:00:00+0000", value: 25 },
          ],
        },
      ],
    });
  };
  const pages = await listMetaHubPages(
    { ...config, includePageInsights: true },
    "user-token",
    provider,
  );
  assert.deepEqual(pages, [
    { id: "12", name: "Página A", engagement7d: 0 },
    { id: "23", name: "Página B" },
    { id: "34", name: "Página C" },
  ]);
  assert.deepEqual(paths, ["/v27.0/me/accounts", "/v27.0/12/insights", "/v27.0/23/insights"]);
});

test("lists Pages when the connection only has permission to list them", async () => {
  const { listMetaHubPages } = await import("../src/lib/tracking/meta-ads.ts");
  const fields = [];
  const provider = async (url) => {
    assert.equal(url.pathname, "/v27.0/me/accounts");
    fields.push(url.searchParams.get("fields"));
    if (fields.at(-1).includes("access_token")) {
      return Response.json({ error: { code: 200 } }, { status: 403 });
    }
    return Response.json({ data: [{ id: "12", name: "Página A" }] });
  };
  assert.deepEqual(
    await listMetaHubPages({ ...config, includePageInsights: true }, "user-token", provider),
    [{ id: "12", name: "Página A" }],
  );
  assert.deepEqual(fields, ["id,name,access_token,tasks", "id,name"]);
});

test("reads the connected app-scoped Meta user without collecting additional profile data", async () => {
  const { readMetaHubProfile } = await import("../src/lib/tracking/meta-ads.ts");
  const provider = async (url) => {
    assert.equal(url.pathname, "/v27.0/me");
    assert.equal(url.searchParams.get("fields"), "id,name");
    return Response.json({ id: "23", name: "Pessoa", email: "never expose" });
  };
  assert.deepEqual(await readMetaHubProfile(config, "token", provider), {
    id: "23",
    name: "Pessoa",
  });
});
test("os anúncios de uma campanha incluem anúncios de conjuntos diferentes", async () => {
  const { listMetaHubObjects } = await import("../src/lib/tracking/meta-ads.ts");
  const provider = async (url) => {
    if (url.pathname === "/v27.0/12") return Response.json({ account_id: "1" });
    assert.equal(url.pathname, "/v27.0/12/ads");
    if (url.searchParams.get("after") === "more")
      return Response.json({
        data: [{ id: "42", name: "Anúncio B", campaign_id: "12", adset_id: "32" }],
      });
    return Response.json({
      data: [{ id: "41", name: "Anúncio A", campaign_id: "12", adset_id: "31" }],
      paging: {
        next: "https://graph.facebook.com/v27.0/12/ads?after=more",
        cursors: { after: "more" },
      },
    });
  };
  const period = { since: "2026-11-29", until: "2026-11-30" };
  const first = await listMetaHubObjects(
    config,
    "token",
    "act_1",
    "ads",
    period,
    { campaignId: "12" },
    provider,
  );
  const second = await listMetaHubObjects(
    config,
    "token",
    "act_1",
    "ads",
    period,
    { campaignId: "12", after: first.nextCursor },
    provider,
  );
  assert.deepEqual(
    [...first.items, ...second.items].map(({ adSetId }) => adSetId),
    ["31", "32"],
  );
});
test("lê compras da Meta sem somar categorias de conversão sobrepostas", async () => {
  const { listMetaHubObjects } = await import("../src/lib/tracking/meta-ads.ts");
  const provider = async () =>
    Response.json({
      data: [
        {
          id: "42",
          name: "Campanha da Meta",
          status: "ACTIVE",
          insights: {
            data: [
              {
                spend: "20.00",
                impressions: "100",
                clicks: "10",
                actions: [
                  { action_type: "omni_purchase", value: "2" },
                  { action_type: "purchase", value: "2" },
                ],
                action_values: [
                  { action_type: "omni_purchase", value: "75.50" },
                  { action_type: "purchase", value: "75.50" },
                ],
              },
            ],
          },
        },
      ],
    });
  const { items } = await listMetaHubObjects(
    config,
    "token",
    "act_1",
    "campaigns",
    {
      since: "2026-11-29",
      until: "2026-11-30",
    },
    {},
    provider,
  );
  assert.equal(items[0].name, "Campanha da Meta");
  assert.deepEqual(items[0].conversions, { purchases: 2, purchaseValue: 75.5 });
});

test("preserva gasto parcial e separa checkout de compra nas métricas do Hub", async () => {
  const { listMetaHubObjects } = await import("../src/lib/tracking/meta-ads.ts");
  const provider = async (url) => {
    const fields = url.searchParams.get("fields");
    assert.match(fields, /inline_link_clicks/);
    assert.match(fields, /purchase_roas/);
    return Response.json({
      data: [
        {
          id: "42",
          name: "Campanha",
          status: "ACTIVE",
          insights: {
            data: [
              {
                spend: "40.00",
                inline_link_clicks: "0",
                impressions: "1000",
                reach: "900",
                frequency: "1.11",
                cpm: "40",
                ctr: "1.1",
                cpc: "3.64",
                actions: [
                  { action_type: "omni_initiated_checkout", value: "4" },
                  { action_type: "initiate_checkout", value: "4" },
                ],
                purchase_roas: [{ action_type: "omni_purchase", value: "3.1" }],
              },
            ],
          },
        },
      ],
    });
  };
  const { items } = await listMetaHubObjects(
    config,
    "token",
    "act_1",
    "campaigns",
    {
      since: "2026-11-29",
      until: "2026-11-30",
    },
    {},
    provider,
  );
  assert.equal(items[0].metrics.spend, 40);
  assert.equal(items[0].metrics.clicks, null);
  assert.equal(items[0].metrics.linkClicks, 0);
  assert.equal(items[0].metrics.cpm, 40);
  assert.equal(items[0].metrics.ctr, 1.1);
  assert.equal(items[0].metrics.cpc, 3.64);
  assert.equal(items[0].metrics.reach, 900);
  assert.equal(items[0].metrics.frequency, 1.11);
  assert.deepEqual(items[0].conversions, {
    purchases: null,
    purchaseValue: null,
    checkouts: 4,
    purchaseRoas: 3.1,
  });
});

test("classifica limites e permissões oficiais mesmo com códigos HTTP genéricos", async () => {
  for (const [status, code, reason] of [
    [403, 4, "rate_limit"],
    [400, 299, "permission"],
    [401, undefined, "expired"],
  ]) {
    await assert.rejects(
      readMetaAdSpend(
        config,
        "token",
        "act_1",
        { since: "2026-11-01", until: "2026-11-30" },
        async () => Response.json({ error: { code, message: "private" } }, { status }),
      ),
      { message: reason },
    );
  }
});

test("account insights preserve zero, avoid duplicate aliases and filter a Meta campaign", async () => {
  const row = {
    spend: "49.99",
    impressions: "1000",
    clicks: "42",
    reach: "701",
    frequency: "1.43",
    inline_link_clicks: "22",
    actions: [
      { action_type: "landing_page_view", value: "18" },
      { action_type: "lead", value: "0" },
      { action_type: "omni_add_to_cart", value: "8" },
      { action_type: "add_to_cart", value: "8" },
      { action_type: "omni_initiated_checkout", value: "6" },
      { action_type: "omni_purchase", value: "2" },
      { action_type: "purchase", value: "2" },
    ],
    action_values: [{ action_type: "omni_purchase", value: "120.50" }],
  };
  const range = { since: "2026-12-01", until: "2026-12-02" };
  const output = await readMetaAdSpend(
    config,
    "fake",
    "act_1",
    range,
    async (url) => {
      assert.match(url.searchParams.get("fields"), /actions,action_values/);
      assert.deepEqual(JSON.parse(url.searchParams.get("filtering")), [
        { field: "campaign.id", operator: "IN", value: ["123"] },
      ]);
      return Response.json({ data: [row] });
    },
    "123",
  );
  assert.deepEqual(output, {
    spend: 49.99,
    clicks: 42,
    impressions: 1000,
    reach: 701,
    frequency: 1.43,
    linkClicks: 22,
    views: 18,
    leads: 0,
    cart: 8,
    checkout: 6,
    metaPurchases: 2,
    metaValue: 120.5,
  });
});
