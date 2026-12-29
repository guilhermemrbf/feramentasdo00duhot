import test from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { queryTools, runQuery } from "../src/lib/mcp-queries.server.ts";
const id = (n) => String(n).repeat(8) + "-1111-4111-8111-111111111111";
const wid = id(1),
  accountId = id(2),
  assetId = id(3),
  coverAssetId = id(4);
const draft = {
  accountId,
  assetId,
  coverAssetId,
  scheduledAt: "2099-12-01T13:00:00-03:00",
  caption: "Prévia",
  direct: {
    keyword: "NUVEM",
    openingMessage: "Quer receber?",
    deliveryText: "Pronto",
    buttons: [{ title: "Guia", url: "https://example.com/guia" }],
  },
};
function fixture(disconnected = false) {
  const seen = [];
  const db = createClient("https://example.invalid", "fake", {
    global: {
      fetch: async (url, init) => {
        const u = new URL(url),
          q = u.searchParams,
          t = u.pathname.split("/").at(-1);
        seen.push(t);
        assert.equal(init.method, "GET");
        assert.equal(q.get("workspace_id"), "eq." + wid);
        assert.doesNotMatch(q.get("select"), /\*|token|storage_path|raw_metrics|email|recipient/);
        let row = { id: id(5) };
        if (t === "instagram_accounts") {
          assert.equal(q.get("connection_status"), "eq.connected");
          if (q.has("id")) assert.equal(q.get("id"), "eq." + accountId);
          if (disconnected) return Response.json([]);
          row = { id: accountId, username: "exemplo" };
        }
        if (t === "media_assets") {
          assert.equal(q.get("archived_at"), "is.null");
          if (q.get("id") === "eq." + coverAssetId) assert.ok(q.get("or").includes(accountId));
          else assert.equal(q.get("reel_account_id"), "eq." + accountId);
          row = { original_filename: "teste" };
        }
        if (t === "manychat_connections") assert.equal(q.get("account_id"), "eq." + accountId);
        if (t.startsWith("manychat_") && t !== "manychat_connections")
          assert.equal(q.get("connection_id"), "eq." + id(5));
        if (["posts", "instagram_story_reminders", "publishing_schedules"].includes(t))
          assert.equal(q.get("instagram_account_id"), "eq." + accountId);
        return Response.json([row]);
      },
    },
  });
  return { db, seen };
}
test("prévia sem gravação, nove consultas com workspace e projeção limitada", async () => {
  const { db } = fixture();
  for (const { name } of queryTools) {
    const args =
      name === "mousefy_preview_reel"
        ? draft
        : name === "mousefy_accounts"
          ? {}
          : name === "mousefy_post_metrics"
            ? { accountId, postId: id(6) }
            : { accountId };
    const result = await runQuery(db, wid, name, args);
    assert.ok(result.ok, name);
    if (name === "mousefy_preview_reel") assert.equal(result.saved, false);
  }
});
test("sem acesso cruzado, limite excessivo, IDs arbitrários ou perfil desconectado", async () => {
  const { db, seen } = fixture(true);
  for (const args of [{ accountId, wid }, { accountId, limit: 26 }, { accountId: "admin" }])
    assert.equal((await runQuery(db, wid, "mousefy_posts", args)).ok, false);
  assert.equal(seen.length, 0);
  assert.equal((await runQuery(db, wid, "mousefy_preview_reel", draft)).ok, false);
  assert.deepEqual(seen, ["instagram_accounts"]);
});
