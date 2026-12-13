import assert from "node:assert/strict";
import test from "node:test";
import {
  sumAdTotals,
  metricChange,
  scaleHotComparisonSeries,
} from "../src/lib/scalehot-report-display.ts";

test("ScaleHot distinguishes an absent baseline from a real zero", () => {
  assert.equal(metricChange(0, 0), 0);
  assert.equal(metricChange(4, 0), null);
  assert.equal(metricChange(0, undefined), null);
  assert.equal(metricChange(undefined, 0), null);
  assert.equal(metricChange(-5, -10), 0.5);
});

test("chart data distinguishes unavailable observations from zero and preserves negative values", () => {
  assert.deepEqual(
    scaleHotComparisonSeries(["profit", "ctr"], { profit: -50, ctr: 0 }, { profit: 100 }),
    [
      { period: "Anterior", profit: 100, ctr: null },
      { period: "Selecionado", profit: -50, ctr: 0 },
    ],
  );
});

test("Meta insights keep monetary units, unique audiences and missing fields separate", () => {
  const row = {
    provider: "meta",
    currency: "BRL",
    timezone: "America/Sao_Paulo",
    metaTaxCents: 12,
    totals: {
      spend: 1.23,
      reach: 30,
      frequency: 2,
      clicks: 6,
      impressions: 60,
      leads: 0,
      metaValue: 2.46,
      metaPurchases: 1,
    },
  };
  const combined = sumAdTotals([row, { ...row, provider: "google" }]);
  assert.equal(combined.metaSpend, 123);
  assert.equal(combined.spend, 246);
  assert.equal(combined.metaRoas, 2);
  assert.equal(combined.metaPurchases, 1);
  assert.equal(combined.metaTaxCents, 12);
  assert.equal(combined.reach, 30);
  assert.equal(combined.leads, 0);
  assert.equal(combined.checkout, undefined);
  assert.equal(sumAdTotals([row, row]).reach, undefined);
  assert.equal(sumAdTotals([row, row]).frequency, undefined);
  assert.equal(sumAdTotals([row, { ...row, currency: "USD" }]).spend, undefined);
  assert.equal(sumAdTotals([row, { ...row, totals: null }]).metaValue, undefined);
  assert.equal(sumAdTotals([{ ...row, timezone: "UTC" }]).sameCalendar, false);
  assert.equal(sumAdTotals([{ ...row, totals: { spend: 0 } }]).spend, 0);
  assert.equal(sumAdTotals([{ ...row, totals: { spend: 0 } }]).metaRoas, undefined);
});
