import assert from "node:assert/strict";
import { test } from "node:test";
import { sendFollow } from "../src/lib/manychat-meta-core.server.ts";

const opening = { type: "private", recipient: "888", text: "Skill do Muse" };
const sendRecovered = (action) =>
  sendFollow("test-token", "123", action, async () => true, "graph.facebook.com");

function mockGraph(t, { failures = 0, follows = false, subcode } = {}) {
  process.env.META_GRAPH_API_VERSION = "v27.0";
  const sends = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url.origin, "https://graph.facebook.com");
    if (options.method === "POST") {
      sends.push(JSON.parse(options.body));
      return sends.length <= failures
        ? Response.json({ error: { code: 100, error_subcode: subcode } }, { status: 400 })
        : Response.json({ message_id: "sent" });
    }
    switch (url.searchParams.get("fields")) {
      case "timestamp":
        return Response.json({ timestamp: new Date(Date.now() - 10_000).toISOString() });
      case "username":
        return Response.json({ username: "guimr__" });
      case "is_user_follow_business":
        return Response.json({ is_user_follow_business: follows });
      default:
        assert.fail("Consulta Graph inesperada: " + url.pathname);
    }
  });
  return sends;
}

test("abertura privada recuperada apresenta Quero receber em um template com postback", async (t) => {
  const sends = mockGraph(t);
  assert.equal(await sendRecovered(opening), "sent");
  assert.equal(sends.length, 1);
  assert.deepEqual(sends[0].recipient, { comment_id: opening.recipient });
  assert.deepEqual(sends[0].message.attachment.payload.buttons, [
    { type: "postback", title: "Quero receber", payload: "GMR_WANT" },
  ]);
  assert.equal(sends[0].message.attachment.payload.text, opening.text);
});

test("contato que ainda não segue recebe Abrir perfil e o postback Já segui", async (t) => {
  const sends = mockGraph(t);
  assert.deepEqual(
    await sendRecovered({
      type: "message",
      recipient: "456",
      text: "Aqui está o guia",
      buttons: [{ title: "📘 GUIA COMPLETO", url: "https://example.com/guia" }],
    }),
    { pending: "sent" },
  );
  assert.equal(sends.length, 1);
  assert.deepEqual(sends[0].message.attachment.payload.buttons, [
    { type: "web_url", title: "Abrir perfil", url: "https://www.instagram.com/guimr__/" },
    { type: "postback", title: "Já segui", payload: "GMR_CHECK" },
  ]);
  assert.doesNotMatch(sends[0].message.attachment.payload.text, /digite|escreva/i);
});

test("Graph 100 no template tenta Quero receber como resposta rápida", async (t) => {
  const sends = mockGraph(t, { failures: 1 });
  assert.equal(await sendRecovered(opening), "sent");
  assert.equal(sends.length, 2);
  assert.equal(sends[0].message.attachment.payload.buttons[0].payload, "GMR_WANT");
  assert.equal(sends[1].message.quick_replies[0].title, "Quero receber");
  assert.equal(sends[1].message.text, opening.text);
});

test("Graph 100 na resposta rápida também falha sem terceiro envio de texto", async (t) => {
  const sends = mockGraph(t, { failures: 2 });
  await assert.rejects(sendRecovered(opening), { reason: "invalid_parameter" });
  assert.equal(sends.length, 2);
  assert.equal(sends[0].message.attachment.payload.buttons[0].payload, "GMR_WANT");
  assert.equal(sends[1].message.quick_replies[0].title, "Quero receber");
});

test("seguidor recebe os três links do MUSE na ordem guia, oferta e grupo", async (t) => {
  const sends = mockGraph(t, { follows: true });
  const buttons = [
    { title: "📘 GUIA COMPLETO", url: "https://gmr-guias.pages.dev/muse" },
    { title: "🎬 COPIE MINHA SKILL", url: "https://reel-em-cena.scaleupperformance.workers.dev/" },
    { title: "🎁 PROMPTS GRÁTIS", url: "https://chat.whatsapp.com/CexQ8GUHZWMLVAvyvulbWD" },
  ];
  assert.equal(
    await sendRecovered({
      type: "message",
      recipient: "456",
      text: "Aqui está o guia do Muse",
      buttons,
    }),
    "sent",
  );
  assert.equal(sends.length, 1);
  assert.deepEqual(sends[0].recipient, { id: "456" });
  assert.deepEqual(
    sends[0].message.attachment.payload.buttons,
    buttons.map((button) => ({ type: "web_url", ...button })),
  );
});

test("comentário recebido via webhook também tenta resposta rápida após recusa do template", async (t) => {
  const sends = mockGraph(t, { failures: 1 });
  assert.equal(
    await sendFollow("test-token", "123", opening, async () => true, "graph.facebook.com"),
    "sent",
  );
  assert.equal(sends.length, 2);
  assert.deepEqual(sends[1].recipient, { comment_id: opening.recipient });
  assert.deepEqual(sends[1].message.quick_replies, [
    { content_type: "text", title: "Quero receber", payload: "Quero receber" },
  ]);
});

for (const subcode of [2534025, 2534023, 2534024, 2534014, 2534066]) {
  test("recusa Graph " + subcode + " encerra a resposta privada sem segundo envio", async (t) => {
    const sends = mockGraph(t, { failures: 1, subcode });
    await assert.rejects(sendRecovered(opening), {
      kind: "permanent", reason: "private_reply_ineligible",
    });
    assert.equal(sends.length, 1);
  });
}
