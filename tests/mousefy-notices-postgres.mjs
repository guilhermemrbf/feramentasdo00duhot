import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(
  resolve(process.env.INTELLIGENCE_PG_TEST_DEPS || ".", "package.json"),
);
const { PGlite } = require("@electric-sql/pglite");
const db = new PGlite();
const migration = (name) =>
  readFile(new URL("../supabase/migrations/" + name, import.meta.url), "utf8");

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create schema private;
    create table auth.users (id uuid primary key default gen_random_uuid(), raw_user_meta_data jsonb);
    create table public.workspaces (id uuid primary key default gen_random_uuid(), owner_id uuid);
    create table public.instagram_accounts (
      id uuid primary key default gen_random_uuid(), workspace_id uuid, username text, connection_status text
    );
    create table private.instagram_analytics_sync (account_id uuid, followers bigint, issue text);
    create table private.instagram_analytics_media (account_id uuid, media_id text, kind text, views bigint);
    create table public.instagram_story_reminders (state text);
    create table public.sales_push_devices (id uuid primary key default gen_random_uuid(), user_id uuid);
    create function public.platform_approved_user(uuid) returns boolean language sql as 'select true';
    insert into auth.users(raw_user_meta_data) values ('{}'), ('{"mousehot_notice_preferences":{"automaticPost":false}}');
    insert into public.workspaces(owner_id) select id from auth.users;
    insert into public.instagram_accounts(workspace_id,username) select id,'perfil' from public.workspaces;
    insert into public.sales_push_devices(user_id) select id from auth.users;
    insert into private.instagram_analytics_sync(account_id,followers) select id,499 from public.instagram_accounts;
  `);
  await db.exec(await migration("20261130214516_alertas_automatic_post_relatorios.sql"));

  const notices = async () =>
    (
      await db.query(`
      select notice->>'type' as type, finished_at is not null as finished
      from private.mousefy_notice_outbox order by 1
    `)
    ).rows;

  await db.exec("update private.instagram_analytics_sync set issue = 'permission'");
  assert.deepEqual(await notices(), [{ type: "permission", finished: false }]);

  await db.exec(await migration("20261201170000silencia_push_permissao_metricas.sql"));
  await db.exec(`
    update private.instagram_analytics_sync set issue = null;
    update private.instagram_analytics_sync set issue = 'permission', followers = 500;
    update private.instagram_analytics_sync set issue = 'reconnect';
  `);
  assert.deepEqual(await notices(), [
    { type: "followers", finished: false },
    { type: "permission", finished: true },
    { type: "reconnect", finished: false },
  ]);
  assert.equal(
    (
      await db.query(
        "select count(*)::int as total from private.instagram_analytics_sync where followers = 500",
      )
    ).rows[0].total,
    2,
  );
  console.log(
    "Push PostgreSQL: permission backlog suppressed, reconnect and milestones preserved.",
  );
} finally {
  await db.close();
}
