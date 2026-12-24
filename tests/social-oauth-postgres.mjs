import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import assert from "node:assert/strict";

const { PGlite } = createRequire(
  resolve(process.env.INTELLIGENCE_PG_TEST_DEPS || ".", "package.json"),
)("@electric-sql/pglite");
const db = new PGlite();
try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key, approved boolean);
    create table workspaces(id uuid primary key, owner_id uuid not null);
    create table workspace_members(workspace_id uuid, user_id uuid, role text);
    create function platform_approved_user(p_user uuid) returns boolean language sql
      as 'select approved from auth.users where id=p_user';
    grant usage on schema auth to service_role;
    grant select on auth.users, workspaces, workspace_members to service_role;
  `);
  await db.exec(
    await readFile("supabase/migrations/20261224193500_social_oauth_connections.sql", "utf8"),
  );
  const ids = (
    await db.query(
      "select gen_random_uuid() as workspace, gen_random_uuid() as other, gen_random_uuid() as owner, gen_random_uuid() as editor",
    )
  ).rows[0];
  await db.query("insert into auth.users values ($1,true),($2,true)", [ids.owner, ids.editor]);
  await db.query("insert into workspaces values ($1,$3),($2,$3)", [
    ids.workspace,
    ids.other,
    ids.owner,
  ]);
  await db.query("insert into workspace_members values ($1,$2,'editor')", [
    ids.workspace,
    ids.editor,
  ]);
  await db.exec("set role authenticated");
  await assert.rejects(db.query("select * from social_oauth_connections"), { code: "42501" });
  await assert.rejects(db.query("select * from social_oauth_states"), { code: "42501" });
  await db.exec("reset role; set role service_role");
  const save = async (workspace, user, provider = "youtube") =>
    (
      await db.query(
        `
      select save_social_oauth_connection($1,$2,$3,'remote-identity','Canal',null,
        'encrypted-access','encrypted-refresh',now()+interval '1 hour',null,array['scope']) as saved
    `,
        [workspace, user, provider],
      )
    ).rows[0].saved;
  assert.equal(await save(ids.workspace, ids.editor), true);
  const [account] = (await db.query("select id from social_oauth_connections")).rows;
  assert.equal(await save(ids.workspace, ids.editor), true);
  assert.deepEqual((await db.query("select id from social_oauth_connections")).rows, [account]);
  assert.equal(await save(ids.other, ids.editor), false);
  assert.equal(await save(ids.other, ids.owner), true);
  assert.equal(await save(ids.workspace, ids.editor, "tiktok"), true);
  await db.exec("reset role");
  await db.query("update auth.users set approved=false where id=$1", [ids.editor]);
  await db.exec("set role service_role");
  assert.equal(await save(ids.workspace, ids.editor), false);
  await db.query(
    "insert into social_oauth_states values (repeat('a',64),$1,$2,'youtube',now()+interval '10 minutes')",
    [ids.workspace, ids.owner],
  );
  const consume = (provider) =>
    db.query(
      `
    delete from social_oauth_states where state_hash=repeat('a',64) and provider=$1
    and expires_at>now() returning workspace_id,user_id
  `,
      [provider],
    );
  assert.equal((await consume("tiktok")).rows.length, 0);
  const results = await Promise.all([consume("youtube"), consume("youtube")]);
  assert.deepEqual(
    results.flatMap((entry) => entry.rows),
    [{ workspace_id: ids.workspace, user_id: ids.owner }],
  );
  console.log(
    "OK: service-only credentials, workspace separation, reconnect deduplication, revoked access and single-use state",
  );
} finally {
  await db.close();
}
