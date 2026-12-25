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
  await db.exec(await migration("20261225150000_shared_direct"));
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
  const post = async (ws = a, acct = account, type = "reel") =>
    (
      await sql(
        "insert into posts(workspace_id,instagram_account_id,content_type) values($1,$2,$3) returning id",
        [ws, acct, type],
      )
    ).id;
  const bind = (id, mid = null) =>
    sql(
      "insert into manychat_rules(workspace_id,connection_id,name,keyword,opening_message,response_url,active,scheduled_post_id,media_id) values($1,$2,'Teste','guia','Guia','https://example.com',true,$3,$4) returning media_id",
      [a, c, id, mid],
    );
  const publish = (id, mid) =>
    sql("update posts set status='published',meta_media_id=$2 where id=$1", [id, mid]);
  const get = (id) =>
    sql("select active,media_id from manychat_rules where scheduled_post_id=$1", [id]);
  const x = await post(),
    y = await post();
  await assert.rejects(bind(await post(b)), /incompatível/);
  await assert.rejects(bind(await post(a, uid)), /incompatível/);
  await assert.rejects(bind(await post(a, account, "story")), /incompatível/);
  await assert.rejects(bind(x, "33"), /divergente/);
  assert.equal((await bind(x)).media_id, null);
  await bind(y);
  await assert.rejects(bind(x), /duplicate/);
  const claim = async (key, media) => {
    await sql(
      "insert into manychat_events(workspace_id,connection_id,event_key,kind,external_comment_id,body,occurred_at,sender_id,media_id) values($1,$2,$3,'comment',$3,'GUIA',now(),'21',$4)",
      [a, c, key, media],
    );
    return (await sql("select manychat_claim() as job")).job;
  };
  assert.equal((await claim("100", "321")).status, "blocked");
  await publish(x, "321");
  assert.equal((await claim("101", "888")).status, "blocked");
  assert.equal((await claim("102", "321")).type, "private");
  assert.deepEqual(await get(x), { active: true, media_id: "321" });
  assert.equal((await get(y)).media_id, null);
  await publish(y, "321");
  assert.equal((await get(y)).active, false);
  const z = await post();
  await publish(z, "654");
  assert.equal((await bind(z)).media_id, "654");
  const w = await post();
  await bind(w);
  await sql("update posts set status='cancelled' where id=$1", [w]);
  assert.equal((await get(w)).active, false);
  const finish = async (job, result = "accepted") =>
    sql("select manychat_finish($1,$2,$3,$4)", [job.id, job.lease, result, "ok"]);
  const menu = [
    { title: "GUIA", url: "https://example.com" },
    { title: "SKILL", url: "https://example.com/s" },
    { title: "PROMPTS", url: "https://example.com/p" },
  ];
  await sql(
    "update manychat_rules set delivery_mode='buttons',delivery_text='Veja os materiais',buttons=$1 where scheduled_post_id=$2",
    [JSON.stringify(menu), z],
  );
  const event = async (key, kind, body, media = "654") => {
    if (kind === "message") await new Promise((resolve) => setTimeout(resolve, 10));
    await sql(
      "insert into manychat_events(workspace_id,connection_id,event_key,kind,external_comment_id,body,occurred_at,sender_id,media_id) values($1,$2,$3,$4,case when $4='comment' then $3 end,$5,now(),'33',$6)",
      [a, c, key, kind, body, media],
    );
    return (await sql("select manychat_claim() as job")).job;
  };
  const ask = await event("201", "comment", "GUIA");
  assert.equal(ask.type, "private");
  assert.equal(ask.buttons, null);
  await finish(ask);
  assert.equal((await event("202", "message", "não")).status, "blocked");
  const delivery = await event("203", "message", "Sim");
  assert.deepEqual(delivery.buttons, menu);
  assert.equal(delivery.text, "Veja os materiais");
  await finish(delivery, "window_closed");
  assert.match(
    (await sql("select reason from manychat_events where id=$1", [delivery.id])).reason,
    /2534022/,
  );
  await sql(
    "update manychat_rules set delivery_mode='direct',buttons='[]' where scheduled_post_id=$1",
    [z],
  );
  const direct = await event("204", "comment", "GUIA");
  assert.equal(direct.text, "Guia\nhttps://example.com");
  await finish(direct);
  assert.equal((await event("205", "message", "Sim")).status, "blocked");
  const pilots = JSON.parse(await readFile("tests/mousefy-pilots.json", "utf8"));
  let seq = 900;
  for (const [keyword, id, mid, copy] of pilots) {
    const p = await post();
    const url = "https://gmr-guias.pages.dev/pdf/GMR-" + id + ".pdf";
    const buttons = [
      {
        title: ["📘 GUIA COMPLETO", "🎁 PROMPTS GRÁTIS", "🎬 COPIE MINHA SKILL"][
          pilots.findIndex((row) => row[1] === id)
        ],
        url,
      },
    ];
    await sql(
      "insert into manychat_rules(workspace_id,connection_id,name,keyword,opening_message,response_url,active,scheduled_post_id,delivery_mode,delivery_text,buttons) values($1,$2,$3,$4,'Responda SIM',$5,true,$6,'buttons',$7,$8)",
      [a, c, keyword, keyword.toLowerCase(), url, p, copy, JSON.stringify(buttons)],
    );
    const trigger = (kind, body, media = mid) => event(String(++seq), kind, body, media);
    assert.equal((await trigger("comment", keyword)).status, "blocked");
    await publish(p, mid);
    assert.equal((await trigger("comment", keyword, "99999")).status, "blocked");
    const first = await trigger("comment", keyword);
    assert.equal(first.type, "private");
    await finish(first);
    const msg = await trigger("message", "RECEBER " + keyword);
    assert.deepEqual(msg.buttons, buttons);
    assert.equal(msg.text, copy);
    await finish(msg);
    assert.equal((await trigger("message", "SIM")).status, "blocked");
    await sql(
      "update manychat_rules set delivery_mode='direct', buttons='[]',opening_message='Seu material' where scheduled_post_id=$1",
      [p],
    );
    const instant = await trigger("comment", keyword);
    assert.equal(instant.text, "Seu material" + String.fromCharCode(10) + url);
    await finish(instant);
    await sql(
      "update manychat_rules set delivery_mode='follow',buttons=$1 where scheduled_post_id=$2",
      [JSON.stringify(buttons), p],
    );
    const offer = await trigger("comment", keyword);
    assert.equal(offer.follow, true);
    assert.equal(offer.buttons, null);
    await finish(offer);
    assert.equal((await trigger("message", "SIM")).status, "blocked");
    const pending = await trigger("message", "GMR_WANT");
    assert.equal(pending.follow, true);
    await finish(pending, "waiting_follow");
    const unlocked = await trigger("message", "GMR_CHECK");
    assert.deepEqual(unlocked.buttons, buttons);
    await finish(unlocked);
    assert.equal((await trigger("message", "GMR_CHECK")).status, "blocked");
    console.log(keyword, mid, url, "OK");
  }
  await sql("update instagram_accounts set connection_status='connected' where id=$1", [account]);
  const { orderReelVideos, buildReelSchedule } = await import("../src/lib/postkit-reel-batch.ts");
  const ordered = orderReelVideos(
    ["Reel 10.mp4", "Reel 2.mp4", "Reel 1.mp4"].map((name) => ({ name, importPosition: null })),
    "numeric",
    true,
  );
  const schedule = buildReelSchedule(
    ordered,
    3,
    "2030-10-07",
    ["18:00", "19:00"],
    "America/Sao_Paulo",
  );
  assert.deepEqual(
    schedule.map((x) => x.video.name),
    ["Reel 1.mp4", "Reel 2.mp4", "Reel 10.mp4"],
  );
  const records = schedule.map((slot, i) => ({
    idempotency_key: crypto.randomUUID(),
    media_asset_id: crypto.randomUUID(),
    scheduled_at: slot.scheduledAt,
    workspace_id: a,
    instagram_account_id: account,
    direct: { keyword: ["MUSE", "PROMPTS", "SKILL"][i], url: "https://example.com/" + (i + 1) },
  }));
  await sql("select set_config('test.user',$1,false)", [uid]);
  const batch = (inputs, ws = a) =>
    sql("select public.schedule_reviewed_reels_with_direct($1,$2,$3,'skip',true) as n", [
      ws,
      account,
      JSON.stringify(inputs),
    ]);
  for (const record of records)
    await sql(
      "insert into media_assets(id,workspace_id,reel_account_id,status,mime_type) values($1,$2,$3,'uploaded','video/mp4')",
      [record.media_asset_id, a, account],
    );
  Object.assign(records[0].direct, {
    opening_message: "Quer os arquivos da Muse?",
    delivery_text: "Aqui estão o guia e os prompts.",
    buttons: [
      { title: "Abrir guia", url: records[0].direct.url },
      { title: "Abrir prompts", url: "https://example.com/prompts" },
      { title: "Abrir exemplos", url: "https://example.com/exemplos" },
    ],
  });
  const fullDirect = records[0].direct;
  for (const overrides of [
    { buttons: [] },
    { buttons: [null] },
    { buttons: [...fullDirect.buttons, { title: "Extra", url: "https://example.com/extra" }] },
    { buttons: [fullDirect.buttons[0], { ...fullDirect.buttons[1], url: "https://EXAMPLE.COM/1" }] },
    { buttons: [fullDirect.buttons[0], { ...fullDirect.buttons[1], url: "https://example.com:443/1" }] },
    { buttons: [fullDirect.buttons[1]] },
    { buttons: [fullDirect.buttons[0], { ...fullDirect.buttons[1], url: "https://links.internal/a" }] },
    { buttons: [fullDirect.buttons[0], { ...fullDirect.buttons[1], url: "https://127.0.0.1/a" }] },
    { buttons: [fullDirect.buttons[0], { ...fullDirect.buttons[1], url: "http://example.com/a" }] },
    { buttons: [fullDirect.buttons[0], { ...fullDirect.buttons[1], title: "a".repeat(21) }] },
    { opening_message: 123 },
    { delivery_text: " ".repeat(4) },
  ]) {
    await assert.rejects(
      batch([records[1], { ...records[0], direct: { ...fullDirect, ...overrides } }]),
      /invalid_direct_material/,
    );
  }
  await assert.rejects(
    batch([{ ...records[0], direct: { keyword: "MUSE", url: "https://bad@sample.com" } }]),
    /invalid_direct_material/,
  );
  assert.equal(
    (
      await sql("select count(*)::int n from posts where idempotency_key=any($1::uuid[])", [
        records.map((record) => record.idempotency_key),
      ])
    ).n,
    0,
  );
  const outside = (await sql("insert into auth.users values(gen_random_uuid()) returning id")).id;
  await sql("select set_config('test.user',$1,false)", [outside]);
  await assert.rejects(batch(records), /workspace_access/);
  await sql("select set_config('test.user',$1,false)", [uid]);
  assert.equal((await batch(records)).n, 3);
  assert.equal((await batch(records)).n, 0);
  assert.equal(
    (await sql("select count(*)::int n from manychat_rules r join posts p on p.id=r.scheduled_post_id where p.idempotency_key=$1", [
      records[0].idempotency_key,
    ])).n,
    1,
  );
  for (const overrides of [
    { opening_message: "Outra abertura" },
    { delivery_text: "Outra entrega" },
    { buttons: fullDirect.buttons.slice(0, 2) },
  ]) {
    await assert.rejects(
      batch([{ ...records[0], direct: { ...fullDirect, ...overrides } }]),
      /direct_rule_conflict/,
    );
  }
  await assert.rejects(
    batch([{ ...records[0], direct: { ...records[0].direct, keyword: "ERRADO" } }]),
    /direct_rule_conflict/,
  );
  for (const [i, record] of records.entries()) {
    const post = (
      await sql("select id from posts where idempotency_key=$1", [record.idempotency_key])
    ).id;
    const rule = await sql(
      "select media_id,response_url,opening_message,delivery_mode,delivery_text,buttons from manychat_rules where scheduled_post_id=$1",
      [post],
    );
    assert.deepEqual(rule, {
      media_id: null,
      response_url: record.direct.url,
      opening_message: record.direct.opening_message ?? "Quer o material deste Reel? Toque em Quero receber.",
      delivery_mode: "follow",
      delivery_text: record.direct.delivery_text ?? "🔐 Aqui está o material que você pediu!",
      buttons: record.direct.buttons ?? [{ title: "Abrir material", url: record.direct.url }],
    });
    assert.equal(
      (await event(String(++seq), "comment", record.direct.keyword, String(850 + i))).status,
      "blocked",
    );
    await publish(post, String(850 + i));
    const wrong = records[(i + 1) % records.length].direct.keyword;
    assert.equal((await event(String(++seq), "comment", wrong, String(850 + i))).status, "blocked");
    const offer = await event(String(++seq), "comment", record.direct.keyword, String(850 + i));
    assert.equal(offer.type, "private");
    assert.equal(offer.text, rule.opening_message);
    await finish(offer);
    const menu = await event(String(++seq), "message", "GMR_WANT", String(850 + i));
    assert.deepEqual(menu.buttons, rule.buttons);
    assert.equal(menu.text, rule.delivery_text);
    await finish(menu);
  }
  await db.exec(await migration("20261221180000_instagram_trial_reels"));
  await db.exec(await migration("20261225151000_reel_account_batches"));
  const second = (await sql("insert into instagram_accounts(workspace_id,instagram_user_id,username,connection_status) values($1,'91','demo2','connected') returning id",[a])).id;
  const media2 = crypto.randomUUID();
  await sql("insert into media_assets(id,workspace_id,reel_account_id,status,mime_type) values($1,$2,$3,'uploaded','video/mp4')",[media2,a,second]);
  const multi = rows => sql("select public.schedule_reviewed_account_batches($1,$2,$3,'skip',true) as n",[a, account, JSON.stringify(rows)]);
  const one = {...records[0],scheduled_at:"2031-02-01T18:00:00Z", idempotency_key:crypto.randomUUID()};
  const two = {...one, instagram_account_id:second, media_asset_id:media2, idempotency_key:crypto.randomUUID()};
  await assert.rejects(multi([one,two]),/direct_not_connected/);
  assert.equal((await sql("select count(*)::int n from posts where idempotency_key=$1",[one.idempotency_key])).n,0);
  await sql("insert into manychat_connections(workspace_id,account_id,ig_user_id,status,access_token_ciphertext,expires_at) values($1,$2,'91','connected','fixture',now()+interval '1 day')",[a,second]);
  await assert.rejects(multi([one,{...two, media_asset_id:one.media_asset_id}]),/invalid_account_media/);
  assert.equal((await multi([one,two])).n,2);
  assert.equal((await multi([one,two])).n,0);
  await assert.rejects(multi([one,{...two,caption:"changed"}]),/batch_conflict/);
  console.log("Automatic Post + ManyChat OK");
} finally {
  await db.close();
}
