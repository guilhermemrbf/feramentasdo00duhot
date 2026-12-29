// Set INTELLIGENCE_PG_TEST_DEPS to the directory containing @electric-sql/pglite.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(
  resolve(process.env.INTELLIGENCE_PG_TEST_DEPS || ".", "package.json"),
);
const { PGlite } = require("@electric-sql/pglite");
const db = new PGlite();
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [actor, space, other, account, video, cover, grant, request, photo, storyRequest] =
  Array.from({ length: 10 }, (_, index) => id(index + 1));
const future = (hours) => new Date(Date.now() + hours * 3600_000).toISOString();
const [initialTime, newTime, storyTime] = [24, 26, 30].map(future);
const reel = {
  requestId: request,
  accountId: account,
  assetId: video,
  coverAssetId: cover,
  caption: "Legenda",
  confirmed: true,
  scheduledAt: initialTime,
  direct: {
    keyword: "GUIA",
    url: "https://material.mousefy.com/guia",
    opening_message: "Quer receber o guia?",
    delivery_text: "Abra o material",
    buttons: [{ title: "Abrir", url: "https://material.mousefy.com/guia" }],
  },
};
const operate = async (action, args, wid = space) =>
  (
    await db.query("select public.mcp_operate($1,$2,$3,$4,$5,'fixture') value", [
      action,
      { ...args, confirmed: true },
      actor,
      wid,
      grant,
    ])
  ).rows[0].value;
const schedule = (args = reel, wid = space) => operate("mousefy_schedule_reel", args, wid);
const edit = (action, args) => operate(action, args);
const migration = async (file) =>
  db.exec(
    (
      await readFile(new URL(`../supabase/migrations/${file}.sql`, import.meta.url), "utf8")
    ).replace("create extension if not exists pgcrypto;", ""),
  );

try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key, active boolean default true,
      deleted_at timestamptz,banned_until timestamptz);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
    $$;
    create schema storage;
    create table storage.objects(bucket_id text,name text,metadata jsonb,created_at timestamptz default now());
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create schema private;
    create table private.instagram_worker_destination(singleton boolean,origin text);
    create function public.platform_approved_user(p_user uuid) returns boolean language sql stable as $$
      select coalesce((select active from auth.users where id=p_user),false)
    $$;
    create function public.platform_is_approved() returns boolean language sql stable as $$
      select public.platform_approved_user(auth.uid())
    $$;
    create function private.mousefy_account_limit(uuid,text) returns integer language sql as $$select 1$$;
    grant usage on schema public,auth,storage to authenticated,service_role;
  `);
  for (const file of [
    "20261013010000_postkit_instagram_foundation",
    "20261017010000_postkit_instagram_worker",
    "20261103010000_instagram_resumable_queue",
    "20261109170000_instagram_story_reminders",
    "20261109183000_instagram_story_composer",
    "20261110110000_instagram_reel_loops",
    "20261110120000_reel_batch_details",
    "20261110143000_reel_media_by_account",
    "20261113190000_instagram_reviewed_schedule",
    "20261121160000_instagram_drive_library",
    "20261202050000corrige_agenda_instagram",
    "20261204115518_programacao_stories",
    "20261205183653_drive_stories_separado",
    "20261208231306_editor_stories_drive",
    "20261208233340_stories_lote_90",
    "20261215150000manychat",
    "20261217185000manychat_scheduled",
    "20261217190000manychat_buttons",
    "20261217203000_manychat_reel_batch",
    "20261219101000_mcp_code_once",
    "20261221180000_instagram_trial_reels",
    "20261225150000_shared_direct",
    "20261225151000_reel_account_batches",
    "20261225173000_instagram_plan_queue_capacity",
    "20261228160000_mcp_write_scope",
    "20261228161000_mcp_operations",
  ]) {
    try {
      await migration(file);
    } catch (error) {
      throw new Error(`${file}: ${error.message}`);
    }
  }
  await db.exec(`
    insert into auth.users(id) values ('${actor}');
    insert into public.workspaces(id,name,owner_id,timezone) values
      ('${space}','A','${actor}','America/Sao_Paulo'),('${other}','B','${actor}','UTC');
    insert into public.instagram_accounts(id,workspace_id,instagram_user_id,username,connection_status)
      values ('${account}','${space}','101','fixture','connected');
    insert into public.media_assets(id,workspace_id,reel_account_id,original_filename,storage_path,mime_type,size_bytes,status) values
      ('${video}','${space}','${account}','a.mp4','drive/a','video/mp4',100,'ready'),
      ('${cover}','${space}',null,'cover.jpg','cover.jpg','image/jpeg',100,'uploaded'),
      ('${photo}','${space}','${account}','story.jpg','drive/story/photo','image/jpeg',100,'ready');
    insert into public.instagram_drive_sources(account_id,workspace_id,folder_id,folder_name,content_kind)
      values ('${account}','${space}','story-folder','Stories','story');
    insert into public.instagram_drive_files(media_asset_id,workspace_id,account_id,folder_id,file_id,revision,checksum,size_bytes,content_kind)
      values ('${photo}','${space}','${account}','story-folder','photo','1','abc',100,'story');
    insert into public.manychat_connections(workspace_id,account_id,ig_user_id,status,access_token_ciphertext,expires_at)
      values ('${space}','${account}','101','connected','fixture',now()+interval '1 day');
    insert into public.mcp_grants(id,user_id,workspace_id,client_id,redeemed_at,expires_at,scope)
      values ('${grant}','${actor}','${space}','fixture',now(),now()+interval '10 minutes','mousefy:read');
    set role authenticated;
  `);
  await assert.rejects(schedule(), /permission denied/);
  await db.exec("reset role; set role service_role");
  await assert.rejects(schedule(), /workspace_access/);
  await db.exec(
    "reset role; update public.mcp_grants set scope='mousefy:read mousefy:write'; set role service_role",
  );
  await assert.rejects(schedule(reel, other), /workspace_access/);
  await assert.rejects(
    schedule({
      ...reel,
      direct: { ...reel.direct, url: "https://example.com/pendente" },
    }),
    /invalid_direct_material/,
  );
  const saved = await schedule();
  assert.equal(saved.replayed, false);
  assert.ok(saved.postId && saved.ruleId);
  assert.deepEqual(await schedule(), { ...saved, replayed: true });
  await assert.rejects(schedule({ ...reel, caption: "Outra" }), /operation_conflict/);
  await assert.rejects(
    schedule({ ...reel, requestId: id(22), scheduledAt: newTime }),
    /media_already_scheduled/,
  );
  const { postId, ruleId } = saved;
  await assert.rejects(
    edit("mousefy_reschedule_post", {
      postId,
      expectedScheduledAt: storyTime,
      scheduledAt: newTime,
    }),
    /post_state_changed/,
  );
  const rescheduled = await edit("mousefy_reschedule_post", {
    postId,
    expectedScheduledAt: initialTime,
    scheduledAt: newTime,
  });
  assert.equal(new Date(rescheduled.scheduledAt).toISOString(), newTime);
  assert.deepEqual(await edit("mousefy_set_direct_rule_active", { ruleId, active: false }), {
    ruleId,
    active: false,
  });
  assert.deepEqual(await edit("mousefy_set_direct_rule_active", { ruleId, active: true }), {
    ruleId,
    active: true,
  });
  const cancel = () => edit("mousefy_cancel_post", { postId, expectedScheduledAt: newTime });
  assert.deepEqual(await cancel(), { postId, status: "cancelled" });
  assert.deepEqual(await cancel(), { postId, status: "cancelled" });
  await assert.rejects(
    edit("mousefy_set_direct_rule_active", { ruleId, active: true }),
    /post_state_changed/,
  );

  const story = {
    requestId: storyRequest,
    accountId: account,
    assetId: photo,
    scheduledAt: storyTime,
  };
  const storySaved = await operate("mousefy_schedule_story", story);
  assert.equal(storySaved.scheduleId, storyRequest);
  assert.deepEqual(await operate("mousefy_schedule_story", story), {
    ...storySaved,
    replayed: true,
  });
  await assert.rejects(
    operate("mousefy_schedule_story", {
      ...story,
      requestId: id(25),
      scheduledAt: future(35),
    }),
    /story_program_pending/,
  );

  await db.exec("reset role");
  assert.deepEqual(
    (
      await db.query(
        `
    select status, caption, cover_asset_id, reel_publish_mode, created_by,
      (select active from public.manychat_rules where id=$2) direct_active
    from public.posts where id=$1
  `,
        [postId, ruleId],
      )
    ).rows[0],
    {
      status: "cancelled",
      caption: reel.caption,
      cover_asset_id: cover,
      reel_publish_mode: "standard",
      created_by: actor,
      direct_active: false,
    },
  );
  await db.exec("update public.mcp_grants set revoked_at=now(); set role service_role");
  await assert.rejects(schedule(), /workspace_access/);
  console.log("MCP operations PostgreSQL checks passed");
} finally {
  await db.close();
}
