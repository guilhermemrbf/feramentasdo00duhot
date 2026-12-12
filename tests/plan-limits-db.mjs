import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(
  resolve(process.env.INTELLIGENCE_PG_TEST_DEPS || ".", "package.json"),
);
const { PGlite } = require("@electric-sql/pglite");
const db = new PGlite();
const admin = "00000000-0000-4000-8000-000000000001";
const payer = "00000000-0000-4000-8000-000000000002";
const free = "00000000-0000-4000-8000-000000000003";
const workspace = "00000000-0000-4000-8000-000000000004";
const secondWorkspace = "00000000-0000-4000-8000-000000000005";
const freeWorkspace = "00000000-0000-4000-8000-000000000006";
const trial = "00000000-0000-4000-8000-000000000007";
const trialWorkspace = "00000000-0000-4000-8000-000000000008";
const essential = "b51f6f0f-4d23-48c8-a2e7-1037849aa8a9";
const initial = "a".repeat(64);
const renewed = "b".repeat(64);
const migration = new URL(
  "../supabase/migrations/20261128203000limites_planos.sql",
  import.meta.url,
);

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema private;
    create schema auth;
    create table auth.users(id uuid primary key, status text not null);
    insert into auth.users values
      ('${admin}', 'admin'), ('${payer}', 'approved'), ('${free}', 'free'), ('${trial}', 'trial');
    create function auth.uid() returns uuid language sql as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create function private.platform_user_status(p_user uuid) returns text
      language sql as $$ select status from auth.users where id = p_user $$;
    create function public.platform_is_approved() returns boolean
      language sql stable security definer as $$
        select private.platform_user_status(auth.uid()) in ('admin', 'approved')
      $$;
    create function public.platform_access_status() returns jsonb
      language sql stable security definer as $$
        select jsonb_build_object('status', private.platform_user_status(auth.uid()))
      $$;
    create table public.syncpay_subscriptions(user_id uuid, plan_token uuid, closed_at timestamptz);
    insert into public.syncpay_subscriptions values ('${payer}', '${essential}', null);
    create function private.syncpay_has_access(p_user uuid) returns boolean language sql as $$
      select exists (select 1 from public.syncpay_subscriptions where user_id = p_user and closed_at is null)
    $$;
    create table public.workspaces(id uuid primary key, owner_id uuid not null);
    insert into public.workspaces values
      ('${workspace}', '${payer}'), ('${secondWorkspace}', '${payer}'),
      ('${freeWorkspace}', '${free}'), ('${trialWorkspace}', '${trial}');
    create table public.instagram_accounts(
      workspace_id uuid, instagram_user_id text, connection_status text,
      unique(workspace_id, instagram_user_id)
    );
    alter table public.instagram_accounts enable row level security;
    grant select on public.instagram_accounts to authenticated;
    create function public.is_workspace_owner(target_workspace uuid) returns boolean
      language sql stable security definer as $$
        select exists (
          select from public.workspaces where id = target_workspace and owner_id = auth.uid()
        )
      $$;
    create policy account_owner on public.instagram_accounts for select to authenticated
      using (public.is_workspace_owner(workspace_id));
    create policy platform_approved_access on public.instagram_accounts as restrictive to authenticated
      using ((select public.platform_is_approved())) with check ((select public.platform_is_approved()));
    create table public.sales_meta_ads_connections(user_id uuid primary key, accounts jsonb);
    create table public.sales_google_ads_connections(user_id uuid primary key, accounts jsonb);
    insert into public.sales_meta_ads_connections values ('${payer}', '[{"id":"1"},{"id":"2"}]');
    insert into public.instagram_accounts values ('${freeWorkspace}', '1', 'connected');
  `);
  await db.exec(await readFile(migration, "utf8"));

  await db.exec(
    await readFile(
      new URL(
        "../supabase/migrations/20261201233000convite_conexao_instagram.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );

  await db.exec(
    await readFile(
      new URL("../supabase/migrations/20261201235000convites_acesso_completo.sql", import.meta.url),
      "utf8",
    ),
  );

  const result = async (sql, params) => (await db.query(sql, params)).rows[0]?.value;
  const updatedLimits = new URL("../supabase/migrations/20261212182023amplia_contas_instagram.sql", import.meta.url);
  await db.exec(await readFile(updatedLimits, "utf8"));
  for (const [token, instagram, ads] of [
    ["26a29855-68aa-4a80-bd53-2200ce44c471", 150, 5],
    ["44aa1915-be2f-4b0c-b386-7b75181c23eb", 350, 8],
    ["66b2964c-c281-4c8c-b902-ced6d567bcbd", 1000, 15],
    [essential, 50, 3],
  ]) {
    await db.query("update public.syncpay_subscriptions set plan_token=$1 where user_id=$2", [token, payer]);
    for (const [kind, limit] of Object.entries({ instagram, ads, telegram: ads })) {
      assert.equal(await result("select private.mousefy_account_limit($1,$2) as value", [payer, kind]), limit);
    }
  }

  const register = (digest, id, allow = true) =>
    result("select public.mousefy_telegram_license($1,$2,$3) as value", [digest, id, allow]);
  const manage = (user, action, digest = null, id = null) =>
    result("select public.mousefy_manage_telegram_license($1,$2,$3,$4) as value", [
      user,
      action,
      digest,
      id,
    ]);
  const instagram = (space, id) =>
    db.query(
      `insert into public.instagram_accounts values ($1,$2,'connected')
      on conflict (workspace_id, instagram_user_id) do update set connection_status = 'connected'`,
      [space, id],
    );
  const ads = (provider, member, ids) =>
    db.query(
      `insert into public.sales_${provider}_ads_connections values ($1,$2,null)
      on conflict (user_id) do update set accounts = excluded.accounts`,
      [member, JSON.stringify(ids.map((id) => ({ id })))],
    );

  await db.query(
    "insert into public.instagram_accounts select $1, n::text, 'connected' from generate_series(1,50) n",
    [workspace],
  );
  await instagram(workspace, "1");
  await assert.rejects(instagram(secondWorkspace, "51"), /mousefy_instagram_quota/);
  await assert.rejects(instagram(freeWorkspace, "2"), /mousefy_instagram_quota/);
  await instagram(freeWorkspace, "1");
  await db.query(
    "update public.instagram_accounts set connection_status='revoked' where workspace_id=$1 and instagram_user_id='1'",
    [workspace],
  );
  await instagram(secondWorkspace, "51");
  await assert.rejects(instagram(workspace, "1"), /mousefy_instagram_quota/);

  await db.query(
    "insert into public.instagram_accounts select $1, n::text, 'connected' from generate_series(1,50) n",
    [trialWorkspace],
  );
  await assert.rejects(instagram(trialWorkspace, "51"), /mousefy_instagram_quota/);
  const callbackAccess = (user) =>
    result("select public.platform_approved_user($1) as value", [user]);
  assert.equal(await callbackAccess(trial), true);
  assert.equal(await callbackAccess(payer), true);
  assert.equal(await callbackAccess(admin), true);
  assert.equal(await callbackAccess(free), false);
  assert.equal(
    await result(
      "select has_function_privilege('authenticated', 'public.instagram_connection_allowed_for_user(uuid)', 'execute') as value",
    ),
    false,
  );

  const request = (user, path, method, sql = "select public.platform_data_api_guard()") =>
    db.transaction(async (tx) => {
      await tx.query(
        "select set_config('request.jwt.claim.sub',$1,true), set_config('request.path',$2,true), set_config('request.method',$3,true)",
        [user, path, method],
      );
      await tx.exec("set local role authenticated");
      return (await tx.query(sql)).rows;
    });
  for (const path of ["/rpc/ensure_postkit_workspace", "/rpc/has_workspace_role"]) {
    await request(trial, path, "POST");
    await assert.rejects(request(free, path, "POST"), { code: "42501" });
  }
  await request(trial, "/instagram_accounts", "GET");
  assert.deepEqual(
    await request(
      trial,
      "/instagram_accounts",
      "GET",
      "select distinct workspace_id from public.instagram_accounts",
    ),
    [{ workspace_id: trialWorkspace }],
  );
  await assert.rejects(
    request(
      trial,
      "/instagram_accounts",
      "PATCH",
      "update public.instagram_accounts set connection_status = 'revoked'",
    ),
    { code: "42501" },
  );
  await request(trial, "/rpc/schedule_reviewed_instagram_reels", "POST");
  assert.equal(
    await result("select private.mousefy_account_limit($1, 'telegram') as value", [trial]),
    3,
  );
  await db.query("update auth.users set status = 'free' where id=$1", [trial]);
  assert.equal(await callbackAccess(trial), false);
  await assert.rejects(request(trial, "/instagram_accounts", "GET"), { code: "42501" });

  await ads("google", payer, ["10"]);
  assert.equal(await result("select public.mousefy_ads_slots($1,'meta') as value", [payer]), 2);
  await assert.rejects(
    db.query("update public.sales_meta_ads_connections set accounts=$2 where user_id=$1", [
      payer,
      '[{"id":"1"},{"id":"2"},{"id":"3"}]',
    ]),
    /mousefy_ads_quota/,
  );
  await ads(
    "meta",
    admin,
    Array.from({ length: 16 }, (_, i) => String(i)),
  );
  await assert.rejects(ads("google", free, ["1"]), /mousefy_ads_quota/);

  assert.equal((await manage(free, "issue", initial)).issued, false);
  assert.equal((await manage(payer, "issue", initial)).limit, 3);
  assert.equal(await register(initial, null), "ok");
  assert.equal(await register(initial, "11", false), "unregistered");
  for (const id of ["11", "22", "33"]) assert.equal(await register(initial, id), "ok");
  assert.equal(await register(initial, "44"), "quota");
  assert.equal(await register(initial, "11", false), "ok");
  await manage(payer, "release", null, "11");
  assert.equal(await register(initial, "11", false), "unregistered");
  assert.equal(await register(initial, "44"), "ok");
  await manage(payer, "issue", renewed);
  assert.equal(await register(initial, "44"), "invalid");
  assert.equal(await register(renewed, "44", false), "ok");
  await db.query("update public.syncpay_subscriptions set closed_at=now() where user_id=$1", [
    payer,
  ]);
  assert.equal(await register(renewed, "44", false), "inactive");
  assert.deepEqual((await manage(payer, "status")).accounts, ["22", "33", "44"]);
  assert.equal((await manage(admin, "issue", initial)).limit, null);
  for (let i = 1; i <= 16; i++) assert.equal(await register(initial, String(i)), "ok");
  assert.equal(
    await result(
      "select has_function_privilege('authenticated','public.mousefy_telegram_license(text,text,boolean)','EXECUTE') as value",
    ),
    false,
  );
  console.log(
    "Cotas no PostgreSQL, reconexão, licença, rotação, revogação e administrador verificados.",
  );
} finally {
  await db.close();
}
