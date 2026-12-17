import { test } from "node:test";
import assert from "node:assert/strict";
import { sendFollow, normalizedEvents } from "../src/lib/manychat-meta-core.server.ts";
test("Quero receber, seguir, reconsultar e liberar só com true", async (t) => {
  process.env.META_GRAPH_API_VERSION = "v27.0";
  const sent = [],
    values = [false, false, null, "true", "consent", true];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    if (opts.method === "POST") {
      sent.push(JSON.parse(opts.body).message);
      return Response.json({ message_id: "ok" });
    }
    if (url.searchParams.get("fields") === "timestamp")
      return Response.json({ timestamp: new Date(Date.now() - 10000).toISOString() });
    if (url.searchParams.get("fields") === "username")
      return Response.json({ username: "guimr__" });
    assert.equal(url.searchParams.get("fields"), "is_user_follow_business");
    const v = values.shift();
    return v === "consent"
      ? Response.json({ error: { code: 230 } }, { status: 400 })
      : Response.json({ is_user_follow_business: v });
  });
  const call = (a) => sendFollow("test", "123", a, async () => true, "graph.facebook.com");
  await call({ type: "private", recipient: "888", text: "Skill do Muse" });
  assert.equal(sent[0].attachment.payload.buttons[0].payload, "GMR_WANT");
  const action = {
    type: "message",
    recipient: "567",
    text: "Aqui está o guia",
    buttons: ["guia", "skill", "prompts"].map((title) => ({
      title,
      url: "https://example.com/" + title,
    })),
  };
  for (let i = 0; i < 5; i++) {
    assert.ok((await call(action)).pending);
    assert.ok(!JSON.stringify(sent).includes("example.com"));
  }
  assert.equal(sent[1].attachment.payload.buttons[1].payload, "GMR_CHECK");
  assert.equal(await call(action), "ok");
  assert.equal(sent.at(-1).attachment.payload.buttons.length, 3);
  const data = {
    object: "instagram",
    entry: [
      {
        id: "123",
        messaging: [
          {
            sender: { id: "567" },
            recipient: { id: "123" },
            timestamp: Date.now(),
            postback: { mid: "abc", payload: "GMR_WANT" },
          },
        ],
      },
    ],
  };
  assert.equal(normalizedEvents(data)[0].text, "GMR_WANT");
});
