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
    create table public.instagram_story_reminders (
      id uuid primary key default gen_random_uuid(), workspace_id uuid, instagram_account_id uuid, state text
    );
    create table public.posts (
      id uuid primary key default gen_random_uuid(), workspace_id uuid, instagram_account_id uuid,
      content_type text, status text, media_asset_id uuid, meta_media_id text
    );
    create table public.media_assets (id uuid primary key, workspace_id uuid, status text, archived_at timestamptz);
    create table public.instagram_drive_sources (workspace_id uuid, account_id uuid, folder_id text);
    create table public.instagram_drive_files (workspace_id uuid, account_id uuid, folder_id text, media_asset_id uuid);
    create table private.instagram_reel_loops (workspace_id uuid, account_id uuid, state text, asset_ids uuid[], cursor_index integer);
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
  await db.exec(await migration("20261203160000avisa_reposicao_instagram.sql"));
  await db.exec(`
    update public.instagram_accounts set connection_status = 'connected';
    create view fixture_accounts as
    select a.* from public.instagram_accounts a join public.workspaces w on w.id = a.workspace_id
    join auth.users u on u.id = w.owner_id where u.raw_user_meta_data = '{}';
    insert into public.posts(workspace_id, instagram_account_id, content_type, status)
    select workspace_id,id,kind,'scheduled' from public.instagram_accounts
    cross join (values ('reel'), ('story')) as x(kind);
    insert into public.posts(workspace_id, instagram_account_id, content_type, status)
    select workspace_id,id,'reel','scheduled' from fixture_accounts;
    insert into public.instagram_story_reminders(workspace_id,instagram_account_id,state)
    select workspace_id,id,'pending' from fixture_accounts;
  `);
  const empty = async () => (await notices()).filter(({ type }) => type.endsWith("_empty")).map(({type})=>type);
  await db.exec(`
    update public.posts set status = 'published', meta_media_id = 'reel1'
    where id = (select p.id from public.posts p join fixture_accounts a on a.id=p.instagram_account_id
      where p.content_type='reel' limit 1);
    update public.posts set status='published', meta_media_id='story1' where content_type='story';
  `);
  assert.deepEqual(await empty(), []);
  await db.exec("update public.instagram_story_reminders set state='done'");
  assert.deepEqual(await empty(), ["story_queue_empty"]);
  await db.exec("update public.posts set status='published', meta_media_id='reel2' where content_type='reel' and status='scheduled'");
  assert.deepEqual(await empty(), ["reel_queue_empty", "story_queue_empty"]);
  await db.exec(`
    insert into public.instagram_drive_sources select workspace_id,id,'folder' from fixture_accounts;
    insert into public.media_assets(id,workspace_id,status)
    select '00000000-0000-4000-8000-000000000001',workspace_id,'ready' from fixture_accounts;
    insert into public.instagram_drive_files
    select workspace_id,id,'folder','00000000-0000-4000-8000-000000000001' from fixture_accounts;
    insert into private.instagram_reel_loops
    select workspace_id,id,'active',array['00000000-0000-4000-8000-000000000001'::uuid],0 from fixture_accounts;
    insert into public.posts(workspace_id,instagram_account_id,content_type,status)
    select workspace_id,id,'reel','scheduled' from fixture_accounts;
    update public.posts set status='published', meta_media_id='reel3' where status='scheduled';
  `);
  assert.deepEqual(await empty(), ["reel_queue_empty", "story_queue_empty"]);
  await db.exec(`
    update private.instagram_reel_loops set cursor_index=1;
    insert into public.posts(workspace_id,instagram_account_id,content_type,status,media_asset_id)
    select workspace_id,id,'reel','scheduled','00000000-0000-4000-8000-000000000001' from fixture_accounts;
    update public.posts set status='published', meta_media_id='reel4' where status='scheduled';
    update public.posts set status='published' where meta_media_id='reel4';
    insert into public.posts(workspace_id,instagram_account_id,content_type,status)
    select workspace_id,id,'story','scheduled' from fixture_accounts;
    update public.posts set status='failed' where status='scheduled';
  `);
  assert.deepEqual(await empty(), ["reel_drive_empty", "reel_queue_empty", "story_queue_empty"]);
  console.log("Push PostgreSQL: reposição por conta, Drive, loops, Stories assistidos e deduplicação validados.");
  await db.exec(`
    create table private.platform_administrators(user_id uuid primary key);
    create table auth.sessions(id uuid primary key default gen_random_uuid(), user_id uuid,
      created_at timestamptz, ip inet, user_agent text);
    create table public.publishing_schedules(id uuid primary key, enabled boolean);
    alter table public.instagram_story_reminders add column scheduled_at timestamptz,
      add column story_schedule_id uuid;
    alter table public.sales_push_devices add column endpoint text, add column public_key text,
      add column auth_key text;
    create table public.sales_events(user_id uuid, amount_cents integer, kind text, net_cents integer, occurred_at timestamptz);
    create table public.scalehot_costs(user_id uuid, cents integer, occurred_on date);
    insert into private.platform_administrators select id from auth.users where raw_user_meta_data='{}';
    insert into auth.sessions(user_id,created_at,ip,user_agent)
    select id, now()-interval '2 days', '192.0.2.2', 'known-agent' from auth.users;
    insert into auth.sessions(user_id,created_at,ip,user_agent)
    select id, now()-interval '12 minutes', '192.0.2.3', 'new-on-same-network' from auth.users;
    insert into auth.sessions(user_id,created_at,ip,user_agent)
    select id, now()-interval '2 minutes', '198.51.100.2', 'different-browser' from auth.users;
  `);
  await db.exec(await migration("20261205201000_avisa_novo_login_admin.sql"));
  const query = "select notice from public.mousefy_claim_notices() where notice->>'module'='security'";
  assert.deepEqual((await db.query(query)).rows, [
    { notice: { module: "security", type: "unusual_admin_login" } },
  ]);
  assert.deepEqual((await db.query(query)).rows, []);
  await db.exec("set role authenticated");
  await assert.rejects(db.query(query), /permission denied/);
  await db.exec("reset role");
  console.log("Push de segurança: rede conhecida ignorada, novo acesso admin avisado uma vez.");
} finally {
  await db.close();
}
