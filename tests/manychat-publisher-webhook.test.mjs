import assert from "node:assert/strict";
import { test } from "node:test";
import { saveAndProcessPublisherEvents } from "../src/lib/manychat-publisher-webhook.server.ts";

test("persiste antes de drenar uma vez pela fila normal, com verificação de lease", async () => {
  const trace = [];
  const run = saveAndProcessPublisherEvents(
    async () => {
      trace.push("save");
    },
    async (accounts) => {
      assert.deepEqual(accounts, ["123"]);
      return "publisher";
    },
    async (name) => {
      trace.push(name);
      if (name === "manychat_claim") {
        return {
          id: "job",
          lease: "lease",
          connectionId: "publisher",
          type: "message",
          recipient: "456",
          text: "teste",
        };
      }
      return true;
    },
    async (_, check) => {
      assert.equal(await check(), true);
      trace.push("send");
      return "mid";
    },
    () => assert.fail("falha inesperada"),
  );
  await run([{ account: "123" }, { account: "123" }], true);
  assert.deepEqual(trace, [
    "save",
    "manychat_claim",
    "manychat_can_send",
    "send",
    "manychat_finish",
  ]);
});

test("contas comuns, lote vazio e Publisher de outra conta só persistem", async () => {
  let saved = 0;
  let searched = 0;
  const run = saveAndProcessPublisherEvents(
    async () => {
      saved++;
    },
    async () => {
      searched++;
      return null;
    },
    async () => assert.fail("claim indevido"),
    async () => assert.fail("envio indevido"),
    () => assert.fail("falha inesperada"),
  );
  await run([{ account: "123" }], false);
  await run([], true);
  await run([{ account: "999" }], true);
  assert.equal(saved, 3);
  assert.equal(searched, 1);
});

test("falha após persistir deixa o worker periódico como recuperação", async () => {
  let failures = 0;
  const run = saveAndProcessPublisherEvents(
    async () => {},
    async () => "publisher",
    async () => {
      throw new Error("fila indisponível");
    },
    async () => assert.fail("envio indevido"),
    () => {
      failures++;
    },
  );
  await run([{ account: "123" }], true);
  assert.equal(failures, 1);
});

test("erro de persistência impede disparo imediato", async () => {
  const run = saveAndProcessPublisherEvents(
    async () => {
      throw new Error("persistência indisponível");
    },
    async () => assert.fail("consulta indevida"),
    async () => assert.fail("claim indevido"),
    async () => assert.fail("envio indevido"),
    () => assert.fail("tratamento indevido"),
  );
  await assert.rejects(run([{ account: "123" }], true), /persistência/);
});
