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
      "create table private.fixture_story_notices(event_key text primary key, payload jsonb);",
      "create function private.queue_automatic_post_notice(uuid,text,jsonb) returns void language sql security definer as $$ insert into private.fixture_story_notices values($2,$3) on conflict do nothing $$;",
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
    "20261203160000avisa_reposicao_instagram.sql",
    "20261208224457_story_lote_repeticao.sql",
    "20261208231306_editor_stories_drive.sql",
    "20261208233340_stories_lote_90.sql",
    "20261209145000_cancelar_programacoes_instagram.sql",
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

  const repeat = (old, next) =>
    value("select public.repeat_story_program($1,$2) value", [id(old), id(next)]);
  await assert.rejects(repeat(13, 14), /story_program_pending/);
  await db.exec("reset role");
  // Resolve the unrelated review fixture before completing the new batch.
  await query(
    "update public.posts set status='cancelled' where schedule_id=$1 and status='needs_review'",
    [id(10)],
  );
  await query(
    "update public.posts set status=\'published\',meta_media_id=id::text where schedule_id=$1",
    [id(13)],
  );
  const batchNotices = (
    await query("select payload from private.fixture_story_notices where event_key=$1", [
      "queue-empty:story:program:" + id(13),
    ])
  ).rows;
  assert.deepEqual(batchNotices, [
    {
      payload: {
        type: "story_queue_empty",
        programId: id(13),
        accountId: account,
        workspaceId: workspace,
      },
    },
  ]);
  await asUser(other);
  await assert.rejects(repeat(13, 14), /workspace_access/);
  await db.exec("reset role");
  await asUser(user);
  assert.equal(await repeat(13, 14), 3);
  assert.equal(await repeat(13, 14), 3);
  await assert.rejects(repeat(13, 15), /story_cycle_already_repeated|story_program_pending/);
  const repeated = (await list()).find((entry) => entry.id === id(14));
  assert.deepEqual(repeated.time_slots, drivePlan.time_slots);
  assert.deepEqual(
    repeated.upcoming.map((job) => job.filename),
    drivePlan.upcoming.map((job) => job.filename),
  );
  assert.equal((await list()).find((entry) => entry.id === id(13)).published, 3);
  await db.exec("reset role");
  await query(
    "update public.posts set status='published',meta_media_id=id::text where schedule_id=$1",
    [id(14)],
  );
  const newAsset = (
    await query("select media_asset_id from public.posts where schedule_id=$1 limit 1", [id(14)])
  ).rows[0].media_asset_id;
  await query("update public.media_assets set archived_at=now() where id=$1", [newAsset]);
  await asUser(user);
  await assert.rejects(repeat(14, 16), /story_cycle_media_unavailable/);
  assert.equal(
    (await list()).some((entry) => entry.id === id(16)),
    false,
  );
  await db.exec("reset role");
  await query("update public.media_assets set archived_at=null where id=$1", [newAsset]);
  const moreStory = { ...folderFiles("story")[1], file_id: "new-photo-300", filename: "offer.jpg" };
  assert.equal(
    await sync("story", "story-folder-test", [...folderFiles("story"), moreStory], false),
    4,
  );
  await asUser(user);
  assert.equal(await create(17, "drive", ["12:00"], "https://example.com/new", 1), 1);
  await db.exec("reset role");
  const stickers = {
    link: { value: "https://example.com/new", x: 31, y: 68 },
    mention: { value: "@perfil", x: 20, y: 30 },
  };
  await query(
    "update public.instagram_story_reminders set stickers=$1,state='done' where story_schedule_id=$2",
    [stickers, id(17)],
  );
  await asUser(user);
  assert.equal(await repeat(17, 18), 1);
  await db.exec("reset role");
  const copied = (
    await query(
      "select link_url,stickers,sticker_x,sticker_y,state from public.instagram_story_reminders where story_schedule_id=$1",
      [id(18)],
    )
  ).rows[0];
  assert.deepEqual(copied, {
    link_url: "https://example.com/new",
    stickers,
    sticker_x: 31,
    sticker_y: 68,
    state: "pending",
  });
  assert.equal(
    (
      await query("select count(*)::int n from private.fixture_story_notices where event_key=$1", [
        "queue-empty:story:program:" + id(17),
      ])
    ).rows[0].n,
    1,
  );
  await asUser(user);
  await db.exec("reset role");
  await query(
    "update public.instagram_story_reminders set state='done' where story_schedule_id=$1",
    [id(18)],
  );
  const fresh = [310, 311, 312].map((n) => ({
    ...folderFiles("story")[n % 3],
    file_id: "fresh-" + n,
    filename: "story-" + n + (n === 310 ? ".jpg" : n === 311 ? ".png" : ".mp4"),
    mime: n === 310 ? "image/jpeg" : n === 311 ? "image/png" : "video/mp4",
  }));
  assert.equal(
    await sync("story", "story-folder-test", [...folderFiles("story"), moreStory, ...fresh], false),
    7,
  );
  const assets = (
    await query(
      "select media_asset_id,file_id from public.instagram_drive_files where file_id like 'fresh-%' order by file_id",
    )
  ).rows;
  const dates = (
    await query(
      "select ((now() at time zone 'America/Sao_Paulo')::date+1+time '11:00') at time zone 'America/Sao_Paulo' as a, ((now() at time zone 'America/Sao_Paulo')::date+2+time '19:30') at time zone 'America/Sao_Paulo' as b, ((now() at time zone 'America/Sao_Paulo')::date+4+time '08:00') at time zone 'America/Sao_Paulo' as c",
    )
  ).rows[0];
  const links = [
    { link: { value: "https://example.com/first", title: "Primeira oferta", x: 20, y: 45 } },
    {
      link: { value: "https://example.com/second", title: "Segunda oferta", x: 70, y: 82 },
      mention: { value: "@perfil", x: 40, y: 35 },
    },
    {},
  ];
  const items = assets.map((a, i) => ({
    asset_id: a.media_asset_id,
    scheduled_at: [dates.a, dates.b, dates.c][i],
    stickers: links[i],
    audience: "story",
    assisted: i < 2,
  }));
  const editBatch = (actor, idNum, rows) =>
    value("select public.schedule_drive_story_editor($1,$2,$3,$4,$5) value", [
      id(idNum),
      workspace,
      account,
      actor,
      JSON.stringify(rows),
    ]);
  await assert.rejects(editBatch(other, 20, items), /workspace_access/);
  assert.equal(
    await value(
      "select has_function_privilege('authenticated','public.schedule_drive_story_editor(uuid,uuid,uuid,uuid,jsonb)','execute') value",
    ),
    false,
  );
  await assert.rejects(editBatch(user, 20, [items[0], items[0]]), /invalid_story_program/);
  await assert.rejects(
    editBatch(user, 20, [...items.slice(0, 2), { ...items[2], asset_id: id(999) }]),
    /story_cycle_media_unavailable/,
  );
  assert.equal(
    await value("select count(*)::int value from public.publishing_schedules where id=$1", [
      id(20),
    ]),
    0,
  );
  assert.equal(await editBatch(user, 20, items), 3);
  assert.equal(await editBatch(user, 20, items), 3);
  const editorRows = (
    await query(
      "select link_url,link_title,sticker_x,sticker_y,stickers from public.instagram_story_reminders where story_schedule_id=$1 order by scheduled_at",
      [id(20)],
    )
  ).rows;
  assert.deepEqual(
    editorRows,
    links.slice(0, 2).map((l) => ({
      link_url: l.link.value,
      link_title: l.link.title,
      sticker_x: l.link.x,
      sticker_y: l.link.y,
      stickers: l,
    })),
  );
  assert.equal(
    await value("select count(*)::int value from public.posts where schedule_id=$1", [id(20)]),
    1,
  );
  await query(
    "update public.posts set status='published',meta_media_id=id::text where schedule_id=$1",
    [id(20)],
  );
  await query(
    "update public.instagram_story_reminders set state='done' where story_schedule_id=$1",
    [id(20)],
  );
  await asUser(user);
  assert.equal(await repeat(20, 21), 3);
  const editedRepeat = (await list()).find((entry) => entry.id === id(21));
  assert.equal(editedRepeat.story_editor, true);
  assert.equal(editedRepeat.assisted, 2);
  await db.exec("reset role");
  const timesFor = async (batch) =>
    (
      await query(
        "select to_char(t at time zone 'America/Sao_Paulo','HH24:MI') as local_time, ((t at time zone 'America/Sao_Paulo')::date-min((t at time zone 'America/Sao_Paulo')::date) over()) as offset_day from (select scheduled_at t from public.posts where schedule_id=$1 union all select scheduled_at from public.instagram_story_reminders where story_schedule_id=$1) q order by t",
        [id(batch)],
      )
    ).rows;
  assert.deepEqual(await timesFor(20), await timesFor(21));
  assert.deepEqual(
    (
      await query(
        "select link_url,link_title,sticker_x,sticker_y,stickers from public.instagram_story_reminders where story_schedule_id=$1 order by scheduled_at",
        [id(21)],
      )
    ).rows,
    editorRows,
  );
  await db.exec("reset role");
  await query(
    "update public.posts set status='published',meta_media_id=id::text where schedule_id=$1",
    [id(21)],
  );
  await query(
    "update public.instagram_story_reminders set state='done' where story_schedule_id=$1",
    [id(21)],
  );
  const large = Array.from({ length: 48 }, (_, i) => ({
    ...folderFiles("story")[0],
    file_id: "large-batch-" + String(i).padStart(2, "0"),
    filename: "large-" + String(i).padStart(2, "0") + ".mp4",
  }));
  assert.equal(
    await sync(
      "story",
      "story-folder-test",
      [...folderFiles("story"), moreStory, ...fresh, ...large],
      false,
    ),
    55,
  );
  const largeAssets = (
    await query(
      "select media_asset_id from public.instagram_drive_files where file_id like 'large-batch-%' order by file_id",
    )
  ).rows;
  const largeDates = (
    await query(
      "select ((now() at time zone 'America/Sao_Paulo')::date+day+time '09:00') at time zone 'America/Sao_Paulo' as date from generate_series(1,48) day order by day",
    )
  ).rows;
  const largeItems = largeAssets.map((a, i) => ({
    asset_id: a.media_asset_id,
    scheduled_at: largeDates[i].date,
    stickers: {},
    audience: "story",
    assisted: false,
  }));
  const unusedBefore = await value("select public.used_drive_story_assets($1,$2) value", [
    workspace,
    account,
  ]);
  assert.ok(largeAssets.every((a) => !unusedBefore.includes(a.media_asset_id)));
  assert.equal(await editBatch(user, 22, largeItems), 48);
  const usedAfter = await value("select public.used_drive_story_assets($1,$2) value", [
    workspace,
    account,
  ]);
  assert.ok(largeAssets.every((a) => usedAfter.includes(a.media_asset_id)));
  assert.equal(
    await value(
      "select has_function_privilege('authenticated','public.used_drive_story_assets(uuid,uuid)','execute') value",
    ),
    false,
  );
  assert.equal(
    await value("select count(*)::int value from public.posts where schedule_id=$1", [id(22)]),
    48,
  );
  // Cancellation never removes media, never changes confirmed/processing jobs,
  // and is limited to an authorized workspace/account.
  const cancelled = (batch) => value("select public.cancel_story_program($1) value",[id(batch)]);
  await query("update public.posts set status='published',meta_media_id=id::text where id=(select id from public.posts where schedule_id=$1 order by scheduled_at limit 1)",[id(22)]);
  await query("update public.posts set status='processing' where id=(select id from public.posts where schedule_id=$1 and status='scheduled' order by scheduled_at limit 1)",[id(22)]);
  await asUser(other);
  await assert.rejects(cancelled(22), /workspace_access/);
  await asUser(user);
  assert.equal(await cancelled(22),46);
  assert.equal(await cancelled(22),0);
  await assert.rejects(toggle(22,true), /story_program_cancelled/);
  const cancelledProgram=(await list()).find(entry=>entry.id===id(22));
  assert.ok(cancelledProgram.story_cancelled_at);
  assert.equal(cancelledProgram.cancellable,0);
  assert.equal(cancelledProgram.enabled,false);
  assert.equal(cancelledProgram.published,1);
  assert.equal(cancelledProgram.pending,1);
  await db.exec("reset role");
  assert.equal(await value("select count(*)::int value from public.posts where schedule_id=$1 and status='cancelled'",[id(22)]),46);
  const reelAssets=(await query("select media_asset_id from public.instagram_drive_files where account_id=$1 and content_kind='reel' order by file_id",[account])).rows;
  const reelAsset=reelAssets[0].media_asset_id;
  for (const [offset,state] of [[1,"scheduled"],[2,"paused"],[3,"published"],[4,"processing"]]) {
    await query("insert into public.posts(workspace_id,instagram_account_id,media_asset_id,content_type,scheduled_at,timezone,status,created_by) values($1,$2,$3,'reel',now()+make_interval(days=>$4),'America/Sao_Paulo',$5::public.post_status,$6)",[workspace,account,reelAsset,offset,state,user]);
  }
  // More than one UI page, plus the scheduled and paused rows above.
  await query(`insert into public.posts(workspace_id,instagram_account_id,media_asset_id,content_type,scheduled_at,timezone,status,created_by)
    select $1,$2,$3,'reel',now()+make_interval(days=>d),'America/Sao_Paulo','scheduled',$4
    from generate_series(5,149) d`, [workspace,account,reelAsset,user]);
  const cancelReels=()=>value("select public.cancel_reel_schedule($1,$2) value",[workspace,account]);
  await asUser(other);
  await assert.rejects(cancelReels(),/workspace_access/);
  await asUser(user);
  assert.equal(await cancelReels(),147);
  assert.equal(await cancelReels(),0);
  await db.exec("reset role");
  assert.equal(await value("select count(*)::int value from public.posts where instagram_account_id=$1 and content_type='reel' and status='cancelled'",[account]),147);
  assert.equal(await value("select count(*)::int value from public.posts where instagram_account_id=$1 and content_type='reel' and status in ('published','processing')",[account]),2);
  console.log("PASS: 147 pending Reels cancelled across pages, processing and published preserved");
  await asUser(user);
  console.log(
    "PASS: one, two and three daily slots, existing library references, safe queue recovery, pause/resume, scope, no duplicates and Drive inventory",
  );
} finally {
  await db.close();
}
