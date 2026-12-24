import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const { PGlite } = createRequire(
  resolve(process.env.INTELLIGENCE_PG_TEST_DEPS || ".", "package.json"),
)("@electric-sql/pglite");
const db = new PGlite();
try {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
create table media_assets(
  id uuid, workspace_id uuid, original_filename text default 'video.mp4',
  mime_type text default 'video/mp4', status text default 'ready', archived_at timestamptz,
  duration_seconds numeric, width int, height int, unique(id,workspace_id)
);
create table instagram_drive_files(media_asset_id uuid, workspace_id uuid, account_id uuid, folder_id text, content_kind text);
create table instagram_drive_sources(workspace_id uuid, account_id uuid, folder_id text, content_kind text);
create table workspaces(id uuid, owner_id uuid);
create table workspace_members(workspace_id uuid, user_id uuid, role text);
create function platform_approved_user(p_user uuid) returns boolean language sql as
  $$ select p_user <> '00000000-0000-0000-0000-000000000000'::uuid $$;
grant select on workspaces,workspace_members,media_assets,instagram_drive_files,instagram_drive_sources to service_role;
insert into media_assets(id,workspace_id) values(gen_random_uuid(),gen_random_uuid());
insert into instagram_drive_files select id,workspace_id,gen_random_uuid(),'folder','reel' from media_assets;
insert into instagram_drive_sources select workspace_id,account_id,folder_id,content_kind from instagram_drive_files;
insert into workspaces select workspace_id,'11111111-1111-4111-8111-111111111111'::uuid from media_assets;
insert into workspace_members select id,'22222222-2222-4222-8222-222222222222'::uuid,'viewer' from workspaces;`);
  await db.exec(
    await readFile("supabase/migrations/20261224194000_automatic_post_destinations.sql", "utf8"),
  );
  const enqueue = (network, time, ws = "workspace_id") =>
    db.exec(`insert into automatic_post_destinations(workspace_id,media_asset_id,revision,provider,external_account,publish_at,approved_at,approved_by,settings)
select ${ws},id,'r1','${network}','account',now()+interval '${time}',now()-interval '1 hour',gen_random_uuid(),'{}' from media_assets`);
  await db.exec("begin");
  await enqueue("youtube", "20 minutes");
  await enqueue("tiktok", "20 minutes");
  await enqueue("tiktok", "-1 second");
  await db.exec("savepoint test");
  await assert.rejects(enqueue("youtube", "20 minutes"), { code: "23505" });
  await db.exec("rollback to test");
  await assert.rejects(enqueue("tiktok", "2 minutes", "gen_random_uuid()"), { code: "23503" });
  await db.exec("rollback to test; commit");
  const claim = async (n) =>
    (await db.query("select * from claim_automatic_destination($1)", [n])).rows;
  await db.exec("set role authenticated");
  await assert.rejects(claim("youtube"), { code: "42501" });
  await assert.rejects(db.query("select * from automatic_post_drive_media"), { code: "42501" });
  await db.exec("reset role;set role service_role");
  const [media] = (await db.query("select * from automatic_post_drive_media")).rows;
  assert.equal(media.original_filename, "video.mp4");
  const actorAllowed = async (actor) =>
    (
      await db.query("select automatic_destination_actor_allowed($1,$2) as allowed", [
        media.workspace_id,
        actor,
      ])
    ).rows[0].allowed;
  assert.equal(await actorAllowed("11111111-1111-4111-8111-111111111111"), true);
  assert.equal(await actorAllowed("22222222-2222-4222-8222-222222222222"), false);
  for (const provider of ["youtube", "tiktok"]) {
    const results = (await Promise.all([claim(provider), claim(provider)])).flat();
    assert.equal(results.length, 1);
    assert.ok(results[0].lease);
    assert.equal(results[0].state, "sending");
    assert.equal(results[0].provider, provider);
  }
  assert.equal(
    (await db.query("select * from automatic_post_destinations where state='queued'")).rows.length,
    1,
  );
  await db.exec(
    "reset role; update automatic_post_destinations set claimed_at=now()-interval '16 minutes' where provider='youtube'; set role service_role",
  );
  await db.query("select expire_automatic_destination_leases('youtube')");
  assert.equal(
    (await db.query("select state from automatic_post_destinations where provider='youtube'"))
      .rows[0].state,
    "review",
  );
  assert.deepEqual(await claim("youtube"), []);
  const cancelled = await db.query(
    "update automatic_post_destinations set state='cancelled' where provider='tiktok' and workspace_id=$1 and state='queued' returning id",
    [media.workspace_id],
  );
  assert.equal(cancelled.rows.length, 1);
  assert.deepEqual(await claim("tiktok"), []);
  await db.exec("reset role; delete from instagram_drive_sources; set role service_role");
  assert.deepEqual((await db.query("select * from automatic_post_drive_media")).rows, []);
  console.log(
    "OK: distinct networks, due times, no double claims, workspace FK, permissions, duplicate prevention",
  );
} finally {
  await db.close();
}
