import assert from "node:assert/strict";
import { test } from "node:test";
import {
  eligibleRecoveredReplies,
  readRecoveredDirectMessages,
} from "../src/lib/manychat-comment-recovery.server.ts";

const owner = "123";
const sender = "456";
const timestamp = "2026-12-19T00:20:00+0000";
const incoming = (id, message, from = sender, to = owner) => ({
  id,
  from: { id: from },
  to: { data: [{ id: to }] },
  message,
  created_time: timestamp,
});

test("consulta por IGSID, pagina com cursor e preserva IDs opacos sem seguir paging.next", async () => {
  const calls = [];
  const conversation = "conversation:abc/+=d";
  const message = "mid.$123+/=def";
  const recovered = await readRecoveredDirectMessages(
    async (path) => {
      const url = new URL(path, "https://graph.facebook.com");
      calls.push(url);
      if (calls.length === 1) return { data: [{ id: conversation }] };
      if (calls.length === 2)
        return {
          messages: {
            data: [
              incoming("first", "Quero receber"),
              null,
              incoming("outbound", "Já segui", owner),
            ],
            paging: {
              next: "https://example.invalid/?access_token=fixture",
              cursors: { after: "cursor+=1" },
            },
          },
        };
      return { data: [incoming("first", "Quero receber"), incoming(message, "Já segui")] };
    },
    owner,
    sender,
  );

  assert.equal(calls[0].searchParams.get("user_id"), sender);
  assert.equal(calls[1].pathname, "/" + encodeURIComponent(conversation));
  assert.equal(calls[2].pathname, "/" + encodeURIComponent(conversation) + "/messages");
  assert.equal(calls[2].searchParams.get("after"), "cursor+=1");
  assert.ok(calls.every((url) => url.origin === "https://graph.facebook.com"));
  assert.deepEqual(
    recovered.map(({ id }) => id),
    ["first", message],
  );
});

test("isola erro de paginação e detalhes e ignora postback sem mensagem de entrada", async () => {
  const recovered = await readRecoveredDirectMessages(
    async (path) => {
      const url = new URL(path, "https://graph.facebook.com");
      switch (url.pathname) {
        case "/123/conversations":
          return { data: [{ id: "conversation" }] };
        case "/conversation":
          return {
            messages: {
              data: [
                incoming("ok", "Já segui"),
                incoming("different-recipient", "Quero receber", sender, "789"),
                { id: "detail-fails" },
                { id: "detail-ok" },
                { id: "postback-only", postback: { payload: "GMR_WANT" } },
              ],
              paging: { next: "next", cursors: { after: "more" } },
            },
          };
        case "/conversation/messages":
        case "/detail-fails":
          throw new Error("Graph 100");
        case "/detail-ok":
          return incoming("detail-ok", "Quero receber");
        case "/postback-only":
          return { id: "postback-only", postback: { payload: "GMR_WANT" } };
        default:
          assert.fail("Rota inesperada: " + path);
      }
    },
    owner,
    sender,
  );
  const eligible = eligibleRecoveredReplies(
    recovered,
    sender,
    owner,
    "2026-12-19T00:00:00Z",
    Date.parse("2026-12-19T01:00:00Z"),
  );
  assert.deepEqual(
    eligible.map(({ id }) => id),
    ["ok", "detail-ok"],
  );
});

test("recusa IGSID inválido antes de consultar a API", async () => {
  const recovered = await readRecoveredDirectMessages(
    async () => assert.fail("IGSID inválido foi consultado"),
    owner,
    "456&user_id=789",
  );
  assert.deepEqual(recovered, []);
});
