import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes, randomUUID } from "node:crypto";
import { receivePayment } from "../src/lib/payment-receiver.server.ts";
process.env.PAYMENT_ENCRYPTION_KEY = randomBytes(32).toString("hex");
for (const gateway of ["tribopay", "atomopay"]) {
  test(
    gateway + " confirms status from the provider, rejects mismatched and malformed notifications",
    async () => {
      const id = randomUUID(),
        secret = randomUUID();
      const fixture = {
        transaction_hash: "fixture123",
        status: "paid",
        amount: 1234,
        payment_method: "pix",
        paid_at: "2025-01-20T10:15:00Z",
      };
      const result = {
        hash: "fixture123",
        status: "paid",
        amount: 1234,
        payment_method: "pix",
        paid_at: fixture.paid_at,
        customer: { name: "fixture" },
        cart: [{ product_hash: "item1" }],
      };
      const saved = [];
      let calls = 0;
      const send = async (input = fixture, answer = result, http = 200) => {
        const store = {
          reserve: async () => ({ id, gateway, revision: randomUUID(), secret }),
          reject: async () => {},
          fetchTransaction: async (url, options) => {
            calls++;
            assert.equal(url.origin, "https://api." + gateway + ".com.br");
            assert.equal(url.pathname, "/api/public/v1/transactions/fixture123");
            assert.equal(url.searchParams.get("api_token"), secret);
            assert.equal(options.redirect, "error");
            return Response.json({ success: true, data: answer }, { status: http });
          },
          save: async (c, event, digest, encrypted, data) => {
            saved.push({ event, digest, data });
            return digest;
          },
          process: async () => "processed",
        };
        return (
          await receivePayment(
            new Request("https://fixture.invalid", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(input),
            }),
            id,
            store,
          )
        ).status;
      };
      assert.equal(await send({ transaction_hash: "../evil" }), 422);
      assert.equal(calls, 0);
      assert.equal(await send(fixture, { ...result, hash: "other" }), 422);
      assert.equal(await send(fixture, { ...result, amount: 123 }), 422);
      assert.equal(await send(fixture, { ...result, currency: "USD" }), 422);
      assert.equal(await send(fixture, result, 500), 503);
      assert.equal(await send(fixture, result, 404), 422);
      assert.equal(saved.length, 0);
      for (const status of ["pending", "canceled", "paid", "refunded"]) {
        assert.equal(await send({ ...fixture, user_id: "other" }, { ...result, status }), 200);
        const last = saved.at(-1);
        assert.equal(last.data.status, status);
        assert.equal(last.data.product, "item1");
        assert.equal(last.data.customer, undefined);
        assert.equal(last.data.user_id, undefined);
        assert.equal(last.data.amount, 1234);
      }
      assert.equal(new Set(saved.map((s) => s.digest)).size, 4);
      assert.equal(await send(), 200);
      assert.equal(saved.at(-1).digest, saved[2].digest);
      assert.equal(await send(fixture, { ...result, status: "somethingnew" }), 422);
      assert.equal(await send(fixture, { ...result, paid_at: null }), 422);
    },
  );
}
