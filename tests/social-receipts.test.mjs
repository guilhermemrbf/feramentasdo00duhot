import {
  publicationVerdict,
  reconcilePublicationReceipt,
} from "../src/lib/social-receipts.server.ts";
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

test("recibos inconclusivos vão para revisão após 24 horas", async () => {
  const publishAt = "2026-12-27T12:00:00Z";
  const deadline = Date.parse("2026-12-28T12:00:00Z");
  const checks = [
    async () => "pending",
    async () => undefined,
    async () => {
      throw new Error("status request failed");
    },
  ];
  for (const check of checks) {
    assert.equal(await reconcilePublicationReceipt(publishAt, check, deadline - 1), undefined);
    assert.equal(await reconcilePublicationReceipt(publishAt, check, deadline), "review");
  }
});

test("uma resposta definitiva do provedor prevalece sobre o prazo", async () => {
  const publishAt = "2026-12-27T12:00:00Z";
  const now = Date.parse("2026-12-29T12:00:00Z");
  for (const verdict of ["published", "blocked", "review"]) {
    assert.equal(await reconcilePublicationReceipt(publishAt, async () => verdict, now), verdict);
  }
});

test("confirma um teste privado quando processado e sinaliza uma publicação inesperada", async () => {
  for (const [status, expected] of [
    [{ privacyStatus: "private", uploadStatus: "uploaded" }, "pending"],
    [{ privacyStatus: "private", uploadStatus: "processed" }, "published"],
    [{ privacyStatus: "public", uploadStatus: "processed" }, "review"],
    [{ privacyStatus: "private", uploadStatus: "processed", publishAt: "2027-02-01T12:00:00Z" }, "review"],
  ]) {
    const request = async () => Response.json({ items: [{ id: "test", status }] });
    assert.equal(await publicationVerdict("youtube", "fake", "test", request, "private"), expected);
  }
});

test("Short publica a capa JPEG apenas depois do processamento e no mesmo ID", async () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xd9]);
  const cover = "data:image/jpeg;base64," + jpeg.toString("base64");
  for (const [processingStatus, thumbnailStatus, expected] of [
    ["processing", 200, "pending"],
    ["succeeded", 200, "published"],
    ["succeeded", 429, "pending"],
    ["succeeded", 403, "cover_review"],
  ]) {
    let calls = 0;
    const request = async (url, options) => {
      assert.equal(options.headers.Authorization, "Bearer fake");
      assert.equal(options.redirect, "error");
      if (++calls === 1) {
        assert.equal(url.searchParams.get("part"), "status,processingDetails");
        return Response.json({ items: [{
          id: "test",
          status: { privacyStatus: "private", uploadStatus: "processed" },
          processingDetails: { processingStatus },
        }] });
      }
      assert.equal(url.origin, "https://youtube.googleapis.com");
      assert.equal(url.pathname, "/upload/youtube/v3/thumbnails/set");
      assert.equal(url.searchParams.get("videoId"), "test");
      assert.equal(options.method, "POST");
      assert.equal(options.headers["Content-Type"], "image/jpeg");
      assert.deepEqual(Buffer.from(await options.body.arrayBuffer()), jpeg);
      return new Response(null, { status: thumbnailStatus });
    };
    assert.equal(await publicationVerdict("youtube", "fake", "test", request, "private", cover), expected);
    assert.equal(calls, processingStatus === "succeeded" ? 2 : 1);
  }
});
