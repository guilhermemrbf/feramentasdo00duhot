import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fetchTikTokPublishStatus,
  publishTikTokVideo,
  queryTikTokCreatorInfo,
} from "../src/lib/automatic-post-tiktok.server.ts";

const creator = {
  creator_username: "creator-test",
  creator_nickname: "Creator Test",
  creator_avatar_url: "https://example.test/avatar",
  privacy_level_options: ["SELF_ONLY"],
  comment_disabled: false,
  duet_disabled: true,
  stitch_disabled: true,
  max_video_post_duration_sec: 60,
};
const input = {
  accessToken: "mock-token",
  media: { bytes: new ArrayBuffer(3), mimeType: "video/mp4", durationSeconds: 20 },
  consent: {
    creatorUsername: "creator-test",
    privacyLevel: "SELF_ONLY",
    title: "Legenda teste",
    allowComments: true,
    allowDuet: false,
    allowStitch: false,
    brandOrganic: false,
    brandedContent: false,
    isAigc: false,
    acceptedMusicUsage: true,
  },
};
const publishId = "v_pub_file~v2.123";
const uploadUrl = "https://open-upload.tiktokapis.com/video/?upload_id=123&upload_token=token";

const ok = (data) => Response.json({ data, error: { code: "ok" } });

test("creator info returns available settings without adding a default privacy choice", async () => {
  const result = await queryTikTokCreatorInfo(input, async (url, request) => {
    assert.equal(url, "https://open.tiktokapis.com/v2/post/publish/creator_info/query/");
    assert.equal(request.headers.Authorization, "Bearer mock-token");
    assert.deepEqual(JSON.parse(request.body), {});
    return ok(creator);
  });
  assert.deepEqual(result.privacyLevels, ["SELF_ONLY"]);
  assert.equal(result.creatorUsername, "creator-test");
  assert.equal(result.duetDisabled, true);
});

test("Direct Post rechecks creator info and uploads a single binary chunk without the OAuth token", async () => {
  let calls = 0;
  const result = await publishTikTokVideo(input, async (url, request) => {
    calls += 1;
    if (calls === 1) {
      assert.match(url, /\/creator_info\/query\/$/);
      return ok(creator);
    }
    if (calls === 2) {
      assert.equal(url, "https://open.tiktokapis.com/v2/post/publish/video/init/");
      assert.equal(request.method, "POST");
      assert.deepEqual(JSON.parse(request.body), {
        post_info: {
          title: "Legenda teste",
          privacy_level: "SELF_ONLY",
          disable_comment: false,
          disable_duet: true,
          disable_stitch: true,
          brand_organic_toggle: false,
          brand_content_toggle: false,
          is_aigc: false,
        },
        source_info: { source: "FILE_UPLOAD", video_size: 3, chunk_size: 3, total_chunk_count: 1 },
      });
      return ok({ publish_id: publishId, upload_url: uploadUrl });
    }
    assert.equal(String(url), uploadUrl);
    assert.equal(request.method, "PUT");
    assert.equal(request.redirect, "error");
    assert.deepEqual(request.headers, {
      "Content-Type": "video/mp4",
      "Content-Length": "3",
      "Content-Range": "bytes 0-2/3",
    });
    assert.equal(request.body, input.media.bytes);
    return new Response(null, { status: 201 });
  });
  assert.equal(calls, 3);
  assert.deepEqual(result, { publishId });
});

test("missing consent or privacy, and an invalid upload size, fail before network calls", async () => {
  const neverFetch = () => assert.fail("unexpected network call");
  for (const changes of [{ acceptedMusicUsage: false }, { privacyLevel: undefined }]) {
    await assert.rejects(
      publishTikTokVideo({ ...input, consent: { ...input.consent, ...changes } }, neverFetch),
      { code: "explicit_consent_required" },
    );
  }
  await assert.rejects(
    publishTikTokVideo({ ...input, media: { ...input.media, bytes: new ArrayBuffer(0) } }, neverFetch),
    { code: "unsupported_file_size" },
  );
});

test("changed creator, privacy, interaction, and duration restrictions block post initialization", async () => {
  const cases = [
    [{ creator_username: "different" }, "creator_changed"],
    [{ privacy_level_options: [] }, "privacy_level_unavailable"],
    [{ comment_disabled: true }, "creator_interaction_unavailable"],
    [{ max_video_post_duration_sec: 10 }, "creator_video_duration_exceeded"],
  ];
  for (const [changes, code] of cases) {
    await assert.rejects(
      publishTikTokVideo(input, async (url) => {
        assert.match(url, /\/creator_info\/query\/$/);
        return ok({ ...creator, ...changes });
      }),
      { code },
    );
  }
});

test("unexpected upload origins and incomplete uploads retain the publish ID for status checks", async () => {
  for (const [url, code] of [
    ["https://example.test/upload", "invalid_upload_url"],
    [uploadUrl, "upload_response_206"],
  ]) {
    await assert.rejects(
      publishTikTokVideo(input, async (target) => {
        if (String(target).endsWith("creator_info/query/")) return ok(creator);
        if (String(target).endsWith("video/init/")) return ok({ publish_id: publishId, upload_url: url });
        assert.equal(String(target), uploadUrl);
        return new Response(null, { status: 206 });
      }),
      { code, publishId },
    );
  }
});

test("status fetch preserves the provider's processing outcome; API errors include log IDs", async () => {
  const status = await fetchTikTokPublishStatus({ ...input, publishId }, async (url, request) => {
    assert.equal(url, "https://open.tiktokapis.com/v2/post/publish/status/fetch/");
    assert.deepEqual(JSON.parse(request.body), { publish_id: publishId });
    return ok({ status: "FAILED", fail_reason: "spam_risk", uploaded_bytes: 3 });
  });
  assert.deepEqual(status, { status: "FAILED", failReason: "spam_risk", uploadedBytes: 3 });
  await assert.rejects(
    fetchTikTokPublishStatus({ ...input, publishId }, async () =>
      Response.json({ error: { code: "scope_not_authorized", log_id: "log-123" } }),
    ),
    { code: "scope_not_authorized", logId: "log-123" },
  );
});
