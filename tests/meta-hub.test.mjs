import test from "node:test";
import assert from "node:assert/strict";
import { metaHandoff, validMetaHandoff, mergeMetaAccounts } from "../src/lib/tracking/meta-hub.ts";

const key = Buffer.alloc(32, 3);
const now = 1796070000000;

test("a Meta handoff is owner-bound, expires and rejects modification", () => {
  const link = metaHandoff(key, "owner", now);
  assert.equal(validMetaHandoff(key, "owner", link, now), true);
  assert.equal(validMetaHandoff(key, "other", link, now), false);
  assert.equal(validMetaHandoff(key, "owner", link.slice(0, -2) + "AA", now), false);
  assert.equal(validMetaHandoff(key, "owner", link, now + 10 * 60_000), false);
  assert.equal(validMetaHandoff(key, "owner", link, now - 20 * 60_000), false);
});

test("active accounts are deduplicated across profiles and excluded when unavailable", () => {
  const a = { id: "act_1", name: "A", currency: "BRL", timezone: "UTC", active: true };
  const b = { ...a, id: "act_2", active: false };
  assert.deepEqual(mergeMetaAccounts([{ accounts: [a, b] }, { accounts: [a] }], [a.id, b.id]), [a]);
  assert.deepEqual(mergeMetaAccounts([{ accounts: [a] }], []), []);
});
