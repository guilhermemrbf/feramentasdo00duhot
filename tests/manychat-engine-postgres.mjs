// Run with INTELLIGENCE_PG_TEST_DEPS pointing to a local installation of @electric-sql/pglite.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(
  resolve(process.env.INTELLIGENCE_PG_TEST_DEPS || ".", "package.json"),
);
const { PGlite } = require("@electric-sql/pglite");
const db = new PGlite();
const sql = async (statement, args = []) => (await db.query(statement, args)).rows[0];
const migration = (file) =>
  readFile(new URL("../supabase/migrations/" + file + ".sql", import.meta.url), "utf8");
try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as $$select current_setting('test.user')::uuid$$;
  `);
  const base = await migration("20261013010000_postkit_instagram_foundation");
  await db.exec(
    base.slice(
      base.indexOf("create type public.workspace_role"),
      base.indexOf("create table public.instagram_tokens"),
    ),
  );
  await db.exec(await migration("20261215150000manychat"));
  const uid = (await sql("insert into auth.users values(gen_random_uuid()) returning id")).id;
  const space = async () =>
    (await sql("insert into workspaces(name,owner_id) values('Teste',$1) returning id", [uid])).id;
  const a = await space(),
    b = await space();
  const account = (
    await sql(
      "insert into instagram_accounts(workspace_id,instagram_user_id,username) values($1,'90','demo') returning id",
      [a],
    )
  ).id;
  await db.exec("set role service_role");
  const c = (
    await sql(
      "insert into manychat_connections(workspace_id,account_id,ig_user_id,status,access_token_ciphertext,expires_at) values($1,$2,'90','connected','fixture',now()+interval '1 day') returning id",
      [a, account],
    )
  ).id;
  const rule =
    "insert into manychat_rules(workspace_id,connection_id,name,keyword,opening_message,response_url,active) values($1,$2,'Teste','quero','Responda sim','https://example.com/',true)";
  await assert.rejects(sql(rule, [b, c]), /foreign key/);
  await sql(rule, [a, c]);
  await db.exec("set role authenticated");
  await sql("select set_config('test.user',$1,false)", [uid]);
  assert.ok(await sql("select * from manychat_rules"));
  await sql("select set_config('test.user',gen_random_uuid()::text,false)");
  assert.equal(await sql("select * from manychat_rules"), undefined);
  await assert.rejects(sql("select * from manychat_connections"), /permission denied/);
  await assert.rejects(sql("select manychat_claim()"), /permission denied/);
  await assert.rejects(sql("update manychat_rules set active=false"), /permission denied/);
  await db.exec("set role service_role");
  const add = (key, kind = "comment", body = "QUERO", age = "0 seconds", sender = "10") =>
    sql(
      `
    insert into manychat_events(workspace_id,connection_id,event_key,kind,external_comment_id,body,occurred_at,sender_id,media_id)
    values ($1,$2,$3,$4,case when $4='comment' then $3 end,$5,now()-$6::interval,$7,'100')`,
      [a, c, key, kind, body, age, sender],
    );
  const claim = async () => (await sql("select manychat_claim() as job")).job;
  const check = async (job) =>
    (await sql("select manychat_can_send($1,$2) as ok", [job.id, job.lease])).ok;
  const finish = async (job, result) =>
    (
      await sql("select manychat_finish($1,$2,$3,$4) as ok", [
        job.id,
        job.lease,
        result,
        result === "accepted" ? "mid" : null,
      ])
    ).ok;
  await add("1");
  await assert.rejects(add("1"), /unique/);
  const first = await claim();
  assert.ok(await check(first));
  assert.equal(first.recipient, "1");
  assert.equal(first.type, "private");
  assert.equal(await claim(), null);
  assert.equal(await finish(first, "accepted"), true);
  assert.equal(await finish(first, "accepted"), false);
  await add("2", "message", "Sim", "15 seconds");
  assert.equal((await claim()).status, "blocked");
  await add("3", "message", "Sim");
  const link = await claim();
  assert.equal(link.text, "https://example.com/");
  assert.equal(link.recipient, "10");
  assert.ok(await finish(link, "accepted"));
  await add("4", "message", "Sim");
  assert.equal((await claim()).status, "blocked");
  await add("5", "comment", "QUERO", "8 days");
  assert.equal((await claim()).status, "blocked");
  await add("6");
  await add("7", "message", "PARAR!");
  assert.equal((await claim()).status, "blocked");
  assert.equal((await claim()).status, "blocked");
  await add("8", "comment", "QUERO", "0 seconds", "11");
  assert.ok(await finish(await claim(), "retry"));
  await db.exec("update manychat_events set due_at=now(); update manychat_rules set active=false");
  assert.equal((await claim()).status, "blocked");
  await db.exec("update manychat_rules set active=true");
  await add("9", "comment", "QUERO", "0 seconds", "12");
  const lost = await claim();
  await db.exec(
    "update manychat_events set lease_until=now()-interval '1 minute' where status='sending'",
  );
  assert.equal(await claim(), null);
  assert.equal(
    (await sql("select status from manychat_events where id=$1", [lost.id])).status,
    "uncertain",
  );
  await add("10", "comment", "QUERO", "0 seconds", "13");
  const paused = await claim();
  await db.exec("update manychat_rules set active=false");
  assert.equal(await check(paused), false);
  await db.exec("update manychat_rules set active=true");
  await add("11", "comment", "QUERO", "0 seconds", "14");
  const disconnected = await claim();
  await add("12", "comment", "QUERO", "0 seconds", "15");
  await db.exec("update manychat_connections set status='disconnected'");
  assert.equal(await check(disconnected), false);
  assert.equal((await sql("select active from manychat_rules")).active, false);
  assert.equal(await claim(), null);
  console.log(
    "ManyChat PostgreSQL: RLS, grants, dedup, private reply, link, opt-out, retries, pause and lease passed.",
  );
} finally {
  await db.close();
}
