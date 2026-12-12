import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { receivePayment } from "../src/lib/payment-receiver.server.ts";
import { randomUUID, randomBytes, createHmac } from "node:crypto";
const require = createRequire(
  resolve(process.env.INTELLIGENCE_PG_TEST_DEPS || ".", "package.json"),
);
const { PGlite } = require("@electric-sql/pglite");
process.env.PAYMENT_ENCRYPTION_KEY = randomBytes(32).toString("hex");
const db = new PGlite();
const owner = randomUUID(),
  other = randomUUID();
const scalar = async (sql, params = []) => Object.values((await db.query(sql, params)).rows[0])[0];
try {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
 create schema auth; create table auth.users(id uuid primary key);
 insert into auth.users values ('${owner}'),('${other}');
 create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
 create function public.platform_approved_user(uuid) returns boolean language sql as $$ select true $$;
 create function public.platform_is_approved() returns boolean language sql as $$ select true $$;`);
  for (const file of [
    "20261122213000_scalehot_sales.sql",
    "20261123120000_scalehot_attribution.sql",
    "20261212183044integracoes_pagamento.sql",
    "20261212230500consultas_pagamento.sql",
  ])
    await db.exec(
      await readFile(new URL("../supabase/migrations/" + file, import.meta.url), "utf8"),
    );
  for (const [index, gateway] of ["atenaspay", "tichupay", "gothampay"].entries()) {
    const id = randomUUID(),
      source = randomUUID(),
      fingerprint = randomUUID();
    const connect = (user, rotate, fp = fingerprint) =>
      db.query("select payment_connect($1,$2,$3,'fixture',$4,'fixture',$5,$6)", [
        user,
        id,
        gateway,
        String(index + 1).repeat(64),
        fp,
        rotate,
      ]);
    await db.exec("set role service_role");
    await connect(owner, false);
    await assert.rejects(connect(other, true));
    const revision = await scalar("select revision from payment_integrations where id=$1", [id]);
    await db.exec("reset role");
    await db.query(
      "insert into sales_tracking_sources(id,user_id,link_id,origin,secret_hash) values($1,$2,$3,'https://example.test',$4)",
      [source, owner, id, String(index + 1).repeat(64)],
    );
    await db.query(
      "insert into sales_tracking_clicks(token_hash,source_id,utm_source,utm_campaign) values($1,$2,'facebook','fixture-campaign')",
      [String(index + 1).repeat(64), source],
    );
    await db.query(
      "insert into sales_tracking_orders(link_id,external_id,source_id,token_hash) values($1,'order-1',$2,$3)",
      [id, source, String(index + 1).repeat(64)],
    );
    await db.exec("set role service_role");
    const receive = (key, kind = "payment.confirmed") =>
      scalar("select payment_receive($1,$2,$3,$4,'encrypted',$5)", [
        id,
        revision,
        kind,
        key,
        {
          transaction: key,
          order: key === "tx1" ? "order-1" : null,
          amount: 2000,
          net: 1800,
          paidAt: new Date().toISOString(),
          status: "paid",
        },
      ]);
    const processEvent = (event, user = owner) =>
      scalar("select payment_process($1,$2,$3)", [event, id, user]);
    const tx = await receive("tx1");
    assert.equal(await processEvent(tx, other), null);
    assert.equal((await processEvent(tx)).status, "processed");
    assert.equal(await receive("tx1"), tx);
    assert.equal((await processEvent(tx)).sale, undefined);
    assert.equal(
      await scalar("select deliveries from payment_webhook_events where id=$1", [tx]),
      2,
    );
    assert.equal(
      await scalar("select attribution_id from payment_transactions where raw_event_id=$1", [tx]),
      source,
    );
    assert.equal(
      (await processEvent(await receive("refund", "refund.completed"))).status,
      "review",
    );
    assert.equal((await processEvent(await receive("cash", "cashout.failed"))).status, "ignored");
    await db.exec("reset role");
    assert.equal(await scalar("select count(*)::int from sales_events where link_id=$1", [id]), 1);
    await db.exec(
      "alter table sales_events add constraint fixture_failure check(amount_cents<1) not valid; set role service_role",
    );
    const failed = await receive("tx2");
    assert.equal((await processEvent(failed)).status, "failed");
    await db.exec(
      "reset role; alter table sales_events drop constraint fixture_failure; set role service_role",
    );
    assert.equal((await processEvent(failed)).status, "processed");
    assert.equal(
      await scalar("select attribution_id from payment_transactions where raw_event_id=$1", [
        failed,
      ]),
      null,
    );
    assert.equal(
      await scalar("select count(*)::int from payment_event_attempts where event_id=$1", [failed]),
      2,
    );
    const secret = randomUUID();
    const deliver = async (event) => {
      const time = Math.floor(Date.now() / 1000);
      const body = JSON.stringify(event, null, 2);
      const signature = createHmac("sha256", secret)
        .update(time + "." + body)
        .digest("hex");
      const req = new Request("https://fixture.invalid", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-webhook-signature": "t=" + time + ",v1=" + signature,
        },
        body,
      });
      return (
        await receivePayment(req, id, {
          reserve: async () => {
            assert.equal(await scalar("select payment_reserve($1)", [id]), "ok");
            return { id, gateway, revision, secret };
          },
          reject: async () => {},
          save: async (c, kind, digest, encrypted, normalized) =>
            scalar("select payment_receive($1,$2,$3,$4,$5,$6)", [
              id,
              c.revision,
              kind,
              digest,
              encrypted,
              normalized,
            ]),
          process: async (eventId) => (await processEvent(eventId)).status,
        })
      ).status;
    };
    const payment = {
      event: "payment.confirmed",
      transaction_id: "fixture-3",
      amount: 10.01,
      status: "paid",
      paid_at: new Date().toISOString(),
      user_id: other,
    };
    assert.equal(await deliver(payment), 200);
    assert.equal(await deliver(payment), 200);
    assert.equal(await deliver({ ...payment, status: "pending" }), 422);
    assert.equal(await deliver({ ...payment, event: "refund.completed" }), 200);
    assert.equal(
      await scalar(
        "select count(*)::int from payment_transactions where integration_id=$1 and user_id=$2 and external_transaction_id='fixture-3' and payment_status='paid' and amount_cents=1001",
        [id, owner],
      ),
      1,
    );
    await db.query(
      "update payment_integrations set requests=120,minute_start=date_trunc('minute',now()) where id=$1",
      [id],
    );
    assert.equal(await scalar("select payment_reserve($1)", [id]), "limited");
    await connect(owner, true, randomUUID());
    assert.equal(await receive("stale"), null);
    await db.exec("reset role; set role authenticated");
    await assert.rejects(db.query("select * from payment_integrations"));
    await assert.rejects(processEvent(tx));
    await db.exec("reset role");
  }
  for (const gateway of ["tribopay", "atomopay"]) {
    const id = randomUUID();
    await db.exec("set role service_role");
    await db.query("select payment_connect($1,$2,$3,'fixture',$4,'fixture',$5,false)", [
      owner,
      id,
      gateway,
      randomBytes(32).toString("hex"),
      randomUUID(),
    ]);
    const revision = await scalar("select revision from payment_integrations where id=$1", [id]);
    async function apply(status, tx = "tx", key = status, amount = 2000) {
      const event = await scalar("select payment_receive($1,$2,$3,$4,'encrypted',$5)", [
        id,
        revision,
        "lookup." + status,
        tx + key,
        {
          transaction: tx,
          status,
          amount,
          product: "item",
          paidAt: ["paid", "refunded"].includes(status) ? new Date().toISOString() : null,
        },
      ]);
      assert.equal(await scalar("select payment_process($1,$2,$3)", [event, id, other]), null);
      return scalar("select payment_process($1,$2,$3)", [event, id, owner]);
    }
    assert.equal((await apply("pending")).status, "processed");
    assert.equal((await apply("paid")).status, "processed");
    assert.equal((await apply("paid")).sale, undefined);
    assert.equal((await apply("canceled")).status, "ignored");
    assert.equal((await apply("refunded", "tx", "bad", 20)).status, "failed");
    assert.equal((await apply("refunded")).status, "processed");
    assert.equal((await apply("paid", "tx", "late")).status, "ignored");
    assert.equal((await apply("refunded", "first")).status, "processed");
    assert.equal((await apply("paid", "first")).status, "ignored");
    assert.equal((await apply("canceled", "cancel")).status, "processed");
    assert.equal((await apply("pending", "cancel")).status, "ignored");
    assert.equal(
      await scalar(
        "select count(*)::int from payment_transactions where integration_id=$1 and payment_status='refunded' and product_id='item'",
        [id],
      ),
      2,
    );
    await db.exec("reset role");
    for (const kind of ["approved", "reversed"]) {
      assert.equal(
        await scalar(
          "select count(*)::int from sales_events where link_id=$1 and kind=$2 and amount_cents=2000",
          [id, kind],
        ),
        1,
      );
    }
  }
  console.log("TriboPay e AtomoPay: reembolsos, cancelamento e ordem validados.");
  console.log(
    "3 provedores: isolamento, rotação, duplicatas, atribuição, falha e reprocessamento aprovados.",
  );
} finally {
  await db.close();
}
