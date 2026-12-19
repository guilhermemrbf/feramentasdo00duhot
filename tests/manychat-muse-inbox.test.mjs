import assert from "node:assert/strict";
import { test } from "node:test";
import { pollMuseInbox } from "../src/lib/manychat-muse-inbox.server.ts";

const owner = "123";
const since = Date.parse("2026-12-19T00:00:00Z");
const now = Date.parse("2026-12-19T01:00:00Z");
const message = (id, message, overrides = {}) => ({
  id,
  message,
  created_time: "2026-12-19T00:20:00+0000",
  from: { id: "456" },
  to: { data: [{ id: owner }] },
  ...overrides,
});
const conversation = (...data) => ({ messages: { data } });

test("filtra gatilhos, saídas da conta, destinatário e janela temporal", async () => {
  const rows = await pollMuseInbox(
    async (path) => {
      assert.match(path, /^123\/conversations\?/);
      return {
        data: [
          conversation(
            message("mid.$123+/=", "MUSE"),
            message("want", "Quero receber"),
            message("checked", "Já segui"),
            message("optout", "PARAR!"),
            message("unrelated", "Quero o material"),
            message("outbound", "MUSE", { from: { id: owner } }),
            message("wrong-owner", "MUSE", { to: { data: [{ id: "789" }] } }),
            message("old", "MUSE", { created_time: "2026-12-19T00:00:00Z" }),
            message("future", "MUSE", { created_time: "2026-12-19T01:00:01Z" }),
            message("invalid", "MUSE", { created_time: "invalid" }),
          ),
        ],
      };
    },
    owner,
    since,
    now,
  );
  assert.deepEqual(
    rows.map(({ id }) => id),
    ["checked", "mid.$123+/=", "optout", "want"],
  );
  assert.equal(rows[0].timestamp, "2026-12-19T00:20:00.000Z");
  assert.equal(rows[0].senderId, "456");
});

test("pagina por cursor na mesma rota, ignora URL retornada e deduplica por ID", async () => {
  const calls = [];
  const replay = message("one", "MUSE");
  const rows = await pollMuseInbox(
    async (path) => {
      const url = new URL(path, "https://graph.facebook.com");
      calls.push(url);
      return {
        data: [conversation(replay, ...(calls.length === 2 ? [message("two", "MUSE")] : []))],
        paging: { next: "https://example.invalid/ignored", cursors: { after: "A+=/?1" } },
      };
    },
    owner,
    since,
    now,
  );
  assert.equal(calls.length, 2);
  assert.ok(
    calls.every(
      (url) => url.origin === "https://graph.facebook.com" && url.pathname === "/123/conversations",
    ),
  );
  assert.equal(calls[1].searchParams.get("after"), "A+=/?1");
  assert.deepEqual(
    rows.map(({ id }) => id),
    ["one", "two"],
  );
});

test("limita retroatividade a 24 horas e recusa identificador inválido sem consulta", async () => {
  assert.deepEqual(
    await pollMuseInbox(async () => assert.fail("Consulta indevida"), "123?x", since, now),
    [],
  );
  const rows = await pollMuseInbox(
    async () => ({
      data: [conversation(message("old", "MUSE", { created_time: "2026-12-17T00:00:00Z" }))],
    }),
    owner,
    0,
    now,
  );
  assert.deepEqual(rows, []);
});

test("propaga erro de página para permitir nova tentativa com o mesmo cursor incremental", async () => {
  await assert.rejects(
    pollMuseInbox(async () => ({ data: null }), owner, since, now),
    /Resposta inválida/,
  );
});

test("só carrega mensagens em conversas recentes", async () => {
 const paths=[];
 const rows=await pollMuseInbox(async path=>{
  paths.push(path);
  if(paths.length===1) return {data:[{id:"old",updated_time:"2026-12-18T21:00:00Z"},{id:"current",updated_time:"2026-12-19T00:20:00Z"}]};
  return conversation(message("direct","Muse"));
 },owner,since,now);
 assert.equal(paths.length,2);
 assert.match(paths[1],/^current\?/);
 assert.equal(rows[0].id,"direct");
});
