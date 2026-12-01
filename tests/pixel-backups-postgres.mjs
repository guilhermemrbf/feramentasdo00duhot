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
const unapproved = "00000000-0000-4000-8000-000000000003";
const ownerLink = "00000000-0000-4000-8000-000000000004";
const otherLink = "00000000-0000-4000-8000-000000000005";
const ownerKey = "a".repeat(64);
const otherKey = "b".repeat(64);
const originalTime = "2026-11-28T12:30:00.000Z";

const list = async () =>
  (await db.query("select mousefy_list_pixel_backups() as result")).rows[0].result;
const create = async (name, products) =>
  (await db.query("select mousefy_create_pixel_backup($1,$2) as result", [name, products])).rows[0]
    .result;
const importEvents = async (id) =>
  (await db.query("select mousefy_import_pixel_backup_events($1) as result", [id])).rows[0].result;
const record = async (link, key, transaction, product, kind = "approved", amount = 4500) =>
  (
    await db.query(
      "select * from scalehot_record_cost_event($1,$2,$3,$4,$5,4200,$6,$7,null,null)",
      [link, key, transaction, kind, amount, originalTime, product],
    )
  ).rows[0];
const useRole = async (role, user = "") => {
  await db.exec("reset role");
  await db.query("select set_config('test.user_id',$1,false)", [user]);
  await db.exec("set role " + role);
};

try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    insert into auth.users values ('${owner}'), ('${other}'), ('${unapproved}');
    create function auth.uid() returns uuid language sql as $$
      select nullif(current_setting('test.user_id', true), '')::uuid
    $$;
    create function public.platform_approved_user(p_user uuid) returns boolean language sql as $$
      select p_user in ('${owner}'::uuid, '${other}'::uuid)
    $$;
    create function public.platform_is_approved() returns boolean language sql as $$
      select public.platform_approved_user(auth.uid())
    $$;
    grant usage on schema auth to authenticated;
  `);
  for (const name of [
    "20261122213000_scalehot_sales",
    "20261124223000_scalehot_operation",
    "20261130235501regras_custos_mousefy",
    "20261130235503backups_pixel_mousefy",
  ]) {
    await db.exec(
      await readFile(new URL("../supabase/migrations/" + name + ".sql", import.meta.url), "utf8"),
    );
  }
  await db.query(
    "insert into sales_webhook_links(id,user_id,provider,label,secret_hash) values ($1,$2,'custom','Loja',$3), ($4,$5,'custom','Loja',$6)",
    [ownerLink, owner, ownerKey, otherLink, other, otherKey],
  );
  await useRole("service_role");
  const historical = await record(ownerLink, ownerKey, "old-checkout", "Curso");
  await record(otherLink, otherKey, "other-checkout", "Curso");
  await record(otherLink, otherKey, "other-product", "Exclusivo");
  await record(ownerLink, ownerKey, "untagged-checkout", null);

  await useRole("authenticated", owner);
  assert.deepEqual(await list(), { backups: [], products: ["Curso"] });
  await assert.rejects(create("Sem produto", []), { code: "22023" });
  await assert.rejects(create("Produto alheio", ["Exclusivo"]), { code: "22023" });
  const id = await create("  Backup da operação  ", ["Curso", "Curso"]);
  const snapshot = await list();
  assert.deepEqual(snapshot.backups, [
    {
      id,
      name: "Backup da operação",
      products: ["Curso"],
      createdAt: snapshot.backups[0].createdAt,
      eventCount: 0,
    },
  ]);
  assert.ok(Number.isFinite(Date.parse(snapshot.backups[0].createdAt)));
  assert.equal(await importEvents(id), 1);
  assert.equal(await importEvents(id), 0);
  await assert.rejects(db.query("select * from mousefy_pixel_backup_events"), { code: "42501" });

  await useRole("service_role");
  const live = await record(ownerLink, ownerKey, "new-checkout", "Curso");
  assert.equal(
    await record(ownerLink, ownerKey, "new-checkout", "Curso", "approved", 9900).then(
      ({ outcome }) => outcome,
    ),
    "duplicate",
  );
  await record(ownerLink, ownerKey, "new-checkout", "Curso", "reversed");
  await record(ownerLink, ownerKey, "different-product", "Aula");
  await record(otherLink, otherKey, "other-live-checkout", "Curso");

  await useRole("authenticated", owner);
  assert.equal((await list()).backups[0].eventCount, 2);
  assert.equal(await importEvents(id), 0);

  await useRole("authenticated", other);
  assert.deepEqual(await list(), { backups: [], products: ["Curso", "Exclusivo"] });
  await assert.rejects(importEvents(id), { code: "P0002" });
  await useRole("authenticated", unapproved);
  await assert.rejects(list(), { code: "42501" });
  await useRole("anon");
  await assert.rejects(list(), { code: "42501" });

  await db.exec("reset role");
  const rows = (
    await db.query(
      "select sale_event_id, product_name, occurred_at, amount_cents from mousefy_pixel_backup_events where backup_id = $1",
      [id],
    )
  ).rows;
  assert.equal(rows.length, 2);
  assert.deepEqual(
    new Set(rows.map((row) => row.sale_event_id)),
    new Set([historical.event_id, live.event_id]),
  );
  for (const row of rows) {
    assert.equal(row.product_name, "Curso");
    assert.equal(row.occurred_at.toISOString(), originalTime);
    assert.equal(Number(row.amount_cents), 4500);
  }
  console.log("Mousefy Pixel Backups SQL passed");
} finally {
  await db.close();
}
