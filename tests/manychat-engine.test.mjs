import { test } from "node:test";
import assert from "node:assert/strict";
import { authorizedWorker, runManychatStep } from "../src/lib/manychat-engine.server.ts";

test("O worker exige o segredo próprio", () => {
  assert.equal(authorizedWorker("Bearer fixture", "fixture"), true);
  assert.equal(authorizedWorker("Bearer fixture", "another"), false);
  assert.equal(authorizedWorker(null, "fixture"), false);
  assert.equal(authorizedWorker("Bearer undefined"), false);
});

const job = {
  id: "1",
  lease: "2",
  connectionId: "3",
  type: "private",
  recipient: "4",
  text: "Olá",
};
test("Não envia tarefas bloqueadas ou vazias", async () => {
  for (const claim of [null, { status: "blocked" }]) {
    let calls = 0;
    await runManychatStep(
      async () => claim,
      () => calls++,
    );
    assert.equal(calls, 0);
  }
});

test("Confirma uma única vez por lease e respeita espera indicada pela Meta", async () => {
  for (const [error, outcome] of [
    [null, "accepted"],
    [{ kind: "retry", retryAfter: 900 }, "retry"],
    [{ kind: "permanent" }, "failed"],
    [new Error("rede"), "uncertain"],
  ]) {
    let calls = 0;
    const rpc = async (name, args) => {
      if (name === "manychat_claim") return job;
      assert.equal(name, "manychat_finish");
      assert.deepEqual(args, {
        p_id: "1",
        p_lease: "2",
        p_result: outcome,
        p_mid: error ? null : "mid",
        p_retry_after: error?.retryAfter || 0,
      });
      return true;
    };
    assert.equal(
      await runManychatStep(rpc, async () => {
        calls++;
        if (error) throw error;
        return "mid";
      }),
      outcome,
    );
    assert.equal(calls, 1);
  }
});

test("Falha de banco após aceite não reenvia", async () => {
  let calls = 0;
  await assert.rejects(
    runManychatStep(
      async (name) => {
        if (name === "manychat_claim") return job;
        throw new Error("Banco indisponível");
      },
      async () => {
        calls++;
        return "mid";
      },
    ),
  );
  assert.equal(calls, 1);
});
