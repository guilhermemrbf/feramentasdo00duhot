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
      deleted_at timestamptz, created_at timestamptz not null default now()
    );
    create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('test.user', true), '')::uuid$$;
    create function private.syncpay_has_access(uuid) returns boolean language sql stable as
      $$select false$$;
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

  console.log("PASS convite de um mês, permissões, uso único, expiração e convite de 30 minutos");
} finally {
  await db.close();
}
