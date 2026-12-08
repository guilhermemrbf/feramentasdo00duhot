import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const require = createRequire(
  resolve(process.env.INTELLIGENCE_PG_TEST_DEPS || ".", "package.json"),
);
const { PGlite } = require("@electric-sql/pglite");
let db = new PGlite();
const id = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const [user, other, workspace, account] = [1, 2, 3, 4].map(id);
const query = (sql, args = []) => db.query(sql, args);
const value = async (sql, args) => (await query(sql, args)).rows[0]?.value;
async function asUser(actor) {
  await db.exec("reset role");
  await query("select set_config('request.jwt.claim.sub',$1,false)", [actor]);
  await db.exec("set role authenticated");
}
const create = (n, source, times, link = null, days = 7) =>
  value(
    "select public.activate_story_program($1,$2,$3,$4,(now() at time zone 'America/Sao_Paulo')::date+1,$5,$6,$7,31,68) value",
    [id(n), workspace, account, source, days, times, link],
  );
const list = () => value("select public.list_story_programs($1,$2) value", [workspace, account]);
const toggle = (n, enabled) =>
  value("select public.set_story_program_enabled($1,$2) value", [id(n), enabled]);
const claim = async () => (await query("select * from public.claim_instagram_publish_step()")).rows;
const checkpoint = (post, step, container = null, media = null) =>
  value("select public.checkpoint_instagram_publish($1,$2,$3,$4,$5,null) value", [
    post.id,
    post.worker_lease_id,
    step,
    container,
    media,
  ]);
try {
  await db.exec(
    [
      "create role anon; create role authenticated; create role service_role bypassrls;",
      "create schema auth; create table auth.users(id uuid primary key, tier text default 'approved');",
      "create schema storage; create table storage.objects(bucket_id text,name text,metadata jsonb,created_at timestamptz default now());",
      "create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);",
      "create schema private; create table private.instagram_worker_destination(singleton boolean,origin text);",
      "create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;",
      "create function private.platform_user_status(p_user uuid) returns text language sql stable as $$select tier from auth.users where id=p_user$$;",
      "create function public.platform_is_approved() returns boolean language sql stable security definer as $$select private.platform_user_status(auth.uid())='approved'$$;",
      "grant usage on schema public,auth to authenticated,service_role;",
      "grant usage on schema storage to authenticated; grant select on storage.objects to authenticated;",
    ].join("\n"),
  );
  for (const name of [
    "20261013010000_postkit_instagram_foundation.sql",
    "20261017010000_postkit_instagram_worker.sql",
    "20261103010000_instagram_resumable_queue.sql",
    "20261109170000_instagram_story_reminders.sql",
    "20261109183000_instagram_story_composer.sql",
    "20261110110000_instagram_reel_loops.sql",
    "20261110120000_reel_batch_details.sql",
    "20261110143000_reel_media_by_account.sql",
    "20261121160000_instagram_drive_library.sql",
    "20261202050000corrige_agenda_instagram.sql",
    "20261204115518_programacao_stories.sql",
    "20261205183653_drive_stories_separado.sql",
    "20261205185932_restringir_funcoes_internas.sql",
    "20261208221819_drive_stories_imagens.sql",
  ]) {
    let sql = (
      await readFile(new URL("../supabase/migrations/" + name, import.meta.url), "utf8")
    ).replace("create extension if not exists pgcrypto;", "");
    await db.exec(sql);
  }
  assert.equal(
    await value(
      "select has_function_privilege('anon','public.is_workspace_member(uuid)','EXECUTE') value",
    ),
    false,
  );
  assert.equal(
    await value(
      "select has_function_privilege('authenticated','public.is_workspace_member(uuid)','EXECUTE') value",
    ),
    true,
  );
  assert.equal(
    await value(
      "select has_function_privilege('authenticated','public.guard_reel_post_media_account()','EXECUTE') value",
    ),
    false,
  );
  await query("insert into auth.users(id) values($1),($2)", [user, other]);
  await query(
    "insert into public.workspaces(id,name,owner_id,timezone) values($1,'Story',$2,'America/Sao_Paulo')",
    [workspace, user],
  );
  await query(
    "insert into public.instagram_accounts(id,workspace_id,instagram_user_id,username,connection_status) values($1,$2,'1','fixture','connected')",
    [account, workspace],
  );
  async function addObjects(from, through) {
    for (let n = from; n <= through; n++)
      await query(
        "insert into storage.objects(bucket_id,name,metadata) values('postkit-media',$1,$2)",
        [
          workspace + "/stories/" + account + "/" + id(n) + "--video-" + n + ".mp4",
          { mimetype: "video/mp4", size: "42" },
        ],
      );
  }
  await addObjects(100, 105);
  await asUser(other);
  assert.deepEqual(await list(), []);
  await assert.rejects(create(10, "library", ["12:00"]), /workspace_access/);
  await asUser(user);
  await assert.rejects(create(10, "library", ["12:00", "12:00"]), /invalid_story_program/);
  assert.equal(await create(10, "library", ["12:00"]), 6);
  assert.equal(await create(10, "library", ["12:00"]), 6);
  assert.equal((await list())[0].pending, 6);
  assert.equal((await list())[0].upcoming.length, 5);
  await assert.rejects(create(11, "library", ["12:00"]), /story_program_pending/);
  assert.equal(await toggle(10, false), false);
  await db.exec("reset role");
  const snapshot = await db.dumpDataDir();
  await db.close();
  db = new PGlite({ loadDataDir: snapshot });
  await asUser(user);
  assert.equal((await list())[0].pending, 6);
  assert.equal((await list())[0].enabled, false);

  await db.exec("reset role");
  await query("update public.posts set scheduled_at=now()-interval '1 hour' where schedule_id=$1", [
    id(10),
  ]);
  assert.equal((await claim()).length, 0);
  await asUser(user);
  assert.equal((await list())[0].enabled, false);
  assert.equal(await toggle(10, true), true);
  assert.equal((await list())[0].pending, 6);
  await db.exec("reset role");
  assert.equal(
    Number(
      await value(
        "select count(*) value from public.posts where schedule_id=$1 and scheduled_at<=now()",
        [id(10)],
      ),
    ),
    0,
  );

  await query("update public.posts set scheduled_at=now()-interval '1 hour' where schedule_id=$1", [
    id(10),
  ]);
  assert.equal((await claim()).length, 0);
  assert.equal(
    Number(
      await value(
        "select count(*) value from public.posts where schedule_id=$1 and scheduled_at<=now()",
        [id(10)],
      ),
    ),
    0,
  );
  const [preparedFailure] = (
    await query("select id from public.posts where schedule_id=$1 order by scheduled_at limit 1", [
      id(10),
    ])
  ).rows;
  await query("update public.posts set scheduled_at=now()-interval '1 minute' where id=$1", [
    preparedFailure.id,
  ]);
  const [failing] = await claim();
  assert.equal(await checkpoint(failing, "failed"), true);
  await asUser(user);
  assert.equal(
    await value("select public.retry_story_program_post($1) value", [preparedFailure.id]),
    true,
  );
  assert.equal(
    await value("select public.retry_story_program_post($1) value", [preparedFailure.id]),
    false,
  );
  await db.exec("reset role");
  const row = (
    await query("select id from public.posts where schedule_id=$1 order by scheduled_at limit 1", [
      id(10),
    ])
  ).rows[0];
  await query("update public.posts set scheduled_at=now()-interval '1 minute' where id=$1", [
    row.id,
  ]);
  let [post] = await claim();
  assert.equal(post.id, row.id);
  assert.equal((await claim()).length, 0);
  assert.equal(await checkpoint(post, "waiting", "container"), true);
  assert.equal((await claim()).length, 0);
  await query("update public.posts set next_attempt_at=now()-interval '1 second' where id=$1", [
    row.id,
  ]);
  [post] = await claim();
  assert.equal(post.meta_container_id, "container");
  assert.equal(await checkpoint(post, "publishing", "container"), true);
  await query("update public.posts set worker_lease_until=now()-interval '1 second' where id=$1", [
    row.id,
  ]);
  assert.equal((await claim()).length, 0);
  assert.equal(
    await value("select status value from public.posts where id=$1", [row.id]),
    "needs_review",
  );
  await asUser(user);
  assert.equal(await value("select public.retry_story_program_post($1) value", [row.id]), false);
  await db.exec("reset role");
  await query(
    "update public.posts set status='published' where schedule_id=$1 and status='scheduled'",
    [id(10)],
  );

  await addObjects(106, 111);
  await asUser(user);
  assert.equal(await create(11, "library", ["09:00", "18:00"], "https://example.com/oferta"), 6);
  const plan = (await list()).find((entry) => entry.id === id(11));
  assert.equal(plan.pending, 6);
  assert.deepEqual(plan.time_slots, ["09:00:00", "18:00:00"]);
  await db.exec("reset role");
  const reminders = (
    await query(
      "select link_url,sticker_x,sticker_y,source_path,to_char(scheduled_at at time zone 'America/Sao_Paulo','HH24:MI') as local_at from public.instagram_story_reminders order by scheduled_at",
    )
  ).rows;
  assert.equal(reminders.length, 6);
  for (const [n, r] of reminders.entries()) {
    assert.equal(r.link_url, "https://example.com/oferta");
    assert.equal(r.sticker_x, 31);
    assert.equal(r.sticker_y, 68);
    assert.match(r.source_path, /video-10[6-9]|video-11[01]/);
    assert.equal(r.local_at, n % 2 ? "18:00" : "09:00");
  }
  await query(
    "update public.instagram_story_reminders set state='done' where story_schedule_id=$1",
    [id(11)],
  );
  await asUser(user);
  await assert.rejects(create(12, "library", ["10:00"]), /story_program_empty/);
  await db.exec("reset role");

  const folderFiles = (kind) =>
    [200, 201, 202].map((n) => ({
      file_id: "file" + n,
      revision: "1",
      checksum: "md5",
      size_bytes: 42,
      filename:
        kind +
        "-" +
        n +
        (kind === "story" && n === 201 ? ".jpg" : kind === "story" && n === 202 ? ".png" : ".mp4"),
      mime:
        kind === "story" && n === 201
          ? "image/jpeg"
          : kind === "story" && n === 202
            ? "image/png"
            : "video/mp4",
    }));
  const sync = (kind, folder, files = folderFiles(kind), connect = true) =>
    value("select public.sync_instagram_drive_library_for_content($1,$2,$3,$4,$5,$6,$7,$8) value", [
      workspace,
      account,
      user,
      folder,
      kind,
      JSON.stringify(files),
      connect,
      kind,
    ]);
  assert.equal(await sync("reel", "reel-folder-test"), 3);
  await asUser(user);
  await assert.rejects(create(13, "drive", ["12:00"]), /story_program_empty/);
  await db.exec("reset role");
  await assert.rejects(sync("story", "reel-folder-test"), /drive_folder_already_used/);
  assert.equal(await sync("story", "story-folder-test"), 3);
  assert.equal(await sync("story", "story-folder-test", folderFiles("story"), false), 3);
  assert.equal(Number(await value("select count(*) value from public.instagram_drive_files")), 6);
  await query("select public.disconnect_instagram_drive_library($1,$2,$3)", [
    workspace,
    account,
    user,
  ]);
  assert.equal(
    await value(
      "select folder_id value from public.instagram_drive_sources where content_kind='story'",
    ),
    "story-folder-test",
  );
  assert.equal(
    Number(
      await value(
        "select count(*) value from public.media_assets where storage_path like 'drive/story/%' and archived_at is null",
      ),
    ),
    3,
  );
  await asUser(user);
  assert.equal(await create(13, "drive", ["16:00", "20:00", "12:00"], null, 1), 3);
  const drivePlan = (await list()).find((entry) => entry.id === id(13));
  assert.deepEqual(drivePlan.time_slots, ["12:00:00", "16:00:00", "20:00:00"]);
  assert.deepEqual(
    drivePlan.upcoming.map((job) => job.filename),
    ["story-200.mp4", "story-201.jpg", "story-202.png"],
  );
  console.log(
    "PASS: one, two and three daily slots, existing library references, safe queue recovery, pause/resume, scope, no duplicates and Drive inventory",
  );
} finally {
  await db.close();
}
