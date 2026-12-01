import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(
  resolve(process.env.INTELLIGENCE_PG_TEST_DEPS || ".", "package.json"),
);
const { PGlite } = require("@electric-sql/pglite");
const db = new PGlite();
const workspace = "10000000-0000-0000-0000-000000000001";
const otherWorkspace = "10000000-0000-0000-0000-000000000002";
const account = "20000000-0000-0000-0000-000000000001";
const otherAccount = "20000000-0000-0000-0000-000000000002";
const single = async (sql, args) => (await db.query(sql, args)).rows[0].value;
const migration = (name) =>
  readFile(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), "utf8");

try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema private; create schema auth;
    create function auth.uid() returns uuid language sql as $$select '${workspace}'::uuid$$;
    create function public.is_workspace_member(uuid) returns boolean language sql as $$select $1 = auth.uid()$$;
    create function public.platform_is_approved() returns boolean language sql as $$select true$$;
    create function private.platform_user_status(uuid) returns text language sql as $$select nullif(current_setting('test.access', true),'')$$;
    create table public.workspaces(id uuid primary key, name text);
    create table public.instagram_accounts(id uuid primary key, workspace_id uuid references public.workspaces,
      instagram_user_id text, username text, auth_mode text, connection_status text, last_verified_at timestamptz);
    create table public.posts(id uuid primary key default gen_random_uuid(), workspace_id uuid,
      instagram_account_id uuid, meta_media_id text, content_type text, status text, published_at timestamptz,
      scheduled_at timestamptz, created_at timestamptz default now(), updated_at timestamptz default now(), last_error_code text);
    create table private.test_notices(account_id uuid, event text, data jsonb);
    create function private.queue_automatic_post_notice(uuid,text,jsonb) returns void language sql
      as $$insert into private.test_notices values ($1,$2,$3)$$;
  `);
  const base = await migration("20261110170000_instagram_analytics");
  await db.exec(base.split("-- A separate cron")[0] + "commit;");
  await db.exec(
    `alter table private.instagram_analytics_media add likes bigint, add comments bigint;`,
  );
  await db.exec(await migration("20261130235510metricas_instagram"));
  await db.exec(await migration("20261130235511alerta_falha_instagram"));
  await db.exec(`
    insert into public.workspaces values ('${workspace}', 'A'), ('${otherWorkspace}', 'B');
    insert into public.instagram_accounts values
      ('${account}', '${workspace}', '111', 'example_a', 'instagram_unified_login', 'connected', now()),
      ('${otherAccount}', '${otherWorkspace}', '222', 'example_b', 'instagram_login', 'connected', now());
    insert into public.posts (workspace_id, instagram_account_id, content_type, status)
      values ('${workspace}', '${account}', 'reel', 'scheduled');
    update public.posts set status='published', meta_media_id='555', published_at=now();
  `);
  const job = await single("select public.claim_instagram_analytics() as value");
  assert.equal(job.account_id, account);
  assert.deepEqual(job.media, ["555"]);
  assert.equal(
    await single("select public.finish_instagram_analytics($1, $2, $3) as value", [
      account,
      job.lease_id,
      {
        followers: 0,
        profile: { username: "example_a", media_count: 1 },
        measurements: [{ id: "555", views: 1500, likes: 0, comments: 3 }],
        discovered: true,
        catalog: [{ id: "556", kind: "story", published_at: new Date().toISOString() }],
      },
    ]),
    true,
  );
  assert.equal(
    await single("select public.finish_instagram_analytics($1,$2,'{}') as value", [
      account,
      job.lease_id,
    ]),
    false,
  );
  await db.exec(`
    update private.instagram_analytics_media_samples set collected_at=now()-interval '1 day';
    insert into private.instagram_analytics_media_samples values ('${account}', '555', now()-interval '2 days',1000,'{}');
    update public.posts set status='failed';
    update public.posts set status='failed';
  `);
  assert.equal(await single("select count(*)::integer as value from private.test_notices"), 1);
  await db.exec("set role authenticated");
  const report = await single(
    `select public.get_instagram_analytics($1,null,now()-interval '36 hours',now()+interval '1 hour',0) as value`,
    [workspace],
  );
  assert.equal(report.profiles.length, 1);
  assert.equal(report.profiles[0].followers, 0);
  assert.equal(report.reels[0].views, 1500);
  assert.equal(report.reels[0].views_change, 500);
  assert.equal(report.reels[0].likes, 0);
  assert.equal(report.stories[0].views, null);
  assert.equal(report.alerts[0].health, "publication_failure");
  assert.equal(
    await single("select public.request_instagram_analytics($1,null) as value", [workspace]),
    1,
  );
  assert.equal(
    await single("select public.request_instagram_analytics($1,null) as value", [workspace]),
    0,
  );
  await assert.rejects(
    single("select public.get_instagram_analytics($1,null,null,null,0) as value", [otherWorkspace]),
    /workspace_access/,
  );
  await assert.rejects(
    single("select public.get_instagram_admin_analytics(null,null,null,null,0,null) as value"),
    /admin_access/,
  );
  await db.exec("set test.access='admin'");
  const admin = await single(
    "select public.get_instagram_admin_analytics(null,null,null,null,0,null) as value",
  );
  assert.equal(admin.profiles.length, 2);
  console.log(
    "Instagram analytics SQL passed: persistence, growth, leases, publication notices and tenant access.",
  );
} finally {
  await db.close();
}
