import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const { PGlite } = createRequire(
  resolve(process.env.INTELLIGENCE_PG_TEST_DEPS || ".", "package.json"),
)("@electric-sql/pglite");
const db = new PGlite();
const owner = "11111111-1111-4111-8111-111111111111";
const outsider = "22222222-2222-4222-8222-222222222222";
const workspace = "33333333-3333-4333-8333-333333333333";
const otherWorkspace = "44444444-4444-4444-8444-444444444444";
const legacyId = "55555555-5555-4555-8555-555555555555";
const folderId = "TestDriveFolder";
const file = {
  file_id: "DriveVideoId",
  revision: "r1",
  checksum: "a".repeat(32),
  size_bytes: 1,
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
    create table public.media_assets (
      id uuid, workspace_id uuid, uploaded_by uuid, original_filename text,
      storage_path text, mime_type text, size_bytes bigint, status text,
      duration_seconds numeric, width integer, height integer,
      created_at timestamptz default now(), archived_at timestamptz,
      primary key(id), unique(id, workspace_id)
    );
    create function public.automatic_destination_actor_allowed(uuid,uuid) returns boolean
    language sql as 'select exists(select 1 from public.workspaces where id=$1 and owner_id=$2)';
    create view public.automatic_post_drive_media as
      select id as media_asset_id, workspace_id, uploaded_by as account_id,
        'TestDriveFolder'::text as folder_id, 'DriveVideoId'::text as file_id,
        'r1'::text as revision, repeat('a',32) as checksum, size_bytes, 'reel'::text as content_kind,
        original_filename,mime_type,duration_seconds,width,height
      from public.media_assets where storage_path like 'drive/%' and archived_at is null;
    alter table public.media_assets enable row level security;
    create policy broad_media_access on public.media_assets to authenticated using (true);
    grant select on public.workspaces,public.media_assets,public.automatic_post_drive_media to service_role;
    grant select, insert, update, delete on public.media_assets to authenticated;
    insert into auth.users values ('${owner}'), ('${outsider}');
    insert into workspaces values ('${workspace}','${owner}'), ('${otherWorkspace}','${outsider}');
    insert into media_assets (id,workspace_id,uploaded_by,original_filename,storage_path,mime_type,size_bytes,status)
      values ('${legacyId}','${workspace}','${owner}','instagram.mp4','drive/instagram','video/mp4',1,'ready');
  `);
  const migrate = async (name) => db.exec(await readFile("supabase/migrations/" + name, "utf8"));
  await migrate("20261230052000_youtube_drive_import.sql");

  const sync = async (ws, actor, files) =>
    (
      await db.query("select sync_youtube_drive_library($1,$2,$3,$4::jsonb) as total", [
        ws,
        actor,
        folderId,
        JSON.stringify(files),
      ])
    ).rows[0].total;
  const list = async (view) =>
    (
      await db.query(
        `select media_asset_id, revision from public.${view} order by revision, media_asset_id`,
      )
    ).rows;

  await db.exec("set role authenticated");
  await assert.rejects(sync(workspace, owner, [file]), { code: "42501" });
  await assert.rejects(list("youtube_library"), { code: "42501" });
  await db.exec("reset role; set role service_role");
  await assert.rejects(sync(workspace, outsider, [file]), { code: "42501" });
  await assert.rejects(sync(otherWorkspace, owner, [file]), { code: "42501" });
  assert.equal(await sync(workspace, owner, [file]), 1);
  const [first] = await list("youtube_drive_media");
  assert.notEqual(first.media_asset_id, legacyId);
  assert.equal((await list("youtube_library")).length, 2);
  const otherImport = await sync(otherWorkspace, outsider, [file]);
  assert.equal(otherImport, 1);
  const visible = await db.query(
    "select media_asset_id from youtube_library where workspace_id=$1 order by media_asset_id",
    [workspace],
  );
  assert.deepEqual(
    new Set(visible.rows.map(({ media_asset_id }) => media_asset_id)),
    new Set([first.media_asset_id, legacyId]),
  );
  await sync(otherWorkspace, outsider, []);
  assert.equal(await sync(workspace, owner, [file]), 1);
  assert.deepEqual(await list("youtube_drive_media"), [first]);
  await assert.rejects(
    sync(workspace, owner, [
      { ...file, revision: "r2" },
      { ...file, file_id: "BadFileChecksum", checksum: "bad" },
    ]),
    { code: "23514" },
  );
  assert.deepEqual(await list("youtube_drive_media"), [first]);
  assert.equal(await sync(workspace, owner, [{ ...file, revision: "r2" }]), 1);
  assert.deepEqual(
    (await list("youtube_drive_media")).map((asset) => asset.revision),
    ["r2"],
  );
  assert.deepEqual(await list("automatic_post_drive_media"), [
    { media_asset_id: legacyId, revision: "r1" },
  ]);

  await db.exec("reset role; set role authenticated");
  assert.deepEqual((await db.query("select id from media_assets")).rows, [{ id: legacyId }]);
  await db.exec(
    `reset role; update workspaces set owner_id='${outsider}' where id='${workspace}'; set role service_role`,
  );
  await assert.rejects(sync(workspace, owner, [file]), { code: "42501" });
  console.log(
    "YouTube Drive SQL: owner scope, client isolation, rollback, revision, legacy library",
  );
} finally {
  await db.close();
}
