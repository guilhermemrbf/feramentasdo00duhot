import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(
  resolve(process.env.INTELLIGENCE_PG_TEST_DEPS || ".", "package.json"),
);
const { PGlite } = require("@electric-sql/pglite");
const db = new PGlite();
const user = "00000000-0000-4000-8000-000000000001";
const plan = "00000000-0000-4000-8000-000000000002";
const subscription = "00000000-0000-4000-8000-000000000003";

async function migration(filename) {
  return readFile(new URL(`../supabase/migrations/${filename}`, import.meta.url), "utf8");
}

async function expectAccess(expected, scenario) {
  const { rows } = await db.query("select private.syncpay_has_access($1) as allowed", [user]);
  assert.equal(rows[0].allowed, expected, scenario);
}

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create schema private;
    create table auth.users(id uuid primary key);
    set time zone 'UTC';
  `);
  const recurring = await migration("20261126140000syncpay_recorrencia.sql");
  const platformIntegration = recurring.indexOf(
    "create or replace function private.platform_user_status",
  );
  assert.ok(platformIntegration > 0);
  // Apply the real billing tables and access function without the platform and cron setup.
  await db.exec(recurring.slice(0, platformIntegration) + "commit;");
  await db.exec(await migration("20261130140000syncpay_cartao_recorrente.sql"));

  await db.query("insert into auth.users values ($1)", [user]);
  await db.query(
    `insert into public.syncpay_subscriptions
       (id, user_id, plan_token, subscription_token, billing_method, request_hash, status)
     values ($1, $2, $3, $1, 'pix_automatico', 'fixture', 'active')`,
    [subscription, user, plan],
  );
  await expectAccess(false, "primeiro Pix aguardando confirmação");
  await db.exec(
    "update public.syncpay_subscriptions set payment_status = 'em_dia', next_charge_at = now()",
  );
  await expectAccess(true, "primeiro Pix pago libera acesso");

  // Assert both grace boundaries in a single statement so midnight cannot split the fixture.
  await db.exec(`
    do $$
    declare
      today date := (statement_timestamp() at time zone 'America/Sao_Paulo')::date;
    begin
      update public.syncpay_subscriptions set payment_status = 'pendente',
        next_charge_at = (today - 7 + time '23:59') at time zone 'America/Sao_Paulo';
      assert private.syncpay_has_access('${user}'), 'mantém acesso até D+7 em São Paulo';
      update public.syncpay_subscriptions set
        next_charge_at = (today - 8 + time '23:59') at time zone 'America/Sao_Paulo';
      assert not private.syncpay_has_access('${user}'), 'retira acesso em D+8 em São Paulo';
    end;
    $$;
  `);

  await db.exec(`update public.syncpay_subscriptions
    set payment_status = 'em_dia', next_charge_at = now() + interval '30 days'`);
  await expectAccess(true, "renovação paga avança vencimento e restabelece o acesso");

  await db.exec("update public.syncpay_subscriptions set payment_status = 'bloqueado'");
  await expectAccess(false, "inadimplência bloqueada pelo provedor");
  await db.exec(
    "update public.syncpay_subscriptions set payment_status = 'em_dia', status = 'suspended'",
  );
  await expectAccess(false, "suspensão no provedor interrompe o acesso");
  await db.exec(
    "update public.syncpay_subscriptions set status = 'active', manually_suspended = true",
  );
  await expectAccess(false, "suspensão manual mantém bloqueio após retorno do status ativo");
  await db.exec("update public.syncpay_subscriptions set manually_suspended = false");
  await expectAccess(true, "reativação com pagamento em dia restaura o acesso");

  await db.exec("update public.syncpay_subscriptions set status = 'expired'");
  await expectAccess(false, "assinatura expirada");
  await db.exec("update public.syncpay_subscriptions set status = 'cancelled'");
  await expectAccess(false, "assinatura cancelada");
  await db.exec("update public.syncpay_subscriptions set status = 'active', closed_at = now()");
  await expectAccess(false, "assinatura encerrada permanece sem acesso");

  await db.query(
    `insert into public.syncpay_subscriptions
       (id, user_id, plan_token, subscription_token, billing_method, request_hash, status,
        payment_status, next_charge_at)
     values (gen_random_uuid(), $1, $2, gen_random_uuid(), 'credit_card', 'fixture-card',
       'active', 'em_dia', now() + interval '30 days')`,
    [user, plan],
  );
  await expectAccess(false, "cartão em dia sem confirmação do primeiro pagamento");
  await db.exec(
    "update public.syncpay_subscriptions set first_payment_confirmed = true where closed_at is null",
  );
  await expectAccess(true, "confirmação do primeiro pagamento no cartão libera acesso");

  console.log("SyncPay: 14 verificações de acesso, renovação e calendário passaram no PostgreSQL.");
} finally {
  await db.close();
}
