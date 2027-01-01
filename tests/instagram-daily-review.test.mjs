import test from "node:test";
import assert from "node:assert/strict";
import { reviewDailyLimit } from "../src/lib/instagram-daily-review.ts";
import { buildReelSchedule } from "../src/lib/postkit-reel-batch.ts";
const zone = "America/Sao_Paulo";
function batch(n = 1, accountId = "a") {
  return buildReelSchedule(["x"], n, "2030-01-01", ["21:30", "23:30"], zone).map((s, i) => ({
    ...s,
    id: accountId + i,
    accountId,
    accountName: accountId,
    caption: "preservada",
  }));
}
function fill(n, day = 1, status = "scheduled") {
  return Array.from({ length: n }, (_, i) => ({
    instagram_account_id: "a",
    scheduled_at: new Date(Date.UTC(2030, 0, day, 5 + i)).toISOString(),
    status,
    idempotency_key: "existing" + day + i,
  }));
}
const check = (q, rows) => reviewDailyLimit(q, rows, zone, 60);
test("cancelamento libera exatamente uma vaga e não inclui falhas ou outras contas", () => {
  const rows = [...fill(9), ...fill(1, 1, "cancelled"), ...fill(2, 1, "failed")];
  assert.equal(check(batch(), rows), null);
  assert.equal(check(batch(2, "b"), rows), null);
  const r = check(batch(2), rows);
  assert.match(r.messages[0], /@a em 01\/01\/2030.*Vagas livres: 1 de 10.*lote: 2/);
  assert.deepEqual(
    r.proposed.map((x) => x.date),
    ["02/01/2030", "02/01/2030"],
  );
});
test("dias lotados na sequência, fuso, textos e outras contas preservados", () => {
  const q = [...batch(4), ...batch(2, "b")];
  const r = check(q, [...fill(10), ...fill(10, 2), ...fill(10, 3)]);
  assert.equal(r.messages.length, 2);
  assert.deepEqual(
    r.proposed.map((x) => x.date),
    [4, 4, 5, 5, 1, 1].map((x) => "0" + x + "/01/2030"),
  );
  assert.deepEqual(
    r.proposed.map((x) => [x.time, x.id, x.caption]),
    q.map((x) => [x.time, x.id, x.caption]),
  );
  assert.equal(q[0].date, "01/01/2030");
});
test("publicados, em revisão e processando contam, repetição da requisição não gera cópia", () => {
  const rows = [
    ...fill(7),
    ...fill(1, 1, "published"),
    ...fill(1, 1, "processing"),
    ...fill(1, 1, "needs_review"),
  ];
  assert.match(
    check(batch(), rows).messages[0],
    /publicados: 1, na fila ou em processamento: 8, em revisão: 1/,
  );
  rows[0].idempotency_key = "a0";
  assert.equal(check(batch(), rows), null);
});
test("pula um dia inteiro se o último horário conflitar, e limita a busca", () => {
  const row = { ...fill(1)[0], scheduled_at: "2030-01-03T02:45:00Z" };
  assert.deepEqual(
    check(batch(2), [...fill(10), row]).proposed.map((x) => x.date),
    ["03/01/2030", "03/01/2030"],
  );
  assert.equal(
    check(batch(), Array.from({ length: 32 }, (_, i) => fill(10, i + 1)).flat()).proposed,
    null,
  );
});
