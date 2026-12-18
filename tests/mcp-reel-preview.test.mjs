import test from "node:test";
import assert from "node:assert/strict";
import { previewReel } from "../src/lib/mcp-reel-preview.server.ts";
const id = (n) => String(n).repeat(8) + "-0000-4000-8000-123456789abc";
const env = {
  SUPABASE_URL: "https://demo.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fixture",
};
const base =
  "https://example.org/api/mcp/reels/preview?workspaceId=" +
  id(1) +
  "&accountId=" +
  id(2) +
  "&assetId=" +
  id(3);
const auth = "Bearer fixture.user.jwt";
const request = (url = base, method = "GET") =>
  new Request(url, { method, headers: { Authorization: auth } });
function mock(opts = {}) {
  return async (input, init) => {
    const u = new URL(input),
      q = u.searchParams;
    assert.equal(init.method ?? "GET", "GET");
    assert.equal(new Headers(init.headers).get("authorization"), auth);
    assert.equal(init.redirect, "error");
    if (u.pathname === "/auth/v1/user")
      return Response.json({ id: id(9), role: opts.role ?? "authenticated" });
    if (u.pathname === "/rest/v1/rpc/platform_is_approved")
      return Response.json(opts.approved ?? true);
    if (u.pathname === "/rest/v1/rpc/has_workspace_role") {
      assert.equal(q.get("target_workspace"), id(1));
      assert.equal(q.get("allowed_roles"), "{owner,admin,editor}");
      return Response.json(opts.member ?? true);
    }
    assert.equal(q.get("workspace_id"), "eq." + id(1));
    if (u.pathname === "/rest/v1/instagram_accounts") {
      assert.equal(q.get("id"), "eq." + id(2));
      assert.equal(q.get("username"), "eq.guimr__");
      assert.equal(q.get("connection_status"), "eq.connected");
      return Response.json(opts.other ? [] : [{ id: id(2) }]);
    }
    assert.equal(u.pathname, "/rest/v1/media_assets");
    assert.equal(q.get("id"), "eq." + id(3));
    assert.equal(q.get("reel_account_id"), "eq." + id(2));
    assert.equal(q.get("archived_at"), "is.null");
    assert.deepEqual(q.getAll("storage_path"), ["like.drive/%", "not.like.drive/story/%"]);
    return Response.json([{ id: id(3), original_filename: opts.file ?? "Reel 2.mp4" }]);
  };
}
test("Prévia NUVEM só faz leituras e mantém o guia pendente", async () => {
  const response = await previewReel(request(), env, mock());
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /no-store/);
  const data = await response.json();
  assert.equal(data.canSchedule, false);
  assert.match(data.caption, /Kaggle/);
  assert.equal(data.rule.keyword, "NUVEM");
  assert.equal(data.rule.buttons.length, 3);
  assert.equal(data.rule.buttons[0].url, null);
  assert.equal(data.rule.verifyFollower, true);
  assert.deepEqual(
    data.followup.steps.map((s) => s.delayMinutes),
    [30, 120],
  );
  assert.match(data.followup.steps[1].button.url, /^https:\/\/chat\.whatsapp\.com\//);
  assert.equal(data.followup.mode, "proposal");
});
test("Bloqueia ausência de JWT, parâmetros extras, escrita e troca de escopo", async () => {
  for (const [req, code] of [
    [new Request(base), 401],
    [request(base + "&url=https://example.com"), 400],
    [request(base, "POST"), 405],
  ])
    assert.equal((await previewReel(req, env, mock())).status, code);
  for (const [opts, code] of [
    [{ role: "service_role" }, 401],
    [{ approved: false }, 403],
    [{ member: false }, 403],
    [{ other: true }, 404],
    [{ file: "Reel 1.mp4" }, 404],
    [{ file: "Reel 02.mp4" }, 200],
  ])
    assert.equal(
      (await previewReel(request(), env, mock(opts))).status,
      code,
      JSON.stringify(opts),
    );
});
