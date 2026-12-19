import assert from "node:assert/strict";
import { test } from "node:test";
import { sendFollow } from "../src/lib/manychat-meta-core.server.ts";

const opening = { type: "private", recipient: "888", text: "Skill do Muse" };
const sendRecovered = (action) =>
  sendFollow("test-token", "123", action, async () => true, "graph.facebook.com", true);

function mockGraph(t, failures = 0) {
  process.env.META_GRAPH_API_VERSION = "v27.0";
  const sends = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url.origin, "https://graph.facebook.com");
    if (options.method === "POST") {
      sends.push(JSON.parse(options.body));
      return sends.length <= failures
        ? Response.json({ error: { code: 100 } }, { status: 400 })
        : Response.json({ message_id: "sent" });
    }
    switch (url.searchParams.get("fields")) {
      case "timestamp":
        return Response.json({ timestamp: new Date(Date.now() - 10_000).toISOString() });
      case "username":
        return Response.json({ username: "guimr__" });
      case "is_user_follow_business":
        return Response.json({ is_user_follow_business: false });
      default:
        assert.fail("Consulta Graph inesperada: " + url.pathname);
    }
  });
  return sends;
}

test("abertura privada recuperada apresenta Quero receber em uma resposta rápida", async (t) => {
  const sends = mockGraph(t);
  assert.equal(await sendRecovered(opening), "sent");
  assert.equal(sends.length, 1);
  assert.deepEqual(sends[0].recipient, { comment_id: opening.recipient });
  assert.equal(sends[0].message.quick_replies[0].title, "Quero receber");
  assert.equal(sends[0].message.text, opening.text);
});

test("contato que ainda não segue recebe Abrir perfil e o postback Já segui", async (t) => {
  const sends = mockGraph(t);
  assert.deepEqual(
    await sendRecovered({
      type: "message",
      recipient: "456",
      text: "Aqui está o guia",
      buttons: [{ title: "Guia completo", url: "https://example.com/guia" }],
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

test("Graph 100 na resposta rápida tenta o template com postback GMR_WANT", async (t) => {
  const sends = mockGraph(t, 1);
  assert.equal(await sendRecovered(opening), "sent");
  assert.equal(sends.length, 2);
  assert.equal(sends[0].message.quick_replies[0].title, "Quero receber");
  assert.deepEqual(sends[1].message.attachment.payload.buttons, [
    { type: "postback", title: "Quero receber", payload: "GMR_WANT" },
  ]);
  assert.equal(sends[1].message.attachment.payload.text, opening.text);
});

test("Graph 100 no template também falha sem terceiro envio de texto", async (t) => {
  const sends = mockGraph(t, 2);
  await assert.rejects(sendRecovered(opening), { reason: "invalid_parameter" });
  assert.equal(sends.length, 2);
  assert.equal(sends[0].message.quick_replies[0].title, "Quero receber");
  assert.equal(sends[1].message.attachment.payload.buttons[0].payload, "GMR_WANT");
});
