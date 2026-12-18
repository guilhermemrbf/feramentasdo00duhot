import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { runGmrStep } from "../src/lib/manychat-engine.server.ts";
import { sendAction } from "../src/lib/manychat-meta-core.server.ts";
import assert from "node:assert/strict";
const require = createRequire(import.meta.url);
const { PGlite } = require("@electric-sql/pglite");
const db = new PGlite();
const migration = (name) => readFile("supabase/migrations/" + name + ".sql", "utf8");
const q = async (s, ...args) => (await db.query(s, args)).rows[0];
try {
  await db.exec(
    "create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql as $$select null::uuid$$;",
  );
  const base = await migration("20261013010000_postkit_instagram_foundation");
  await db.exec(
    base.slice(
      base.indexOf("create type public.workspace_role"),
      base.indexOf("create table public.instagram_tokens"),
    ),
  );
  await db.exec(await migration("20261215150000manychat"));
  await db.exec(`create table public.posts(id uuid primary key default gen_random_uuid(), workspace_id uuid not null,
    instagram_account_id uuid not null, content_type text, status text, meta_media_id text, unique(id,workspace_id));
    grant select,insert,update on public.posts to service_role;`);
  await db.exec(await migration("20261217185000manychat_scheduled"));
  await db.exec(await migration("20261217190000manychat_buttons"));
  await db.exec(await migration("20261218030000_gmr_direct"));
  await db.exec(await migration("20261218040000_gmr_rules"));
  const { id: u } = await q("insert into auth.users values(gen_random_uuid()) returning id");
  const { id: w } = await q(
    "insert into workspaces(name,owner_id) values('fixture',$1) returning id",
    u,
  );
  const { id: a } = await q(
    "insert into instagram_accounts(workspace_id,instagram_user_id,username,connection_status) values($1,'90','marina.caliente','connected') returning id",
    w,
  );
  await db.exec("grant select on instagram_accounts to service_role; set role service_role");
  const { id: c } = await q(
    "insert into manychat_connections(workspace_id,account_id,ig_user_id,status,access_token_ciphertext,expires_at) values($1,$2,'90','connected','fixture',now()+interval '1 day') returning id",
    w,
    a,
  );
  await q(
    `insert into manychat_rules(workspace_id,connection_id,name,keyword,media_id,opening_message,response_url,active,delivery_mode,delivery_text,buttons,gmr_enabled)
values($1,$2,'Teste','muse','18154095022503483','Sim?','https://example.com/',true,'follow','Aqui','[{"title":"Guia completo","url":"https://example.com/"},{"title":"Copie minha skill","url":"https://example.com/skill"},{"title":"Prompts grátis","url":"https://example.com/group"}]',false)`,
    w,
    c,
  );
  const { id: rule } = await q("select id from manychat_rules");
  const add = (kind, body) =>
    q(
      "insert into manychat_events(workspace_id,connection_id,event_key,kind,external_comment_id,body,occurred_at,sender_id,media_id) values($1,$2,gen_random_uuid(),$3,gen_random_uuid(),$4,now(),'10','18154095022503483')",
      w,
      c,
      kind,
      body,
    );
  const claim = async () => (await q("select manychat_claim() job")).job;
  const take = async () => (await q("select gmr_claim($1) job", rule)).job;
  const due = () => q("update gmr_jobs set due_at=now() where status='pending'");
  const ok = async (j) => (await q("select gmr_can_send($1,$2,$3) ok", j.id, j.lease, rule)).ok;
  const finish = async (j, result = "accepted") => {
    await q("select manychat_finish($1,$2,$3,'mid')", j.id, j.lease, result);
    // PGlite pode atribuir o mesmo milissegundo ao clique e à abertura.
    await new Promise((resolve) => setTimeout(resolve, 5));
  };
  await add("comment", "muse");
  await finish(await claim());
  await add("message", "GMR_WANT");
  await finish(await claim());
  const before = await q(
    "select id,buttons,opening_message,delivery_text,active,updated_at from manychat_rules",
  );
  await q("update manychat_rules set gmr_enabled=true where id=$1", rule);
  assert.deepEqual(
    await q(
      "select id,buttons,opening_message,delivery_text,active,updated_at from manychat_rules",
    ),
    before,
  );
  assert.equal((await q("select count(*)::int n from gmr_jobs")).n, 0);
  await assert.rejects(q("update manychat_rules set media_id='999'"), /gmr_target/);
  await add("comment", "muse");
  await finish(await claim());
  await add("message", "GMR_WANT");
  await finish(await claim(), "waiting_follow");
  assert.equal((await q("select count(*)::int n from gmr_jobs")).n, 0);
  await add("message", "GMR_CHECK");
  await finish(await claim());
  assert.equal(await take(), null);
  assert.ok((await q("select due_at>now()+interval '29 minutes' ok from gmr_jobs")).ok);
  await due();
  assert.equal((await q("select gmr_claim(gen_random_uuid()) job")).job, null);
  const question = await take();
  assert.equal(
    question.text,
    "E aí, tudo bem? Conseguiu acessar o material? Se precisar de ajuda, me chama aqui.",
  );
  assert.deepEqual(question.quickReplies, ["Consegui", "Preciso de ajuda"]);
  process.env.META_GRAPH_API_VERSION = "v27.0";
  const originalFetch = globalThis.fetch;
  let sent = 0;
  try {
    globalThis.fetch = async (_, opts) => {
      const { message } = JSON.parse(opts.body);
      assert.deepEqual(
        message.quick_replies.map((x) => x.title),
        question.quickReplies,
      );
      sent++;
      return Response.json({ message_id: "test" });
    };
    const result = await runGmrStep(
      async (name, args) => {
        if (name === "gmr_claim") {
          assert.equal(args.p_rule, rule);
          return question;
        }
        if (name === "gmr_can_send") return ok(question);
        assert.equal(name, "gmr_finish");
        return true;
      },
      (input, check) => sendAction("fixture", "90", input, check),
      rule,
    );
    assert.equal(result, "accepted");
    assert.equal(sent, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.ok(await ok(question));
  assert.equal(await take(), null);
  const complete = () =>
    q("select gmr_finish($1,$2,'accepted','m2',0) ok", question.id, question.lease);
  assert.ok((await complete()).ok);
  assert.equal((await complete()).ok, false);
  assert.ok(
    (await q("select due_at>now()+interval '119 minutes' ok from gmr_jobs where stage=2")).ok,
  );
  await due();
  const invite = await take();
  assert.equal(
    invite.text,
    "Quer receber prompt grátis, trocar ideia, tirar dúvida e receber mais conteúdos? Entre no nosso grupo do WhatsApp.",
  );
  assert.equal(invite.buttons[0].url, "https://chat.whatsapp.com/CexQ8GUHZWMLVAvyvulbWD");
  assert.equal(invite.buttons[0].title, "Entrar no grupo");
  try {
    let calls = 0;
    globalThis.fetch = async (_, opts) => {
      const { message } = JSON.parse(opts.body);
      const payload = message.attachment.payload;
      assert.equal(payload.text, invite.text);
      assert.doesNotMatch(payload.text, /https?:/);
      assert.deepEqual(payload.buttons, [{ type: "web_url", ...invite.buttons[0] }]);
      calls++;
      return Response.json({ message_id: "invite" });
    };
    assert.equal(
      await runGmrStep(
        async (name, args) => {
          if (name === "gmr_claim") return invite;
          if (name === "gmr_can_send") return ok(invite);
          assert.equal(args.p_result, "accepted");
          return true;
        },
        (input, check) => sendAction("fixture", "90", input, check),
        rule,
      ),
      "accepted",
    );
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
  for (const reply of ["Consegui", "Preciso de ajuda", "Pode me explicar?"]) {
    await add("message", reply);
    assert.equal((await claim()).status, "blocked");
    assert.equal(await ok(invite), true);
    assert.ok(await q("select 1 from manychat_events where body=$1", reply));
  }
  assert.ok(
    (await q("select gmr_finish($1,$2,'accepted','invite',0) ok", invite.id, invite.lease)).ok,
  );
  assert.equal(await take(), null);
  const again = async () => {
    await add("comment", "muse");
    const next = await claim();
    assert.equal(next.type, "private");
    await finish(next);
    await add("message", "GMR_WANT");
    await finish(await claim());
    await due();
  };
  await again();
  assert.equal((await q("select count(*)::int n from gmr_jobs where stage=1")).n, 2);
  const repeat = await take();
  assert.ok(await ok(repeat));
  await q("update manychat_rules set active=false,updated_at=now()");
  assert.equal(await ok(repeat), false);
  await q("update manychat_rules set active=true,updated_at=now()");
  await again();
  await q(
    "update manychat_events set occurred_at=now()-interval '24 hours' where id in (select source_id from gmr_jobs where status='pending')",
  );
  assert.equal((await take()).status, "blocked");
  await again();
  await q("update manychat_rules set gmr_invite=false");
  assert.equal((await take()).status, "blocked");
  await again();
  const only = await take();
  assert.ok(await ok(only));
  await q("select gmr_finish($1,$2,'accepted','mid',0)", only.id, only.lease);
  assert.equal((await q("select count(*)::int n from gmr_jobs where stage=2")).n, 1);
  await again();
  await add("message", "SAIR");
  assert.equal((await take()).status, "blocked");
  assert.equal(await take(), null);
  await assert.rejects(
    q("insert into manychat_events select * from manychat_events limit 1"),
    /unique/,
  );
  await claim(); // consome SAIR da primeira conta
  await db.exec("reset role");
  const { id: second } = await q(
    "insert into instagram_accounts(workspace_id,instagram_user_id,username,connection_status) values($1,'91','guimr__','connected') returning id",
    w,
  );
  await db.exec("set role service_role");
  const { id: conn } = await q(
    "insert into manychat_connections(workspace_id,account_id,ig_user_id,status,access_token_ciphertext,expires_at) values($1,$2,'91','connected','fixture',now()+interval '1 day') returning id",
    w,
    second,
  );
  const pending = async () =>
    (
      await q(
        "insert into posts(workspace_id,instagram_account_id,content_type,status) values($1,$2,'reel','scheduled') returning id",
        w,
        second,
      )
    ).id;
  const post = await pending();
  const cancelled = await pending();
  const scheduled = async (id) =>
    (
      await q(
        "insert into manychat_rules(workspace_id,connection_id,name,keyword,scheduled_post_id,opening_message,response_url,active,delivery_mode,delivery_text,buttons) select workspace_id,$1,'GMR','muse',$3,opening_message,response_url,true,delivery_mode,delivery_text,buttons from manychat_rules where id=$2 returning id",
        conn,
        rule,
        id,
      )
    ).id;
  const planned = await scheduled(post);
  const abandoned = await scheduled(cancelled);
  await q(
    "update manychat_rules set gmr_enabled=true,gmr_invite=true where connection_id=$1",
    conn,
  );
  await assert.rejects(
    q("update manychat_rules set media_id='777' where id=$1", planned),
    /gmr_target/,
  );
  await assert.rejects(
    q("update manychat_rules set scheduled_post_id=$1 where id=$2", cancelled, planned),
    /gmr_target/,
  );
  await q("update posts set status='cancelled' where id=$1", cancelled);
  assert.equal((await q("select active from manychat_rules where id=$1", abandoned)).active, false);
  await q(
    "insert into manychat_events(workspace_id,connection_id,event_key,kind,external_comment_id,body,occurred_at,sender_id,media_id) values($1,$2,gen_random_uuid(),'comment',gen_random_uuid(),'muse',now(),'10','777')",
    w,
    conn,
  );
  const early = await claim();
  assert.ok(!early || !early.connectionId);
  await q("update posts set status='processing' where id=$1", post);
  assert.equal(
    (await q("select media_id from manychat_rules where id=$1", planned)).media_id,
    null,
  );
  await q("update posts set status='published',meta_media_id='777' where id=$1", post);
  assert.deepEqual(
    await q(
      "select media_id,active,gmr_enabled,gmr_invite from manychat_rules where id=$1",
      planned,
    ),
    { media_id: "777", active: true, gmr_enabled: true, gmr_invite: true },
  );
  await assert.rejects(
    q("update manychat_rules set media_id='778' where id=$1", planned),
    /gmr_target/,
  );
  assert.equal(
    (await q("select media_id from manychat_rules where id=$1", rule)).media_id,
    "18154095022503483",
  );
  for (const [kind, body] of [
    ["comment", "muse"],
    ["message", "GMR_WANT"],
  ]) {
    await q(
      "insert into manychat_events(workspace_id,connection_id,event_key,kind,external_comment_id,body,occurred_at,sender_id,media_id) values($1,$2,gen_random_uuid(),$3,gen_random_uuid(),$4,now(),'99','777')",
      w,
      conn,
      kind,
      body,
    );
    const job = await claim();
    assert.equal(job.connectionId, conn);
    await finish(job);
  }
  await due();
  assert.equal((await q("select gmr_next_rule(array[$1::uuid]) id", rule)).id, null);
  assert.equal(
    (await q("select gmr_next_rule(array[$1::uuid,$2::uuid]) id", rule, planned)).id,
    planned,
  );
  for (const stage of [1, 2]) {
    const job = (await q("select gmr_claim($1) job", planned)).job;
    assert.equal(job.connectionId, conn);
    assert.equal(job.recipient, "99");
    assert.match(job.text, stage === 1 ? /Conseguiu acessar/ : /WhatsApp/);
    await q("select gmr_finish($1,$2,'accepted','mid',0)", job.id, job.lease);
    await due();
  }
  assert.equal((await q("select gmr_claim($1) job", planned)).job, null);
  console.log("OK MUSE agendado, vínculo único, cancelamento, pergunta, convite e Marina");
  const { id: other } = await q(
    "insert into manychat_rules(workspace_id,connection_id,name,keyword,media_id,opening_message,response_url,active,delivery_mode,delivery_text,buttons) select workspace_id,$1,'Outro','teste','222',opening_message,response_url,true,delivery_mode,delivery_text,buttons from manychat_rules where id=$2 returning id",
    conn,
    rule,
  );
  const cycle = async () => {
    for (const [kind, body] of [
      ["comment", "teste"],
      ["message", "GMR_WANT"],
    ]) {
      await q(
        "insert into manychat_events(workspace_id,connection_id,event_key,kind,external_comment_id,body,occurred_at,sender_id,media_id) values($1,$2,gen_random_uuid(),$3,gen_random_uuid(),$4,now(),'10','222')",
        w,
        conn,
        kind,
        body,
      );
      const job = await claim();
      assert.equal(job.connectionId, conn);
      await finish(job);
    }
    await due();
  };
  await cycle();
  assert.equal((await q("select gmr_claim($1) job", other)).job, null);
  await q("update manychat_rules set gmr_enabled=true where id=$1", other);
  await cycle();
  assert.equal(await take(), null);
  assert.equal((await q("select gmr_next_rule(array[$1::uuid]) id", rule)).id, null);
  assert.equal(
    (await q("select gmr_next_rule(array[$1::uuid,$2::uuid]) id", rule, other)).id,
    other,
  );
  const next = (await q("select gmr_claim($1) job", other)).job;
  assert.equal(next.connectionId, conn);
  assert.ok((await q("select gmr_can_send($1,$2,$3) ok", next.id, next.lease, other)).ok);
  await db.exec("set role authenticated");
  await assert.rejects(q("select * from gmr_jobs"), /permission denied/);
  console.log("OK fila, prazos, escopo, reserva única, resposta e RLS");
} finally {
  await db.close();
}
