import assert from "node:assert/strict";
import test from "node:test";
import { salesPushPayload } from "../src/lib/sales-push.ts";

test("the device test identifies a simulated approval and keeps the sales notification title", () => {
  const real = salesPushPayload("sale-fixture");
  const sample = salesPushPayload();
  assert.equal(real.title, sample.title);
  assert.equal(real.tag, "sale-fixture");
  assert.equal(real.kind, "sale_approved");
  assert.match(real.title, /^Venda aprovada/);
  assert.match(sample.body, /teste/i);
  assert.doesNotMatch(real.body, /teste/i);
});
