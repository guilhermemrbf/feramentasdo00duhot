import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  consent,
  permissions,
  oauthTokens,
  sendAction,
  normalizedEvents,
  challenge,
  signMatches,
  processWebhook,
  profileAndSubscribe,
  subscribe,
  unifiedPermissions,
} from "../src/lib/manychat-meta-core.server.ts";

import { readInstagramUnifiedGrant } from "../src/lib/instagram-unified-login.server.ts";

test("Login Unificado exige mensagens e comentários e usa o Graph da Meta na conta autorizada", async (t) => {
  const selected = "12345";
  const scopes = ["instagram_basic", "instagram_manage_comments"];
  const config = {
    appId: "123",
    appSecret: "fixture",
    callbackUrl: "https://example.com/api/manychat/oauth/callback",
    facebookGraphBaseUrl: "https://graph.facebook.com/v27.0",
  };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url.origin, "https://graph.facebook.com");
    if (url.pathname.endsWith("/access_token")) return Response.json({ access_token: "grant" });
    if (url.pathname.endsWith("/debug_token"))
      return Response.json({ data: { app_id: "123", is_valid: true, expires_at: 0, scopes } });
    if (url.pathname.endsWith("/me")) return Response.json({ client_business_id: "456" });
    assert.equal(options.headers.Authorization, "Bearer grant");
    if (url.pathname.endsWith("/assigned_instagram_accounts"))
      return Response.json({ data: [{ id: selected, username: "fixture" }] });
    if (url.pathname.endsWith("/subscribed_apps")) {
      assert.equal(url.pathname, "/v27.0/" + selected + "/subscribed_apps");
      assert.equal(
        url.searchParams.get("subscribed_fields"),
        "comments,messages,messaging_postbacks",
      );
      return Response.json({ success: true });
    }
    assert.equal(url.pathname, "/v27.0/" + selected + "/messages");
    return Response.json({ message_id: "fixture-id" });
  });
  const authorize = () => readInstagramUnifiedGrant("code", config, "789", unifiedPermissions);
  await assert.rejects(authorize(), /permissions were not granted/);
  scopes.push("instagram_manage_messages");
  const { token, accounts } = await authorize();
  process.env.META_GRAPH_API_VERSION = "v27.0";
  assert.deepEqual(
    accounts.map(({ id }) => id),
    [selected],
  );
  await subscribe(token, selected, "graph.facebook.com");
  assert.equal(
    await sendAction(
      token,
      selected,
      { type: "message", recipient: "456", text: "Oi" },
      undefined,
      "graph.facebook.com",
    ),
    "fixture-id",
  );
});

const config = {
  client_id: "123",
  client_secret: "fixture",
  redirect_uri: "https://example.com/api/manychat/oauth/callback",
};
test("O OAuth do ManyChat só solicita a leitura básica, comentários e mensagens", async (t) => {
  const u = consent("state", config);
  assert.equal(u.hostname, "www.instagram.com");
  assert.equal(u.searchParams.get("state"), "state");
  assert.equal(
    u.searchParams.get("scope"),
    "instagram_business_basic,instagram_business_manage_comments,instagram_business_manage_messages",
  );
  assert.equal(u.searchParams.has("client_secret"), false);
  const mock = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ access_token: "short", permissions: permissions.slice(0, 2) }),
  );
  await assert.rejects(oauthTokens("code", config), { reason: "permissions" });
  assert.equal(mock.mock.callCount(), 1);
  mock.mock.mockImplementation(async (url) =>
    Response.json(
      url.hostname === "api.instagram.com"
        ? { data: [{ access_token: "short", permissions: permissions.join(",") }] }
        : { access_token: "long", expires_in: 5184000 },
    ),
  );
  assert.equal((await oauthTokens("code", config)).access_token, "long");
});

test("Valida a conta profissional antes de inscrever comentários e mensagens", async (t) => {
  process.env.META_GRAPH_API_VERSION = "v27.0";
  const mock = t.mock.method(globalThis, "fetch", async (url) =>
    Response.json(
      url.pathname.endsWith("/me")
        ? { user_id: "12", account_type: "BUSINESS" }
        : { success: true },
    ),
  );
  await assert.rejects(profileAndSubscribe("long", "13"));
  assert.equal(mock.mock.callCount(), 1);
  await profileAndSubscribe("long", "12");
  assert.equal(
    mock.mock.calls[2].arguments[0].searchParams.get("subscribed_fields"),
    "comments,messages,messaging_postbacks",
  );
});

const msg = {
  sender: { id: "22" },
  recipient: { id: "1" },
  timestamp: 1733000000000,
  message: { mid: "a", text: "Quero" },
};
const comment = {
  field: "comments",
  value: {
    id: "33",
    from: { id: "22" },
    media: { id: "44", media_product_type: "FEED" },
    text: "Olá",
  },
};
const entry = {
  id: "1",
  time: 1733000000,
  changes: [comment, comment],
  messaging: [
    msg,
    msg,
    { ...msg, message: { mid: "b", is_echo: true, text: "Olá" } },
    { ...msg, recipient: { id: "5" }, message: { mid: "c", text: "Outro" } },
  ],
};
const payload = { object: "instagram", entry: [entry, entry] };
test("Ignora ecos, repetidos e outras contas", () => {
  const events = normalizedEvents(payload);
  assert.deepEqual(
    events.map((e) => e.kind),
    ["comment", "message"],
  );
  assert.equal(events[0].occurredAt, events[1].occurredAt);
  assert.equal(events[0].commentId, "33");
  assert.equal(events[0].mediaId, "44");
});

test("Webhook valida challenge, HMAC sobre bytes originais e só confirma depois de persistir", async () => {
  const params = new URLSearchParams({
    "hub.mode": "subscribe",
    "hub.verify_token": "verify",
    "hub.challenge": "0042",
  });
  assert.equal(challenge(params, "verify"), "0042");
  assert.equal(challenge(params, "other"), null);
  const raw = JSON.stringify(payload, null, 2);
  const sig = "sha256=" + createHmac("sha256", "secret").update(raw).digest("hex");
  assert.equal(signMatches(Buffer.from(JSON.stringify(payload)), sig, "secret"), false);
  const req = (body = raw, type = "application/json") =>
    new Request("https://example.com", {
      method: "POST",
      headers: { "content-type": type, "x-hub-signature-256": sig },
      body,
    });
  let received = 0;
  const save = async (e) => {
    received = e.length;
  };
  assert.equal((await processWebhook(req(), "invalid", save)).status, 403);
  assert.equal((await processWebhook(req(raw, "text/plain"), "secret", save)).status, 415);
  assert.equal((await processWebhook(req("x".repeat(1048577)), "secret", save)).status, 413);
  assert.equal(received, 0);
  assert.equal(
    (
      await processWebhook(req(), "secret", async () => {
        throw new Error("db");
      })
    ).status,
    503,
  );
  assert.equal((await processWebhook(req(), "secret", save)).status, 200);
  assert.equal(received, 2);
});

test("A resposta privada usa comment_id e respeita sete dias. O Direct usa o ID do destinatário", async (t) => {
  process.env.META_GRAPH_API_VERSION = "v27.0";
  const action = { type: "private", recipient: "123", text: "Olá" };
  const mock = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ timestamp: "2020-01-01T00:00:00Z" }),
  );
  await assert.rejects(sendAction("fixture", "456", action));
  assert.equal(mock.mock.callCount(), 1);
  mock.mock.mockImplementation(async (url, init) =>
    init.method === "GET"
      ? Response.json({ timestamp: new Date().toISOString() })
      : Response.json({ message_id: "sent" }),
  );
  assert.equal(await sendAction("fixture", "456", action), "sent");
  assert.deepEqual(JSON.parse(mock.mock.calls[2].arguments[1].body).recipient, {
    comment_id: "123",
  });
  assert.equal(await sendAction("fixture", "456", { ...action, type: "message" }), "sent");
  assert.deepEqual(JSON.parse(mock.mock.calls[3].arguments[1].body).recipient, { id: "123" });
});

test("Classifica limite, revogação e resultado de envio incerto", async (t) => {
  process.env.META_GRAPH_API_VERSION = "v27.0";
  const send = () =>
    sendAction("fixture", "456", { type: "message", recipient: "123", text: "Olá" });
  const mock = t.mock.method(globalThis, "fetch", async () => Response.json({}, { status: 429 }));
  await assert.rejects(send(), { kind: "retry" });
  mock.mock.mockImplementation(async () =>
    Response.json({ error: { code: 190 } }, { status: 400 }),
  );
  await assert.rejects(send(), { kind: "permanent", reason: "expired" });
  mock.mock.mockImplementation(async () => Response.json({}, { status: 503 }));
  await assert.rejects(send(), { kind: "uncertain" });
  mock.mock.mockImplementation(async () => Response.json({}));
  await assert.rejects(send(), { kind: "uncertain" });
});
test("Revalida a fila imediatamente antes de enviar a resposta privada", async (t) => {
  process.env.META_GRAPH_API_VERSION = "v27.0";
  const mock = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ timestamp: new Date().toISOString() }),
  );
  await assert.rejects(
    sendAction(
      "fixture",
      "456",
      { type: "private", recipient: "123", text: "Olá" },
      async () => false,
    ),
    { kind: "permanent" },
  );
  assert.equal(mock.mock.callCount(), 1);
  assert.equal(mock.mock.calls[0].arguments[1].method, "GET");
});
test("Menção isolada ou mensagem vazia não libera um link pendente", () => {
  const messaging = [
    { ...msg, message: { mid: "empty", text: "   " } },
    { ...msg, message: { mid: "mention", attachments: [{ type: "story_mention" }] } },
  ];
  assert.deepEqual(normalizedEvents({ object: "instagram", entry: [{ id: "1", messaging }] }), []);
});

test("Direct usa Publisher nos perfis autorizados e vincula conta, cookie e app ao state", async () => {
  const { publisherAccount, publisherSecret, publisherId, publisherConfig, stateSignature } =
    await import("../src/lib/manychat-meta-core.server.ts");
  assert.equal(publisherAccount("@Guimr__"), true);
  assert.equal(publisherAccount("@IaGuimr__"), true);
  assert.equal(publisherAccount(" @IaGuimr_ "), true);
  assert.equal(publisherAccount("iaguimr"), false);
  assert.equal(publisherAccount("marina.caliente"), false);
  assert.equal(publisherAccount("guimr___"), false);
  const args = [
    "fixture",
    "nonce",
    "cookie",
    "workspace",
    "account",
    "ig",
    publisherId,
    publisherConfig,
  ];
  for (let i = 0; i < args.length; i++)
    assert.notEqual(stateSignature(...args), stateSignature(...args.with(i, "different")));
  const original = process.env;
  try {
    process.env = { META_APP_ID: "wrong", META_APP_SECRET: "fixture" };
    assert.equal(publisherSecret(), "");
    process.env.META_APP_ID = publisherId;
    assert.equal(publisherSecret(), "fixture");
    process.env.MANYCHAT_PUBLISHER_APP_SECRET = "dedicated";
    assert.equal(publisherSecret(), "dedicated");
  } finally {
    process.env = original;
  }
});
test("Webhook separa Marina e Publisher por assinatura e vínculo criptografado", async () => {
  const { matchesProvider, publisherPrefix } =
    await import("../src/lib/manychat-meta-core.server.ts");
  const body = JSON.stringify(payload);
  const saved = [];
  for (const key of ["marina", "publisher", "other"]) {
    const request = new Request("https://example.com", {
      method: "POST",
      body,
      headers: {
        "content-type": "application/json",
        "x-hub-signature-256": "sha256=" + createHmac("sha256", key).update(body).digest("hex"),
      },
    });
    const response = await processWebhook(
      request,
      "marina",
      async (events, publisher) => {
        assert.equal(events.length, 2);
        saved.push(
          ["v1.fixture", publisherPrefix + "v1.fixture"].filter((cipher) =>
            matchesProvider(cipher, publisher),
          ),
        );
      },
      "publisher",
    );
    assert.equal(response.status, key === "other" ? 403 : 200);
  }
  assert.deepEqual(saved, [["v1.fixture"], [publisherPrefix + "v1.fixture"]]);
});
