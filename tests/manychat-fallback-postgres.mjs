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
  await db.exec(`create table public.posts (
    id uuid primary key default gen_random_uuid(), workspace_id uuid,
    instagram_account_id uuid,status public.post_status default 'scheduled',
    content_type text default 'reel',meta_media_id text, unique(id,workspace_id)
  )`);
  await db.exec(await migration("20261215150000manychat"));
  await db.exec(await migration("20261217185000manychat_scheduled"));
  await db.exec(await migration("20261217190000manychat_buttons"));
  await db.exec(`
    alter table public.posts add column idempotency_key uuid unique default gen_random_uuid(),
      add column media_asset_id uuid, add column scheduled_at timestamptz,
      add column caption text, add column hashtags text[], add column timezone text,
      add column cover_asset_id uuid, add column first_comment text, add column created_by uuid;
    create table public.media_assets(id uuid primary key,workspace_id uuid,reel_account_id uuid,
      archived_at timestamptz,status text,mime_type text);
    create table public.instagram_story_reminders(workspace_id uuid,instagram_account_id uuid,
      state text,scheduled_at timestamptz);
    create function public.platform_approved_user(uuid) returns boolean language sql as $$select true$$;
  `);
  await db.exec(await migration("20261113190000_instagram_reviewed_schedule"));
  await db.exec(await migration("20261217203000_manychat_reel_batch"));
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

  await db.exec("reset role");
  await db.exec(await migration("20261219033000_muse_direct"));
  const trial=await migration("20261219103000_signup_trial_jobs");
  await db.exec("create function public.signup_trial_jobs_allowed(uuid) returns boolean language sql as $$select true$$;");
  await db.exec(trial.slice(trial.indexOf("create or replace function public.manychat_claim()"),trial.indexOf("create or replace function public.manychat_can_send")));
  await db.exec(await migration("20261228183000_direct_failed_keyword"));
  const rule=(await sql(`insert into manychat_rules(workspace_id,connection_id,name,keyword,opening_message,response_url,active,media_id,delivery_mode,buttons,delivery_text)
  values($1,$2,'Muse','muse','Skill do Muse','https://example.com',true,'123','follow','[{"url":"https://example.com"},{"url":"https://example.com/b"},{"url":"https://example.com/c"}]','Aqui está') returning id`,[a,c])).id;
  await sql("insert into muse_entry_config values($1,$2,now()-interval '1 minute')",[c,rule]);
  await db.exec("set role service_role");
  async function event(key,kind,body,sender){
    await sql("insert into manychat_events(workspace_id,connection_id,event_key,kind,sender_id,external_comment_id,media_id,body,occurred_at) values($1,$2,$3,$4,$5,$6,'123',$7,now())",[a,c,key,kind,sender,kind==='comment'?key:null,body]);
    return (await sql("select manychat_claim() as job")).job;
  }
  async function finish(job,state){
    assert.equal((await sql("select manychat_can_send($1,$2) as ok",[job.id,job.lease])).ok,true);
    assert.equal((await sql("select manychat_finish($1,$2,$3,'mid',0) as ok",[job.id,job.lease,state])).ok,true);
    await new Promise(r=>setTimeout(r,10));
  }
  const first=await event("111","comment","muse","21");
  await finish(first,"accepted");
  assert.equal((await sql("select muse_public_claim() as job")).job.comment,"111");
  assert.equal((await sql("select muse_public_claim() as job")).job,null);
  for(const sender of ["21","22"]){
    const open=await event("m"+sender,"message","MuSe",sender);
    assert.equal(open.directOpen,true);
    assert.equal(open.text,"Skill do Muse");
    await finish(open,"waiting_follow");
    const check=await event("c"+sender,"message","Quero receber",sender);
    assert.equal(check.directOpen,false);
    assert.equal(check.follow,true);
    await finish(check,"waiting_follow");
    const last=await event("y"+sender,"message","Já segui",sender);
    assert.equal(last.buttons.length,3);
    await finish(last,"accepted");
  }
  assert.equal((await event("stop","message","parar","23")).status,"blocked");
  assert.equal((await event("after","message","muse","23")).status,"blocked");
  await db.exec("reset role");
  await sql("update manychat_rules set keyword='widget' where id=$1",[rule]);
  await db.exec("set role service_role");
  const failed=await event("999","comment","widget","55");
  await sql("select manychat_finish($1,$2,'failed',null,0)",[failed.id,failed.lease]);
  assert.equal((await event("bad","message","widget","56")).status,"blocked");
  const recovery=await event("good","message"," WIDGET ","55");
  assert.equal(recovery.directOpen,true);
  await finish(recovery,"waiting_follow");
  assert.equal((await event("duplicate","message","widget","55")).status,"blocked");
  const follow=await event("want","message","Quero receber","55");
  assert.equal(follow.follow,true);
  assert.equal(follow.buttons.length,3);
  await finish(follow,"accepted");
  console.log("MUSE: public once, direct after comment and standalone, follow gate, buttons, opt-out OK");
}finally{await db.close()}
