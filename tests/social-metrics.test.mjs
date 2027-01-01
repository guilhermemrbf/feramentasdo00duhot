import { test } from "node:test";
import assert from "node:assert/strict";
import { shortLink, shortsMetrics } from "../src/lib/shorts-metrics.server.ts";

test("Shorts isola canais, divide em 50, preserva zeros e estatísticas indisponíveis", async (t) => {
  const jobs = Array.from({ length: 51 }, (_, n) => ({
    state: "published",
    external_account: "ok",
    remote_id: String(n).padStart(11, "0"),
  }));
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    const ids = url.searchParams.get("id").split(",");
    calls.push(ids.length);
    return Response.json({
      items: ids.map((id) => ({ id, statistics: { viewCount: "0", likeCount: "9" } })),
    });
  });
  const result = await shortsMetrics(
    [
      ...jobs,
      jobs[0],
      { ...jobs[0], external_account: "off" },
      { ...jobs[0], state: "queued", remote_id: "abcde123456" },
    ],
    async (id) => {
      if (id === "off") throw Error("offline");
      return "test";
    },
  );
  assert.deepEqual(calls, [50, 1]);
  assert.equal(result.size, 51);
  assert.deepEqual(result.get("ok:00000000000"), { views: 0, likes: 9, comments: null });
  assert.equal(shortLink("../unsafe"), null);
  assert.equal(shortLink("abcde123456"), "https://www.youtube.com/shorts/abcde123456");
});
