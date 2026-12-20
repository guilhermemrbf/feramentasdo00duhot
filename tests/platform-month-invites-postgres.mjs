import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(
  resolve(process.env.INTELLIGENCE_PG_TEST_DEPS || ".", "package.json"),
);
const { PGlite } = require("@electric-sql/pglite");
const db = new PGlite();

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role authenticator;
    create role service_role;
    create schema auth;
    create schema private;
    create schema storage;
    create table storage.objects (bucket_id text);
    create table public.syncpay_subscriptions (user_id uuid, plan_token uuid, closed_at timestamptz);
    create table auth.users (
      id uuid primary key, email text not null, email_confirmed_at timestamptz,
      deleted_at timestamptz, banned_until timestamptz, created_at timestamptz not null default now()
    );
    create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('test.user', true), '')::uuid$$;
    create function private.syncpay_has_access(uuid) returns boolean language sql stable as
      $$select $1 = '00000000-0000-4000-8000-000000000005'::uuid$$;
    insert into auth.users (id, email, email_confirmed_at)
    values ('00000000-0000-4000-8000-000000000001','scaleupperformance@gmail.com',now()),
      ('00000000-0000-4000-8000-000000000002','guest@example.test',now()),
      ('00000000-0000-4000-8000-000000000003','other@example.test',now());
  `);
  const dir = new URL("../supabase/migrations/", import.meta.url);
  for (const name of [
    "20261121200000_platform_access.sql",
    "20261122120000_platform_trial_invite_window.sql",
    "20261130192540_convites_teste_free.sql",
    "20261201230000convites_um_mes.sql",
    "20261201235000convites_acesso_completo.sql",
    "20261219102000_signup_trial_72h.sql",
  ]) {
    await db.exec(await readFile(new URL(name, dir), "utf8"));
  }

  async function actor(id, role = "authenticated") {
    await db.exec("reset role");
    await db.query("select set_config('test.user', $1, false)", [
      "00000000-0000-4000-8000-00000000000" + id,
    ]);
    await db.exec("set role " + role);
  }
  const create =
    "select public.platform_admin_create_invite('guest@example.test', 'month') as token";
  const redeem = "select public.platform_start_trial($1) as access";
  await actor(1);
  await assert.rejects(
    db.query("select public.platform_admin_create_invite('guest@example.test', 'forever')"),
    /Duração de convite inválida/,
  );
  const [{ token }] = (await db.query(create)).rows;
  assert.match(token, /^[a-f0-9]{64}$/);
  const [invite] = (await db.query("select public.platform_admin_invites() as invites")).rows[0]
    .invites;
  assert.equal(Date.parse(invite.expires_at) - Date.parse(invite.created_at), 900_000);

  await actor(2, "anon");
  await assert.rejects(db.query(create), /permission denied/);
  await actor(3);
  await assert.rejects(db.query(create), /exclusivo/);
  await assert.rejects(db.query(redeem, [token]), /indisponível/);
  await actor(2);
  const [{ access }] = (await db.query(redeem, [token])).rows;
  assert.equal(access.status, "trial");
  assert.equal(
    (
      await db.query("select $1::timestamptz + interval '1 month' = $2::timestamptz as valid", [
        access.server_now,
        access.trial_expires_at,
      ])
    ).rows[0].valid,
    true,
  );
  assert.equal(
    (await db.query("select public.platform_is_approved() as allowed")).rows[0].allowed,
    true,
  );
  assert.equal(
    (await db.query(redeem, [token])).rows[0].access.trial_expires_at,
    access.trial_expires_at,
  );

  await db.exec("reset role");
  await db.exec(
    "update private.platform_access set trial_expires_at = now() - interval '1 second' where trial_invite_id is not null",
  );
  await actor(2);
  assert.equal(
    (await db.query("select public.platform_access_status() as access")).rows[0].access.status,
    "free",
  );
  assert.equal(
    (await db.query("select public.platform_is_approved() as allowed")).rows[0].allowed,
    false,
  );
  await assert.rejects(db.query(redeem, [token]), /indisponível/);

  await actor(1);
  const [{ token: short }] = (
    await db.query(
      "select public.platform_admin_create_invite('guest@example.test', 'short') as token",
    )
  ).rows;
  await actor(2);
  const [{ access: trial }] = (await db.query(redeem, [short])).rows;
  assert.equal(Date.parse(trial.trial_expires_at) - Date.parse(trial.server_now), 1_800_000);

  assert.equal(
    (await db.query("select public.platform_is_approved() as allowed")).rows[0].allowed,
    true,
  );
  await actor(1);
  const [{ id: revoked }] = (
    await db.query(
      "select id from jsonb_to_recordset(public.platform_admin_invites()) as i(id uuid, used_at timestamptz) where used_at is not null order by used_at desc limit 1",
    )
  ).rows;
  await db.query("select public.platform_admin_revoke_invite($1)", [revoked]);
  await actor(2);
  assert.equal(
    (await db.query("select public.platform_is_approved() as allowed")).rows[0].allowed,
    false,
  );

  await db.exec(`
    reset role;
    insert into auth.users (id, email, email_confirmed_at)
    values ('00000000-0000-4000-8000-000000000004','signup@example.test',null),
      ('00000000-0000-4000-8000-000000000005','paid@example.test',now()),
      ('00000000-0000-4000-8000-000000000006','denied@example.test',now()),
      ('00000000-0000-4000-8000-000000000007','banned@example.test',now());
    update private.platform_access set decision = 'denied'
      where user_id = '00000000-0000-4000-8000-000000000006';
    update auth.users set banned_until = now() + interval '1 hour'
      where id = '00000000-0000-4000-8000-000000000007';
  `);

  const signupAccess = async () =>
    (await db.query("select public.platform_access_status() as access")).rows[0].access;

  for (const [id, status] of [[1, "admin"], [3, "free"], [4, "unverified"], [5, "approved"], [6, "free"], [7, "free"]]) {
    await actor(id);
    assert.equal((await signupAccess()).status, status);
  }

  await db.exec(`
    reset role;
    update auth.users set email_confirmed_at = now()
      where id = '00000000-0000-4000-8000-000000000004';
  `);
  const [{ exact }] = (await db.query(`
    select a.signup_trial_expires_at - u.created_at = interval '72 hours' as exact
    from private.platform_access a join auth.users u on u.id = a.user_id
    where a.user_id = '00000000-0000-4000-8000-000000000004'
  `)).rows;
  assert.equal(exact, true);

  await actor(4);
  const signup = await signupAccess();
  assert.equal(signup.status, "trial");
  assert.equal(signup.trial_source, "signup");
  await db.exec("select public.platform_data_api_guard()");
  await actor(4);
  assert.equal((await signupAccess()).trial_expires_at, signup.trial_expires_at);

  await actor(1);
  const [{ token: shortSignup }] = (
    await db.query("select public.platform_admin_create_invite('signup@example.test', 'short') as token")
  ).rows;
  const [{ token: monthSignup }] = (
    await db.query("select public.platform_admin_create_invite('signup@example.test', 'month') as token")
  ).rows;
  await actor(4);
  assert.equal((await db.query(redeem, [shortSignup])).rows[0].access.trial_expires_at, signup.trial_expires_at);
  const monthAccess = (await db.query(redeem, [monthSignup])).rows[0].access;
  assert.equal(monthAccess.trial_source, "invite");
  assert.ok(Date.parse(monthAccess.trial_expires_at) > Date.parse(signup.trial_expires_at));

  await db.exec(`
    reset role;
    update private.platform_trial_invites set revoked_at = now()
    where id = (select trial_invite_id from private.platform_access
      where user_id = '00000000-0000-4000-8000-000000000004');
  `);
  await actor(4);
  assert.equal((await signupAccess()).trial_expires_at, signup.trial_expires_at);

  await db.exec("reset role; begin");
  try {
    // Use the same statement to set and check the expiration at the exact server boundary.
    await db.exec(`
      create function pg_temp.expire_signup_and_check() returns boolean
      language plpgsql as $$
      begin
        update private.platform_access set signup_trial_expires_at = statement_timestamp()
          where user_id = '00000000-0000-4000-8000-000000000004';
        return public.platform_approved_user('00000000-0000-4000-8000-000000000004');
      end;
      $$;
    `);
    assert.equal((await db.query("select pg_temp.expire_signup_and_check() as allowed")).rows[0].allowed, false);
    await db.exec("commit");
  } catch (error) {
    await db.exec("rollback");
    throw error;
  }

  await actor(4);
  const expired = await signupAccess();
  assert.equal(expired.status, "free");
  assert.equal(expired.trial_source, "signup");
  assert.ok(Date.parse(expired.trial_expires_at) <= Date.parse(expired.server_now));
  await assert.rejects(db.query("select public.platform_data_api_guard()"), /plano ativo/);
  await actor(5);
  assert.equal((await signupAccess()).status, "approved");

  console.log("PASS cadastro de 72h, fronteira exata, guardas e preservação dos acessos existentes");
  console.log("PASS convite de um mês, permissões, uso único, expiração e convite de 30 minutos");
} finally {
  await db.close();
}
