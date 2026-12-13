import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes, randomUUID, createHmac } from "node:crypto";
import { adapters, protect, unprotect } from "../src/lib/payment-adapters.server.ts";
import { receivePayment } from "../src/lib/payment-receiver.server.ts";
import {
  recommendedGateway,
  signedProviders,
  paymentGateways,
} from "../src/lib/payment-gateways.ts";
import {
  SALES_CONNECTION_PROVIDERS,
  SALES_PROVIDERS,
  parseSaleEvent,
} from "../src/lib/sales-events.ts";
process.env.PAYMENT_ENCRYPTION_KEY = randomBytes(32).toString("hex");
const id = randomUUID();
const secret = randomBytes(32).toString("hex");
const now = Math.floor(Date.now() / 1000);
const fixture = {
  event: "payment.confirmed",
  transaction_id: "fixture-1",
  external_id: "fixture-order",
  status: "paid",
  amount: 19.99,
  net_amount: 17.01,
  paid_at: new Date().toISOString(),
  user_id: "untrusted",
};
function sign(value, t = now, key = secret) {
  return (
    "t=" +
    t +
    ",v1=" +
    createHmac("sha256", key)
      .update(t + "." + JSON.stringify(value))
      .digest("hex")
  );
}
test("21 unique requested gateways, including separate AtomoPay v2", () => {
  assert.equal(paymentGateways.length, 21);
  assert.equal(new Set(paymentGateways.map((x) => x.id)).size, 21);
  assert.equal(signedProviders.includes("atomopay-v2"), false);
});
test("encrypted values are context-bound and tamper evident", () => {
  const value = protect(secret, id);
  assert.equal(unprotect(value, id), secret);
  assert.throws(() => unprotect(value, "other"));
  const bytes = Buffer.from(value, "base64");
  bytes[15] ^= 1;
  assert.throws(() => unprotect(bytes.toString("base64"), id));
});
for (const gateway of signedProviders.filter((id) => id !== "marcha")) {
  test(
    gateway +
      " authenticates fixtures and rejects replay, invalid data and cross-provider fallback",
    () => {
      const read = (value, header = sign(value)) =>
        adapters[gateway].read(Buffer.from(JSON.stringify(value)), header, secret, now * 1000);
      const pretty = Buffer.from(JSON.stringify(fixture, null, 2));
      assert.equal(adapters[gateway].read(pretty, sign(fixture), secret).kind, "unauthorized");
      const exact =
        "t=" +
        now +
        ",v1=" +
        createHmac("sha256", secret)
          .update(now + ".")
          .update(pretty)
          .digest("hex");
      assert.equal(adapters[gateway].read(pretty, exact, secret).kind, "payment.confirmed");
      assert.deepEqual(read(fixture), {
        kind: "payment.confirmed",
        status: "paid",
        amount: 1999,
        net: 1701,
        order: "fixture-order",
        transaction: "fixture-1",
        paidAt: fixture.paid_at,
      });
      assert.equal(parseSaleEvent(gateway, fixture).result, "invalid");
      for (const header of [
        null,
        "",
        sign(fixture, now - 301),
        sign(fixture, now + 301),
        sign(fixture, now, "wrong"),
        sign({ ...fixture, amount: 100 }),
      ])
        assert.equal(read(fixture, header).kind, "unauthorized");
      for (const patch of [
        { transaction_id: null },
        { amount: 0 },
        { amount: 1.111 },
        { amount: "1" },
        { currency: "USD" },
        { paid_at: "?" },
        { status: "pending" },
        { status: "canceled" },
        { status: "refunded" },
        { status: "unknown" },
      ])
        assert.equal(read({ ...fixture, ...patch }).kind, "invalid");
      for (const event of ["cashout.success", "cashout.failed"])
        assert.equal(read({ event }).kind, "ignored");
      for (const event of ["refund.completed", "new.event"])
        assert.equal(read({ event }).kind, "review");
    },
  );
  test(
    gateway +
      " receiver rejects bad requests, never trusts payload owner, preserves inbox on failure",
    async () => {
      const saved = new Map();
      const store = {
        reserve: async () => ({ id, gateway, revision: randomUUID(), secret }),
        reject: async () => {},
        save: async (c, event, digest, body, data) => {
          assert.equal(c.id, id);
          assert.equal(data.user_id, undefined);
          assert.deepEqual(
            JSON.parse(Buffer.from(unprotect(body, id + ":" + digest), "base64").toString()),
            fixture,
          );
          saved.set(digest, event);
          return digest;
        },
        process: async () => "processed",
      };
      const post = (
        body = JSON.stringify(fixture),
        type = "application/json",
        header = sign(fixture),
      ) =>
        receivePayment(
          new Request("https://fixture.invalid", {
            method: "POST",
            headers: { "content-type": type, "x-webhook-signature": header },
            body,
          }),
          id,
          store,
        ).then((r) => r.status);
      assert.equal(await post("!"), 401);
      assert.equal(await post(" ".repeat(131073)), 413);
      assert.equal(await post("{}", "text/plain"), 415);
      assert.equal(await post("{}"), 401);
      assert.equal(saved.size, 0);
      assert.equal(await post(), 200);
      assert.equal(await post(), 200);
      assert.equal(saved.size, 1);
      store.process = async () => {
        throw Error("fixture failure");
      };
      assert.equal(await post(), 503);
      assert.equal(saved.size, 1);
      store.reserve = async () => "limited";
      assert.equal(await post(), 503);
      store.reserve = async () => null;
      assert.equal(await post(), 401);
    },
  );
}

test("SyncPay continua recomendada entre as conexões manuais", () => {
  assert.ok(SALES_CONNECTION_PROVIDERS.includes(recommendedGateway));
  assert.equal(SALES_PROVIDERS[recommendedGateway], "SyncPay");
});

test("Marcha verifica o corpo original e contabiliza apenas Pix aprovado em centavos", async () => {
  const tx = {
    id: randomUUID(),
    method: "PIX",
    status: "APPROVED",
    gross_amount: 15000,
    net_amount: 14851,
    approved_at: new Date().toISOString(),
  };
  const order = { uuid: randomUUID(), status: "PAID" };
  const payload = { event: "payment.approved", data: { transaction: tx, order } };
  const raw = Buffer.from(JSON.stringify(payload));
  const signature = (bytes) => "sha256=" + createHmac("sha256", secret).update(bytes).digest("hex");
  const read = adapters.marcha.read;
  assert.equal(read(raw, signature(raw), secret).amount, 15000);
  assert.equal(
    read(Buffer.concat([raw, Buffer.from(" ")]), signature(raw), secret).kind,
    "unauthorized",
  );
  assert.equal(read(raw, null, secret).kind, "unauthorized");
  for (const change of [
    { status: "PENDING" },
    { gross_amount: 0 },
    { method: "CARD" },
    { approved_at: null },
  ]) {
    const bytes = Buffer.from(
      JSON.stringify({ ...payload, data: { order, transaction: { ...tx, ...change } } }),
    );
    assert.equal(read(bytes, signature(bytes), secret).kind, "invalid");
  }
  const seen = new Set();
  for (const attempt of [1, 2]) {
    const bytes = Buffer.from(JSON.stringify({ ...payload, delivery_attempt: attempt }));
    const response = await receivePayment(
      new Request("https://example.test", {
        method: "POST",
        headers: { "content-type": "application/json", "x-webhook-signature": signature(bytes) },
        body: bytes,
      }),
      id,
      {
        reserve: async () => ({ id, gateway: "marcha", secret }),
        save: async (_, kind, digest) => {
          assert.equal(kind, "payment.confirmed");
          seen.add(digest);
          return digest;
        },
        process: async () => "processed",
      },
    );
    assert.equal(response.status, 200);
  }
  assert.equal(seen.size, 1);
});
test("Chave de conexão protege somente a credencial correspondente", () => {
  const k = randomBytes(32),
    value = protect(secret, id, k);
  assert.equal(unprotect(value, id, k), secret);
  assert.throws(() => unprotect(value, id, randomBytes(32)));
});
