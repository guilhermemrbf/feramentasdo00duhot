import assert from "node:assert/strict";
import { test } from "node:test";
import { sendFollow } from "../src/lib/manychat-meta-core.server.ts";

const opening = { type: "private", recipient: "888", text: "Skill do Muse" };
const sendRecovered = (action) =>
  sendFollow("test-token", "123", action, async () => true, "graph.facebook.com", true);

function mockGraph(t, { failures = 0, follows = false } = {}) {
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
        return Response.json({ is_user_follow_business: follows });
      default:
        assert.fail("Consulta Graph inesperada: " + url.pathname);
    }
  });
  return sends;
}

test("recuperação gera mensagem de entrada com um toque", async (t) => {
  const sends = mockGraph(t);
  assert.equal(await sendRecovered(opening), "sent");
  assert.equal(sends.length, 1);
  assert.deepEqual(sends[0].recipient, { comment_id: opening.recipient });
  assert.deepEqual(sends[0].message.quick_replies, [{content_type:"text",title:"Quero receber",payload:"Quero receber"}]);
  assert.equal(sends[0].message.text, opening.text);
});

test("recuperação permite abrir o perfil e confirmar por resposta rápida", async (t) => {
  const sends = mockGraph(t);
  assert.deepEqual(await sendRecovered({ type:"message", recipient:"456", text:"Guia", buttons:[{title:"Guia",url:"https://example.com/guia"}] }), {pending:"sent"});
  assert.equal(sends.length,1);
  assert.ok(sends[0].message.text.includes("https://www.instagram.com/guimr__/"));
  assert.equal(sends[0].message.quick_replies[0].title,"Já segui");
});

test("webhook nativo continua usando o cartão original", async (t) => {
  const sends = mockGraph(t);
  await sendFollow("test-token","123",opening,async()=>true,"graph.facebook.com",false);
  assert.equal(sends[0].message.attachment.payload.buttons[0].payload,"GMR_WANT");
});

test("não substitui ação recusada por texto nem simula clique", async (t) => {
  const sends = mockGraph(t, { failures: 1 });
  await assert.rejects(sendRecovered(opening), { reason: "invalid_parameter" });
  assert.equal(sends.length, 1);
});

test("seguidor recebe os três links do MUSE na ordem guia, oferta e grupo", async (t) => {
  const sends = mockGraph(t, { follows: true });
  const buttons = [
    { title: "Guia completo", url: "https://gmr-guias.pages.dev/muse" },
    { title: "Ver oferta", url: "https://reel-em-cena.scaleupperformance.workers.dev/" },
    { title: "Entrar no grupo", url: "https://chat.whatsapp.com/CexQ8GUHZWMLVAvyvulbWD" },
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
