import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(
  resolve(process.env.INTELLIGENCE_PG_TEST_DEPS || ".", "package.json"),
);
const { PGlite } = require("@electric-sql/pglite");
const db = new PGlite();
const owner = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const link = "00000000-0000-4000-8000-000000000003";
const secret = "a".repeat(64);

try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    insert into auth.users values ('${owner}'), ('${other}');
    create function auth.uid() returns uuid language sql as $$
      select nullif(current_setting('test.user_id',true),'')::uuid
    $$;
    create function public.platform_approved_user(p_user uuid) returns boolean language sql as $$
      select p_user in ('${owner}'::uuid,'${other}'::uuid)
    $$;
    create function public.platform_is_approved() returns boolean language sql as $$
      select public.platform_approved_user(auth.uid())
    $$;
    grant usage on schema auth to authenticated;
  `);
  for (const filename of [
    "20261122213000_scalehot_sales.sql",
    "20261123120000_scalehot_attribution.sql",
    "20261124223000_scalehot_operation.sql",
    "20261130235501regras_custos_mousefy.sql",
  ]) {
    await db.exec(
      await readFile(new URL("../supabase/migrations/" + filename, import.meta.url), "utf8"),
    );
  }
  await db.query(
    "insert into sales_webhook_links(id,user_id,provider,label,secret_hash) values ($1,$2,'syncpay','Loja',$3)",
    [link, owner, secret],
  );
  const read = async (statement, parameters = []) =>
    (await db.query(statement, parameters)).rows[0];
  const asUser = (user) => db.query("select set_config('test.user_id',$1,false)", [user]);
  const saveRule = (previous, attributes) =>
    read("select scalehot_save_cost_rule($1,$2) as id", [previous, attributes]);
  const sale = (id, occurred, payment, renewal = null) =>
    read(
      "select * from scalehot_record_cost_event($1,$2,$3,'approved',10000,8000,$4,'Curso',$5,$6)",
      [link, secret, id, occurred, payment, renewal],
    );
  const date = (
    await read("select (clock_timestamp() at time zone 'America/Sao_Paulo')::date::text as day")
  ).day;
  const report = async () =>
    (await read("select scalehot_operation_report($1,$1) as report", [date])).report;
  await asUser(owner);
  await sale("historical", null, "pix");
  await db.exec("set role authenticated");
  await db.query(
    "insert into scalehot_costs(kind,label,occurred_on,cents) values ('fee','Legado',$1,500)",
    [date],
  );
  const fee = {
    kind: "fee",
    label: "Intermediação",
    mode: "percent",
    base: "commission",
    payment: "pix",
    amount: 1000,
  };
  const original = await saveRule(null, fee);
  const fixedTax = await saveRule(null, {
    kind: "tax",
    label: "Fixo",
    mode: "fixed",
    base: "revenue",
    amount: 300,
  });
  const product = await saveRule(null, {
    kind: "product",
    label: "Curso",
    mode: "fixed",
    product: "Curso",
    recurrence: "initial",
    amount: 400,
  });
  await saveRule(null, {
    kind: "recurrence",
    label: "Curso",
    product: "Curso",
    recurrence: "monthly",
  });
  assert.deepEqual((await db.query("select * from scalehot_cost_products()")).rows, [
    { name: "Curso" },
  ]);
  await db.exec("reset role");
  await sale("first", null, "pix", false);
  await sale("renewal", null, "credit_card", true);
  await sale("historical-replay", "2020-01-01T15:00:00Z", "pix");
  assert.equal((await sale("historical", null, "credit_card", true)).outcome, "duplicate");
  await db.exec("set role authenticated");
  assert.equal((await report()).fee_cents, 1300);
  assert.equal((await report()).tax_cents, 600);
  assert.equal((await report()).product_cost_cents, 400);
  assert.equal(
    (await read("select scalehot_operation_report('2020-01-01','2020-01-01') as report")).report
      .fee_cents,
    0,
  );
  await saveRule(original.id, { ...fee, amount: 500 });
  await saveRule(fixedTax.id, null);
  await saveRule(product.id, null);
  await db.exec("reset role");
  await sale("after", null, "pix");
  await db.exec("set role authenticated");
  assert.equal((await report()).fee_cents, 1700);
  assert.equal((await report()).tax_cents, 600);
  assert.equal((await report()).product_cost_cents, 400);
  await db.query(
    "insert into scalehot_costs(kind,label,occurred_on,cents,category) values ('expense','Único',$1,700,'Equipe')",
    [date],
  );
  const recurring = await read("select scalehot_save_recurring_expense(null,$1) as id", [
    {
      label: "Recorrente",
      category: "Equipe",
      cents: 1000,
      starts_on: "2020-01-01",
      due_day: 31,
    },
  ]);
  const february = await read(`
    select (date_trunc('year', clock_timestamp()) + interval '1 year 1 month')::date::text as first,
      (date_trunc('year', clock_timestamp()) + interval '1 year 2 months' - interval '1 day')::date::text as last
  `);
  const occurrence = await read("select * from scalehot_expense_occurrences($1,$2)", [
    february.first,
    february.last,
  ]);
  assert.equal(occurrence.id, recurring.id);
  assert.equal(occurrence.occurred_on.toISOString().slice(0, 10), february.last);
  assert.equal((await report()).expense_cents, 700);
  await asUser(other);
  assert.equal((await report()).fee_cents, 0);
  assert.equal((await report()).expense_cents, 0);
  assert.equal((await db.query("select * from scalehot_cost_rules")).rows.length, 0);
  await assert.rejects(saveRule(original.id, fee), /Inactive rule/);
  console.log("Financial rules and expense occurrences passed against PostgreSQL WASM.");
} finally {
  await db.close();
}
