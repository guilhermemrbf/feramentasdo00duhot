import { publicationVerdict } from "../src/lib/social-receipts.server.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
test("YouTube exige confirmação pública do mesmo vídeo processado", async () => {
  for (const [id, privacyStatus, uploadStatus, result] of [
    ["x", "private", "processed", "pending"],
    ["x", "public", "processed", "published"],
    ["x", "public", "rejected", "blocked"],
    ["other", "public", "processed", "review"],
  ]) {
    assert.equal(
      await publicationVerdict("youtube", "fake", "x", async () =>
        Response.json({ items: [{ id, status: { privacyStatus, uploadStatus } }] }),
      ),
      result,
    );
  }
});
test("TikTok exige confirmação do processamento", async () => {
  for (const [status, result] of [
    ["PROCESSING_UPLOAD", "pending"],
    ["PUBLISH_COMPLETE", "published"],
    ["FAILED", "blocked"],
  ]) {
    assert.equal(
      await publicationVerdict("tiktok", "fake", "x", async () =>
        Response.json({ data: { status }, error: { code: "ok" } }),
      ),
      result,
    );
  }
});
