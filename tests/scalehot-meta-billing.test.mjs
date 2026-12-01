import assert from "node:assert/strict";
import test from "node:test";
import { forecastMetaBilling, readMetaBillingSnapshot } from "../src/lib/tracking/meta-billing.ts";

test("separa valor devido e limite total em unidades monetárias inteiras", () => {
  const snapshot = readMetaBillingSnapshot({
    currency: "BRL",
    balance: "42000",
    amount_spent: "24000",
    spend_cap: "100000",
  });
  assert.deepEqual(snapshot, {
    currency: "BRL",
    dueMinor: 42000,
    spentMinor: 24000,
    spendCapMinor: 100000,
  });
  assert.deepEqual(readMetaBillingSnapshot({ currency: "BRL", balance: "0", spend_cap: "0" }), {
    currency: "BRL",
    dueMinor: 0,
    spentMinor: null,
    spendCapMinor: null,
  });
});

test("prevê com consumo medido e retorna a faixa mais alta alcançada", () => {
  const forecast = forecastMetaBilling({
    mode: "automatic",
    dueMinor: 42000,
    manualMinor: 50000,
    dailySpendMinor: 24000,
  });
  assert.equal(forecast.remainingMinor, 8000);
  assert.equal(forecast.hours, 8);
  assert.equal(forecast.alert, 70);
  assert.deepEqual(
    [34000, 36000, 43000, 48000, 50000].map(
      (dueMinor) =>
        forecastMetaBilling({
          mode: "automatic",
          dueMinor,
          manualMinor: 50000,
          dailySpendMinor: 24000,
        }).alert,
    ),
    [null, 70, 85, 95, 100],
  );
});

test("ignora saldo devido ao prever pré-pago e mantém faltas explícitas", () => {
  const forecast = forecastMetaBilling({
    mode: "prepaid",
    dueMinor: 990000,
    manualMinor: 12000,
    dailySpendMinor: 24000,
  });
  assert.equal(forecast.hours, 12);
  assert.equal(forecast.alert, 12);
  assert.equal(
    forecastMetaBilling({
      mode: "prepaid",
      dueMinor: 12000,
      manualMinor: null,
      dailySpendMinor: 24000,
    }).hours,
    null,
  );
  assert.equal(
    forecastMetaBilling({
      mode: "automatic",
      dueMinor: 42000,
      manualMinor: 50000,
      dailySpendMinor: 0,
    }).hours,
    null,
  );
});
