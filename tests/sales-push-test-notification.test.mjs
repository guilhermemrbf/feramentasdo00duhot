import assert from "node:assert/strict";
import test from "node:test";
import { salesPushPayload } from "../src/lib/sales-push.ts";

const sale = { amount_cents: 1990, net_cents: 1690, product_name: "Oferta VIP" };
const prefs = (salesAmount, showProduct = false) => ({
  mousehot_notice_preferences: { salesAmount, showProduct },
});
const normalized = (body) => body.replace(/\s/g, " ");

test("approved sales follow the ScaleHot format and show the actual gross amount", () => {
  const real = salesPushPayload("sale-fixture", sale, prefs("gross"));
  assert.equal(real.title, "💰 Venda Aprovada!");
  assert.equal(normalized(real.body), "R$ 19,90");
  assert.equal(real.tag, "sale-fixture");
  assert.equal(real.kind, "sale_approved");
});

test("the device test is explicitly simulated and includes an example amount", () => {
  const sample = salesPushPayload();
  assert.equal(sample.title, "💰 Venda Aprovada!");
  assert.match(normalized(sample.body), /R\$ 19,90/);
  assert.match(sample.body, /teste/i);
  assert.match(sample.body, /Nenhuma venda foi registrada/);
});

test("net and hidden preferences are respected and missing net is clearly labeled", () => {
  assert.equal(normalized(salesPushPayload("sale", sale, prefs("net")).body), "R$ 16,90");
  assert.doesNotMatch(salesPushPayload("sale", sale, prefs("hidden")).body, /R\$/);
  assert.match(
    normalized(salesPushPayload("sale", { ...sale, net_cents: null }, prefs("net")).body),
    /R\$ 19,90.*bruto/i,
  );
  assert.equal(
    normalized(salesPushPayload("sale", { ...sale, net_cents: 0 }, prefs("net")).body),
    "R$ 0,00",
  );
});

test("product is included only when enabled and actually recorded", () => {
  assert.match(salesPushPayload("sale", sale, prefs("gross", true)).body, /Oferta VIP/);
  assert.doesNotMatch(salesPushPayload("sale", sale, prefs("gross")).body, /Oferta VIP/);
  assert.doesNotMatch(
    salesPushPayload("sale", { ...sale, product_name: null }, prefs("gross", true)).body,
    /undefined|null/,
  );
});

test("a real event without a valid amount never receives a simulated value", () => {
  assert.doesNotMatch(salesPushPayload("sale").body, /R\$|teste/i);
  assert.doesNotMatch(
    salesPushPayload("sale", { ...sale, amount_cents: NaN }, prefs("gross")).body,
    /R\$|NaN/i,
  );
});
