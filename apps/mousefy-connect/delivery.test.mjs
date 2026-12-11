import { test } from "node:test";
import assert from "node:assert/strict";
import { acceptBatch, scopeKey } from "./delivery.mjs";
import { demoBatch, markScheduled } from "./core.mjs";

test("deliveries are separated by account and retries preserve a confirmation", () => {
  const now = Date.now();
  const first = demoBatch(now);
  const second = {
    ...first,
    accountId: "ig-other",
    username: "outro_perfil",
    items: first.items.map((item) => ({ ...item, accountId: "ig-other" })),
  };
  const a = acceptBatch(null, first, now);
  const confirmed = markScheduled(a, a.items[0].id, a.username);
  const retry = acceptBatch(confirmed, first, now);
  assert.equal(retry.items[0].status, "scheduled-reported");
  assert.notEqual(scopeKey(first), scopeKey(second));
  assert.throws(() => acceptBatch(confirmed, second, now), /conta/i);
  const edited = { ...first, items: [{ ...first.items[0], link: "https://example.org/" }] };
  assert.throws(() => acceptBatch(confirmed, edited, now), /confirmado/i);
});
