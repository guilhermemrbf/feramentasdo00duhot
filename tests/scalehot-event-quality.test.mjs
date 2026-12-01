import assert from "node:assert/strict";
import test from "node:test";
import { metaQualityFields, metaQualityScore } from "../src/lib/meta-ads/event-quality.ts";

test("records field names from a delivered payload without recording their values", () => {
  assert.deepEqual(
    metaQualityFields({
      event_id: "private-event-id",
      event_source_url: "https://example.test/checkout",
      user_data: {
        fbc: "private-click-id",
        fbp: "",
        em: ["", "private-hash"],
        ph: [null, ""],
        client_ip_address: null,
        unsupported: "private-data",
      },
    }),
    ["event_id", "event_source_url", "fbc", "em"],
  );
});

test("scores per-field coverage from the whole sample and distinguishes no sample from zero", () => {
  assert.equal(metaQualityScore(0, {}), null);
  assert.equal(metaQualityScore(1, {}), 0);
  assert.equal(metaQualityScore(2, { event_id: 2, fbc: 1, em: 1 }), 22);
});
