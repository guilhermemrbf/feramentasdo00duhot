import test from "node:test";
import assert from "node:assert/strict";
import { fitsSocialVideo, socialScheduleInput } from "../src/lib/social-queue.ts";
import { createDriveReader } from "../src/lib/instagram-drive.server.ts";

test("scheduling requires explicit approval, timezone, and destination-specific settings", () => {
  const id = "44444444-4444-4444-8444-444444444444";
  const input = {
    workspaceId: id,
    accountId: id,
    mediaAssetId: id,
    provider: "youtube",
    publishAt: "2026-12-25T09:00:00-03:00",
    approved: true,
    settings: { title: "Vídeo", selfDeclaredMadeForKids: false },
  };
  assert.equal(socialScheduleInput.safeParse(input).success, true);
  assert.equal(socialScheduleInput.safeParse({ ...input, approved: false }).success, false);
  assert.equal(socialScheduleInput.safeParse({ ...input, provider: "tiktok" }).success, false);
  assert.equal(
    socialScheduleInput.safeParse({
      ...input,
      publishAt: "2026-12-25T09:00:00",
    }).success,
    false,
  );
  const prefix = "data:image/jpeg;base64,";
  for (const [payload, valid] of [
    ["/9j/2Q==", false], // Truncated body.
    ["/9j/AAD/2Q==", true],
    ["/9j/AAD/2R==", false], // Noncanonical padding bits.
    ["/9j/AAAAAA==", false], // Missing JPEG end marker.
  ]) {
    assert.equal(socialScheduleInput.safeParse({
      ...input,
      settings: { ...input.settings, cover: prefix + payload },
    }).success, valid);
  }
  assert.equal(fitsSocialVideo("youtube", { duration: 180, width: 1080, height: 1080 }), true);
  assert.equal(fitsSocialVideo("youtube", { duration: 180.01, width: 1080, height: 1920 }), false);
  assert.equal(fitsSocialVideo("youtube", { duration: 42, width: 1920, height: 1080 }), false);
});

test("video metadata comes from the exact revision linked in the Drive library", async () => {
  const folder = "folder_id_100";
  const file = {
    file_id: "video_id_100",
    revision: "revision_1",
    checksum: "f".repeat(32),
    size_bytes: 50,
  };
  let requests = 0;
  const drive = createDriveReader(
    async () => "mock",
    async (url) => {
      requests++;
      assert.ok(!url.searchParams.has("alt"));
      return Response.json({
        id: file.file_id,
        name: "sample.mp4",
        mimeType: "video/mp4",
        size: "50",
        parents: [folder],
        md5Checksum: file.checksum,
        headRevisionId: file.revision,
        capabilities: { canDownload: true },
        videoMediaMetadata: { durationMillis: "1450", width: 1080, height: 1920 },
      });
    },
  );
  assert.deepEqual(await drive.inspectVideo(folder, file, "video/mp4"), {
    duration: 1.45,
    width: 1080,
    height: 1920,
  });
  await assert.rejects(
    drive.inspectVideo(folder, { ...file, revision: "revision_2" }, "video/mp4"),
  );
  assert.equal(requests, 2);
});
