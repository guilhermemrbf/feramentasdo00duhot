import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
const require = createRequire(
  resolve(process.env.INTELLIGENCE_PG_TEST_DEPS || ".", "package.json"),
);
const { PGlite } = require("@electric-sql/pglite");
const db = new PGlite();
const owner = "10000000-0000-0000-0000-000000000001";
const other = "10000000-0000-0000-0000-000000000002";
const account = "act_123";
try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema private; create schema cron;
    create function cron.schedule(text,text,text) returns bigint language sql as $$select 1::bigint$$;
    create function public.platform_approved_user(uuid) returns boolean language sql as $$select true$$;
    create table public.sales_meta_ads_connections(user_id uuid primary key, accounts jsonb);
    insert into public.sales_meta_ads_connections values
      ('${owner}', '[{"id":"${account}"}]'), ('${other}', '[]');
  `);
  await db.exec(
    await readFile(
      new URL(
        "../supabase/migrations/20261201165200monitoramento_cobranca_meta.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  await db.exec(`
    insert into public.scalehot_meta_billing_monitor(user_id,account_id,mode,enabled,due_at)
      values ('${owner}','${account}','automatic',true,now()-interval '1 second'),
        ('${other}','${account}','automatic',true,now()-interval '1 hour');
  `);
  await db.exec("set role authenticated");
  await assert.rejects(
    db.query("select * from public.scalehot_meta_billing_claim()"),
    /permission denied/,
  );
  await assert.rejects(
    db.query("select * from public.scalehot_meta_billing_monitor"),
    /permission denied/,
  );
  await db.exec("reset role");
  async function cycle(level, cap, snapshot = { available: { automatic: true, spend_cap: true } }) {
    await db.exec(
      `update public.scalehot_meta_billing_monitor set due_at=now()-interval '1 second' where user_id='${owner}'`,
    );
    const job = (await db.query("select * from public.scalehot_meta_billing_claim()")).rows[0];
    assert.equal(job.user_id, owner);
    assert.equal(
      (await db.query("select * from public.scalehot_meta_billing_claim()")).rows.length,
      0,
    );
    assert.equal(
      (
        await db.query("select public.scalehot_meta_billing_finish($1,$2,$3,$4,$5,$6) as success", [
          job.user_id,
          job.account_id,
          job.lease,
          snapshot,
          level,
          cap,
        ])
      ).rows[0].success,
      true,
    );
    return (
      await db.query("select public.scalehot_meta_billing_alerts($1,$2) as alerts", [
        owner,
        account,
      ])
    ).rows[0].alerts;
  }
  assert.equal((await cycle(70, null)).length, 1);
  assert.equal((await cycle(70, null)).length, 1);
  assert.equal((await cycle(85, 95)).length, 3);
  const failed = await cycle(null, null, null);
  assert.equal(failed.filter(({ resolved_at }) => !resolved_at).length, 3);
  const normal = await cycle(null, null);
  assert.ok(normal.every(({ resolved_at }) => resolved_at));
  assert.equal((await cycle(70, null)).length, 4);
  assert.deepEqual(
    (
      await db.query("select public.scalehot_meta_billing_alerts($1,$2) as alerts", [
        other,
        account,
      ])
    ).rows[0].alerts,
    [],
  );
  console.log(
    "Billing SQL: worker leases, access, deduplication, stale evidence and rearming verified.",
  );
} finally {
  await db.close();
}
