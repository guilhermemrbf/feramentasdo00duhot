import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const { PGlite } = createRequire(
  resolve(process.env.INTELLIGENCE_PG_TEST_DEPS || ".", "package.json"),
)("@electric-sql/pglite");
const db = new PGlite();
const uuid = (n) => n.toString().padStart(8, "0") + "-0000-4000-8000-000000000000";
const [owner, outsider, workspace, otherWorkspace, youtubeA, youtubeB, tiktok, youtubeOther] =
  Array.from({ length: 8 }, (_, index) => uuid(index + 1));
const folderId = "TestDriveFolder";
const file = {
  file_id: "DriveVideoId",
  revision: "r1",
  checksum: "a".repeat(32),
  size_bytes: 100,
  filename: "example.mp4",
  mime: "video/mp4",
};

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key);
    create table public.workspaces(id uuid primary key, owner_id uuid);
    create table public.workspace_members(workspace_id uuid, user_id uuid, role text);
    create table public.media_assets (
      id uuid primary key, workspace_id uuid, uploaded_by uuid, original_filename text,
      storage_path text, mime_type text, size_bytes bigint, status text,
      duration_seconds numeric, width integer, height integer,
      created_at timestamptz default now(), archived_at timestamptz,
      unique(id, workspace_id)
    );
    create function public.platform_approved_user(uuid) returns boolean
      language sql as 'select true';
    create function public.automatic_destination_actor_allowed(uuid,uuid) returns boolean
      language sql as 'select exists(select 1 from public.workspaces where id=$1 and owner_id=$2)';
    create view public.automatic_post_drive_media as
      select id as media_asset_id, workspace_id, uploaded_by as account_id,
        'TestDriveFolder'::text as folder_id, 'DriveVideoId'::text as file_id,
        'r1'::text as revision, repeat('a',32) as checksum, size_bytes,
        'reel'::text as content_kind, original_filename,mime_type,duration_seconds,width,height
      from public.media_assets where storage_path like 'drive/%' and archived_at is null;
    create view public.tiktok_pilot_library with (security_invoker=true) as
      select * from public.automatic_post_drive_media;
    create table public.automatic_post_destinations (
      workspace_id uuid, provider text, external_account text,
      media_asset_id uuid, revision text, state text default 'queued'
    );
    grant select, insert, update on public.automatic_post_destinations to service_role;
    insert into public.automatic_post_destinations (workspace_id,provider,external_account,media_asset_id,revision)
      values ('${workspace}','youtube','${youtubeA}','${uuid(9)}','r1');
    alter table public.media_assets enable row level security;
    grant select on public.workspaces, public.media_assets, public.automatic_post_drive_media to service_role;
    insert into auth.users values ('${owner}'), ('${outsider}');
    insert into workspaces values ('${workspace}','${owner}'), ('${otherWorkspace}','${outsider}');
    insert into media_assets (id,workspace_id,uploaded_by,original_filename,storage_path,mime_type,size_bytes,status)
      values ('${uuid(9)}','${workspace}','${owner}','instagram.mp4','drive/instagram','video/mp4',1,'ready');
  `);
  const migrate = async (name) => db.exec(await readFile("supabase/migrations/" + name, "utf8"));
  await migrate("20261224193500_social_oauth_connections.sql");
  await migrate("20261230040000_tiktok_pilot_access.sql");
  await db.query("insert into tiktok_pilot_access(workspace_id,user_id) values ($1,$2)", [workspace, owner]);
  await migrate("20261230051000_tiktok_drive_import.sql");
  await migrate("20261230052000_youtube_drive_import.sql");
  for (const [account, ws, provider] of [
    [youtubeA, workspace, "youtube"], [youtubeB, workspace, "youtube"],
    [tiktok, workspace, "tiktok"], [youtubeOther, otherWorkspace, "youtube"],
  ]) {
    await db.query(`insert into social_oauth_connections
      (id,workspace_id,provider,provider_account_id,display_name,access_ciphertext,expires_at,scopes)
      values ($1,$2,$3,($1::uuid)::text,'Canal','test',now()+interval '1 day',array['video.publish'])`,
      [account, ws, provider]);
  }
  await db.query("select sync_tiktok_drive_library($1,$2,$3,$4::jsonb)", [
    workspace, owner, folderId, JSON.stringify([file]),
  ]);
  await db.query("select sync_youtube_drive_library($1,$2,$3,$4::jsonb)", [
    workspace, owner, folderId, JSON.stringify([file]),
  ]);
  await migrate("20261231151000_social_account_drive_library.sql");

  const sync = async (provider, account, files, ws = workspace, actor = owner) => (
    await db.query("select sync_social_account_drive_library($1,$2,$3,$4,$5,$6::jsonb) as total", [
      ws, actor, provider, account, folderId, JSON.stringify(files),
    ])
  ).rows[0].total;
  const list = async (account) => (
    await db.query("select media_asset_id,revision from social_account_library where account_id=$1 order by revision", [account])
  ).rows;

  await db.exec("set role authenticated");
  await assert.rejects(list(tiktok), { code: "42501" });
  await assert.rejects(sync("youtube", youtubeA, [file]), { code: "42501" });
  await db.exec("reset role; set role service_role");

  const [originalTikTok] = await list(tiktok);
  assert.equal(originalTikTok.revision, "r1");
  assert.deepEqual(await list(youtubeA), []);
  assert.deepEqual(await list(youtubeB), []);
  await assert.rejects(sync("youtube", tiktok, [file]), { code: "42501" });
  await assert.rejects(sync("youtube", youtubeOther, [file]), { code: "42501" });
  await assert.rejects(sync("youtube", youtubeA, [file], workspace, outsider), { code: "42501" });

  await sync("youtube", youtubeA, [file]);
  const [originalYouTube] = await list(youtubeA);
  assert.notEqual(originalTikTok.media_asset_id, originalYouTube.media_asset_id);
  assert.notEqual(originalYouTube.media_asset_id, uuid(9));
  const schedule = (provider, account, media, revision = media.revision) => db.query(
    "insert into automatic_post_destinations (workspace_id,provider,external_account,media_asset_id,revision) values ($1,$2,$3,$4,$5)",
    [workspace, provider, account, media.media_asset_id, revision],
  );
  await assert.rejects(schedule("youtube", youtubeB, originalYouTube), { code: "42501" });
  await assert.rejects(schedule("tiktok", tiktok, originalYouTube), { code: "42501" });
  await assert.rejects(schedule("youtube", youtubeA, originalYouTube, "wrong"), { code: "42501" });
  await schedule("youtube", youtubeA, originalYouTube);
  await db.query("update automatic_post_destinations set state='published' where media_asset_id=$1", [uuid(9)]);
  await sync("youtube", youtubeB, [file]);
  assert.deepEqual(await list(youtubeB), [originalYouTube]);
  await sync("youtube", youtubeA, [{ ...file, revision: "r2" }]);
  assert.deepEqual((await list(youtubeA)).map(({ revision }) => revision), ["r2"]);
  assert.deepEqual(await list(youtubeB), [originalYouTube]);
  await sync("youtube", youtubeA, []);
  assert.deepEqual(await list(youtubeA), []);
  assert.deepEqual(await list(youtubeB), [originalYouTube]);
  assert.deepEqual(await list(tiktok), [originalTikTok]);
  await assert.rejects(sync("youtube", youtubeB, [{ ...file, revision: "r3", checksum: "invalid" }]), { code: "23514" });
  assert.deepEqual(await list(youtubeB), [originalYouTube]);
  await sync("youtube", youtubeB, []);
  assert.deepEqual(await list(youtubeB), []);
  assert.equal((await db.query("select revision from social_drive_media_source where media_asset_id=$1", [
    originalYouTube.media_asset_id,
  ])).rows[0].revision, "r1");
  assert.equal((await db.query("select count(*)::int as total from automatic_post_drive_media")).rows[0].total, 1);
  console.log("Isolamento de bibliotecas sociais e preservação das revisões verificadas.");
} finally {
  await db.close();
}
