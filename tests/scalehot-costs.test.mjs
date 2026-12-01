import test from "node:test";
import assert from "node:assert/strict";
import { saleCostContext, metaTaxWindow } from "../src/lib/scalehot-costs.ts";

test("reads a gateway product and explicit payment method for cost rules", () => {
  assert.deepEqual(
    saleCostContext("kiwify", {
      Product: { product_name: "Curso básico" },
      payment_method: "credit_card",
      is_subscription: true,
    }),
    { product: "Curso básico", payment: "credit_card", recurring: null },
  );
  assert.deepEqual(
    saleCostContext("syncpay", {
      transaction: { product_name: "Assinatura", payment_method: "PIX", is_renewal: true },
    }),
    { product: "Assinatura", payment: "pix", recurring: true },
  );
  assert.deepEqual(saleCostContext("custom", { product_name: "Curso", payment_method: "boleto" }), {
    product: "Curso",
    payment: "boleto",
    recurring: null,
  });
});

test("Meta rate versions only apply to full calendar days after a configuration change", () => {
  const range = { since: "2026-11-01", until: "2026-11-30" };
  assert.deepEqual(metaTaxWindow(range, "2026-11-09T18:00:00Z", "2026-11-19T13:00:00Z"), {
    since: "2026-11-10",
    until: "2026-11-19",
  });
  assert.equal(metaTaxWindow(range, "2026-11-30T18:00:00Z", null), null);
});
