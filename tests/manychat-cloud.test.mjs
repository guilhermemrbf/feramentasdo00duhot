import { test } from "node:test";
import assert from "node:assert/strict";
import { eligible } from "../src/lib/manychat-cloud-trial.server.ts";
test("MUSE aceita perfis distintos sem lista, ignora comentários antigos, repetidos e de outras palavras", () => {
  const now = new Date().toISOString(),
    start = new Date(Date.now() - 10000).toISOString();
  const data = Array.from({ length: 1000 }, (_, i) => ({
    from: { id: String(i + 1) },
    id: String(i + 1001),
    timestamp: now,
    text: " Muse ",
  }));
  const more = [
    { ...data[0], id: "5000" },
    { ...data[0], from: { id: "2001" }, text: "MUSE teste" },
    { ...data[0], from: undefined, username: "outro_perfil", id: "5099" },
    { ...data[0], from: { id: "2002" }, timestamp: start },
    { ...data[0], from: { id: "17841426967743608" } },
  ];
  const result = eligible({ data: [...data, ...more] }, start);
  assert.equal(result.length, 1001);
  assert.equal(result[0].comment_id, "1001");
});
test("A primeira DM recupera o ID oficial quando o comentário vem sem autor", async (t) => {
  const { sendFollow } = await import("../src/lib/manychat-meta-core.server.ts");
  process.env.META_GRAPH_API_VERSION = "v27.0";
  let confirmed;
  t.mock.method(globalThis, "fetch", async (url, opts) =>
    opts.method === "GET"
      ? Response.json({ timestamp: new Date(Date.now() - 10000).toISOString() })
      : Response.json({ recipient_id: "762", message_id: "sent" }),
  );
  await sendFollow(
    "test",
    "123",
    {
      type: "private",
      recipient: "555",
      text: "Muse",
      onRecipient: (v) => {
        confirmed = v;
      },
    },
    async () => true,
    "graph.facebook.com",
  );
  assert.equal(confirmed, "762");
});
