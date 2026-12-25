import assert from "node:assert/strict";
import test from "node:test";
import {
  parsePushRequest,
  validPushEndpoint,
} from "../supabase/functions/platform-push/push-contract.ts";

test("push campaigns accept explicit audience and reject unsupported or oversized content", () => {
  assert.deepEqual(parsePushRequest({ action: "preview", kind: "promotion", audience: "free" }), {
    action: "preview",
    kind: "promotion",
    audience: "free",
  });
  assert.equal(parsePushRequest({ action: "preview", kind: "sales", audience: "all" }), null);
  assert.equal(parsePushRequest({ action: "preview", kind: "update", audience: "unknown" }), null);
  assert.equal(
    parsePushRequest({
      action: "send",
      kind: "update",
      audience: "all",
      title: "Oi",
      body: "Teste",
      count: 0,
    }),
    null,
  );
  assert.equal(
    parsePushRequest({
      action: "send",
      kind: "update",
      audience: "all",
      title: "Oi",
      body: "X".repeat(241),
      count: 1,
    }),
    null,
  );
  assert.equal(
    parsePushRequest({
      action: "send",
      kind: "reminder",
      audience: "self",
      title: " Aviso ",
      body: " Verifique seu painel ",
      count: 1,
    })?.title,
    "Aviso",
  );
  assert.equal(validPushEndpoint("https://fcm.googleapis.com/fcm/send/example"), true);
  assert.equal(validPushEndpoint("https://fcm.googleapis.com.example.test/send"), false);
  assert.equal(validPushEndpoint("https://updates.push.services.mozilla.com:8443/send"), false);
});

test("service worker shows the push and routes each type inside Mousefy", async () => {
  const { readFile } = await import("node:fs/promises");
  const { runInNewContext } = await import("node:vm");
  const handlers = {};
  const shown = [];
  const destinations = [];
  let windows = [];
  runInNewContext(await readFile(new URL("../public/sales-sw.js", import.meta.url), "utf8"), {
    URL,
    self: {
      addEventListener: (name, handler) => (handlers[name] = handler),
      registration: { showNotification: (title, options) => shown.push({ title, ...options }) },
      location: { origin: "https://mausehot.vercel.app" },
      clients: { matchAll: async () => windows, openWindow: (url) => destinations.push(url) },
    },
  });

  for (const [kind, path] of [
    ["promotion", "/assinatura"],
    ["reminder", "/painel"],
    ["update", "/vendas/notificacoes"],
    ["automatic_alert", "/automacao-instagram?tab=alertas"],
    ["automatic_post", "/automacao-instagram"],
    ["automatic_publication", "/automacao-instagram?tab=historico"],
    ["automatic_rescheduled", "/automacao-instagram?tab=publicacoes"],
    ["automatic_story", "/automacao-instagram?tab=stories"],
    ["tracking_report", "/vendas"],
    ["sale_approved", "/vendas"],
    ["https://example.test", "/vendas"],
  ]) {
    handlers.push({
      data: { json: () => ({ title: "Aviso", body: "Mensagem", kind }) },
      waitUntil() {},
    });
    assert.equal(shown.at(-1).title, "Aviso");
    assert.equal(shown.at(-1).badge, "/brand/push-badge.png");
    let work;
    handlers.notificationclick({
      notification: { data: shown.at(-1).data, close() {} },
      waitUntil: (pending) => (work = pending),
    });
    await work;
    assert.equal(destinations.at(-1), "https://mausehot.vercel.app" + path);
  }

  const batch = {
    kind: "automatic_story",
    programId: "00000000-0000-4000-8000-000000000001",
    accountId: "00000000-0000-4000-8000-000000000002",
    workspaceId: "00000000-0000-4000-8000-000000000003",
  };
  handlers.push({ data: { json: () => batch }, waitUntil() {} });
  assert.equal(shown.at(-1).actions.length, 2);
  for (const action of ["repeat_story_batch", "new_story_batch", ""]) {
    let work;
    handlers.notificationclick({
      action,
      notification: { data: shown.at(-1).data, close() {} },
      waitUntil: (pending) => (work = pending),
    });
    await work;
    const destination = new URL(destinations.at(-1));
    assert.equal(destination.searchParams.get("tab"), "stories");
    assert.equal(destination.searchParams.get("storyAccount"), batch.accountId);
    assert.equal(destination.searchParams.get("storyProgram"), batch.programId);
    assert.equal(destination.searchParams.get("storyWorkspace"), batch.workspaceId);
    assert.equal(destination.searchParams.get("storyAction"), action || null);
  }
  handlers.push({ data: { json: () => null }, waitUntil() {} });
  assert.equal(shown.at(-1).title, "Mousefy");

  let focused = 0;
  windows = [
    {
      url: "https://elsewhere.example/automacao-instagram?tab=alertas",
      visibilityState: "hidden",
      focus() {
        throw new Error("Must never reuse another origin");
      },
    },
    {
      url: "https://mausehot.vercel.app/automacao-instagram?tab=fila",
      visibilityState: "hidden",
      navigate() {
        throw new Error("An in-progress tool must stay open");
      },
    },
    {
      url: "https://mausehot.vercel.app/painel",
      visibilityState: "hidden",
      async navigate(url) {
        assert.equal(url, "https://mausehot.vercel.app/automacao-instagram?tab=alertas");
        return this;
      },
      focus() {
        focused++;
      },
    },
  ];
  const previous = destinations.length;
  await new Promise((resolve) => {
    handlers.notificationclick({
      notification: { data: { kind: "automatic_alert" }, close() {} },
      waitUntil: (pending) => resolve(pending),
    });
  });
  assert.equal(focused, 1);
  assert.equal(destinations.length, previous);
});
