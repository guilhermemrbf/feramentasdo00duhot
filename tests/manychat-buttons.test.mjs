import { test } from "node:test";
import assert from "node:assert/strict";
import { sendAction } from "../src/lib/manychat-meta-core.server.ts";
import { runManychatStep } from "../src/lib/manychat-engine.server.ts";
test("Menu com três links validado desde a fila até a API", async (t) => {
  process.env.META_GRAPH_API_VERSION = "v27.0";
  const buttons = ["Guia", "Skill", "Prompts"].map((title) => ({
    title,
    url: "https://example.com/" + title,
  }));
  const job = { id: "100", lease: "abc", type: "message", recipient: "123", text: "Olá", buttons };
  const mock = t.mock.method(globalThis, "fetch", async (url, opts) => {
    const { message, recipient } = JSON.parse(opts.body);
    assert.equal(recipient.id, "123");
    assert.deepEqual(message.attachment.payload, {
      template_type: "button",
      text: "Olá",
      buttons: buttons.map((b) => ({ ...b, type: "web_url" })),
    });
    return Response.json({ message_id: "sent" });
  });
  const step = () =>
    runManychatStep(
      async (name) => (name === "manychat_claim" ? job : true),
      (a, check) => sendAction("fixture", "456", a, check),
    );
  assert.equal(await step(), "accepted");
  for (const invalid of [
    [],
    [...buttons, buttons[0]],
    [{ title: "Abra", url: "javascript:alert(1)" }],
  ])
    await assert.rejects(sendAction("fixture", "456", { ...job, buttons: invalid }));
  assert.equal(mock.mock.callCount(), 1);
  mock.mock.mockImplementation(async () =>
    Response.json({ error: { code: 10, error_subcode: 2534022 } }, { status: 400 }),
  );
  await assert.rejects(sendAction("fixture", "456", job), { reason: "window_closed" });
});
