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
  await db.exec(
    await readFile("supabase/migrations/20261229020000_scope_automatic_tiktok_worker.sql", "utf8"),
  );
  const pilotActor = "11111111-1111-4111-8111-111111111111";
  const outsider = "22222222-2222-4222-8222-222222222222";
  const enqueue = (network, time, ws = "workspace_id", actor = pilotActor, privacy = "SELF_ONLY") =>
    db.exec(`insert into automatic_post_destinations(workspace_id,media_asset_id,revision,provider,external_account,publish_at,approved_at,approved_by,settings)
select ${ws},id,'r1','${network}','account',now()+interval '${time}',now()-interval '1 hour','${actor}','{"privacyLevel":"${privacy}"}' from media_assets`);
  await db.exec("begin");
  await enqueue("youtube", "20 minutes");
  await enqueue("tiktok", "20 minutes");
  await enqueue("tiktok", "-1 second");
  await enqueue("tiktok", "-2 seconds", "workspace_id", outsider);
  await enqueue("tiktok", "-3 seconds", "workspace_id", pilotActor, "PUBLIC_TO_EVERYONE");
  await db.exec("savepoint test");
  await assert.rejects(enqueue("youtube", "20 minutes"), { code: "23505" });
  await db.exec("rollback to test");
  await assert.rejects(enqueue("tiktok", "2 minutes", "gen_random_uuid()"), { code: "23503" });
  await db.exec("rollback to test; commit");
  const claim = async (provider, scope = []) => {
    const args = [provider, ...scope];
    const placeholders = args.map((_, index) => "$" + (index + 1)).join(",");
    return (await db.query("select * from claim_automatic_destination(" + placeholders + ")", args))
      .rows;
  };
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
  assert.equal(await actorAllowed(pilotActor), true);
  assert.equal(await actorAllowed(outsider), false);
  assert.deepEqual(await claim("tiktok"), []);
  assert.deepEqual(await claim("tiktok", [outsider, pilotActor]), []);
  const pilotScope = [media.workspace_id, pilotActor];
  for (const provider of ["youtube", "tiktok"]) {
    const scope = provider === "tiktok" ? pilotScope : [];
    const results = (await Promise.all([claim(provider, scope), claim(provider, scope)])).flat();
    assert.equal(results.length, 1);
    assert.ok(results[0].lease);
    assert.equal(results[0].state, "sending");
    assert.equal(results[0].provider, provider);
    if (provider === "tiktok") {
      assert.equal(results[0].approved_by, pilotActor);
      assert.equal(results[0].settings.privacyLevel, "SELF_ONLY");
    }
  }
  assert.equal(
    (await db.query("select * from automatic_post_destinations where state='queued'")).rows.length,
    3,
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
  await db.exec(`
    update automatic_post_destinations set state='sending', claimed_at=now()-interval '16 minutes'
    where provider='tiktok' and publish_at < now();
  `);
  await db.query("select expire_automatic_destination_leases('tiktok')");
  assert.equal(
    (
      await db.query(
        "select * from automatic_post_destinations where provider='tiktok' and state='sending'",
      )
    ).rows.length,
    3,
  );
  await db.query("select expire_automatic_destination_leases('tiktok',$1,$2)", pilotScope);
  const tiktokReview = (
    await db.query(
      "select approved_by, settings from automatic_post_destinations where provider='tiktok' and state='review'",
    )
  ).rows;
  assert.deepEqual(tiktokReview, [
    { approved_by: pilotActor, settings: { privacyLevel: "SELF_ONLY" } },
  ]);
  const cancelled = await db.query(
    "update automatic_post_destinations set state='cancelled' where provider='tiktok' and workspace_id=$1 and state='queued' returning id",
    [media.workspace_id],
  );
  assert.equal(cancelled.rows.length, 1);
  assert.deepEqual(await claim("tiktok", pilotScope), []);
  await db.exec("reset role; delete from instagram_drive_sources; set role service_role");
  assert.deepEqual((await db.query("select * from automatic_post_drive_media")).rows, []);
  await db.exec(`reset role;
    create schema cron;
    create schema private;
    create schema vault;
    create table cron.job (jobid bigint generated always as identity, jobname text unique, command text, active boolean);
    create function cron.schedule(job_name text, schedule text, command text)
      returns bigint language sql as $$
      insert into cron.job(jobname, command, active) values(job_name, command, true) returning jobid;
    $$;
    create function cron.alter_job(target_job bigint, command text default null, active boolean default null)
      returns void language sql as $$
      update cron.job set command=coalesce($2, cron.job.command), active=coalesce($3, cron.job.active)
      where jobid=target_job;
    $$;
    create table vault.decrypted_secrets (id uuid, decrypted_secret text);
    create table private.instagram_worker_auth (singleton boolean, vault_secret_id uuid);
    create table private.instagram_worker_destination (singleton boolean, origin text, enabled boolean);
  `);
  await db.exec(
    await readFile("supabase/migrations/20261229021000_configure_tiktok_pilot_worker.sql", "utf8"),
  );
  const changeScheduler = async (active) =>
    (await db.query("select set_tiktok_pilot_worker_active($1) as result", [active])).rows[0]
      .result;
  assert.deepEqual((await db.query("select * from cron.job")).rows, []);
  await db.exec("set role authenticated");
  await assert.rejects(changeScheduler(true), { code: "42501" });
  await db.exec("set role service_role");
  assert.equal(await changeScheduler(true), false);
  await db.exec(`reset role;
    insert into vault.decrypted_secrets values (gen_random_uuid(), 'synthetic-vault-secret');
    insert into private.instagram_worker_auth select true, id from vault.decrypted_secrets;
    insert into private.instagram_worker_destination values (true, 'https://different.example', true);
    set role service_role;
  `);
  assert.equal(await changeScheduler(true), false);
  await db.exec(`reset role;
    update private.instagram_worker_destination set origin='https://mousefy.online';
    set role service_role;
  `);
  assert.equal(await changeScheduler(true), true);
  assert.equal(await changeScheduler(true), true);
  await db.exec("reset role");
  const jobs = (await db.query("select * from cron.job")).rows;
  assert.equal(jobs.length, 1);
  assert.ok(jobs[0].active);
  assert.ok(jobs[0].command.includes("https://mousefy.online/api/instagram/worker?job=tiktok"));
  assert.ok(!jobs[0].command.includes("synthetic-vault-secret"));
  await db.exec("update private.instagram_worker_destination set origin='https://mausehot.vercel.app'");
  assert.equal(await changeScheduler(true), true);
  assert.match((await db.query("select command from cron.job")).rows[0].command, /mausehot[.]vercel[.]app/);
  assert.equal(await changeScheduler(false), true);
  assert.equal((await db.query("select active from cron.job")).rows[0].active, false);
  await db.exec(
    await readFile("supabase/migrations/20261230053000_configure_youtube_worker.sql", "utf8"),
  );
  const changeYouTubeScheduler = async (active) =>
    (await db.query("select set_youtube_worker_active($1) as result", [active])).rows[0].result;
  assert.equal((await db.query("select count(*)::int from cron.job")).rows[0].count, 1);
  await db.exec("set role authenticated");
  await assert.rejects(changeYouTubeScheduler(true), { code: "42501" });
  await db.exec("set role service_role");
  assert.equal(await changeYouTubeScheduler(true), true);
  assert.equal(await changeYouTubeScheduler(true), true);
  await db.exec("reset role");
  await db.exec(await readFile("supabase/migrations/20261231150000_youtube_private_timing.sql", "utf8"));
  await enqueue("youtube", "10 minutes");
  await db.exec(`update automatic_post_destinations set settings='{"privacyStatus":"private"}'
    where provider='youtube' and state='queued'`);
  assert.deepEqual(await claim("youtube"), []);
  await enqueue("youtube", "12 minutes");
  assert.equal((await claim("youtube")).length, 1);
  await db.exec("update automatic_post_destinations set publish_at=now() where provider='youtube' and state='queued'");
  assert.equal((await claim("youtube"))[0].settings.privacyStatus, "private");
  const youtubeJobs = (await db.query("select * from cron.job order by jobname")).rows;
  assert.equal(youtubeJobs.length, 2);
  assert.equal(youtubeJobs[0].active, false);
  assert.equal(youtubeJobs[1].active, true);
  assert.match(youtubeJobs[1].command, /privacyStatus/);
  assert.match(youtubeJobs[1].command, /job=youtube/);
  assert.match(youtubeJobs[1].command, /provider='youtube'/);
  assert.doesNotMatch(youtubeJobs[1].command, /tiktok|synthetic-vault-secret/);
  assert.equal(await changeYouTubeScheduler(false), true);
  assert.equal(
    (await db.query("select active from cron.job where jobname='mousefy-youtube-worker'")).rows[0]
      .active,
    false,
  );
  console.log(
    "OK: scoped claims, due times, no double claims, workspace FK, permissions, and isolated opt-in schedulers",
  );
} finally {
  await db.close();
}
