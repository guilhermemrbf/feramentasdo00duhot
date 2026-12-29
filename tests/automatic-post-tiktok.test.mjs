import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fetchTikTokPublishStatus,
  publishTikTokVideo,
  queryTikTokCreatorInfo,
  TIKTOK_MAX_UPLOAD_BYTES,
  validateTikTokVideo,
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
const verifiedVideoUrlPrefix = "https://media.example.test/tiktok/";
const pullMedia = {
  source: "PULL_FROM_URL",
  url: `${verifiedVideoUrlPrefix}workspace/asset-1.mp4`,
  mimeType: input.media.mimeType,
  durationSeconds: input.media.durationSeconds,
  sizeBytes: input.media.bytes.byteLength,
};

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

test("Direct Post starts URL transfer through TikTok without fetching or uploading the media itself", async () => {
  const calls = [];
  const result = await publishTikTokVideo(
    { ...input, media: pullMedia, verifiedVideoUrlPrefix },
    async (url, request) => {
      calls.push(url);
      assert.equal(request.method, "POST");
      if (url.endsWith("/creator_info/query/")) return ok(creator);
      assert.equal(url, "https://open.tiktokapis.com/v2/post/publish/video/init/");
      assert.deepEqual(JSON.parse(request.body).source_info, {
        source: "PULL_FROM_URL",
        video_url: pullMedia.url,
      });
      return ok({ publish_id: publishId });
    },
  );
  assert.deepEqual(result, { publishId });
  assert.deepEqual(calls, [
    "https://open.tiktokapis.com/v2/post/publish/creator_info/query/",
    "https://open.tiktokapis.com/v2/post/publish/video/init/",
  ]);
});

test("URL transfer requires the configured HTTPS directory and exact origin before making requests", async () => {
  const neverFetch = () => assert.fail("unexpected network call");
  for (const prefix of [
    undefined,
    "https://media.example.test/",
    "https://media.example.test/tiktok",
    "https://127.0.0.1/tiktok/",
    "https://[::1]/tiktok/",
    "https://media.example.test/tiktok/?",
    "http://media.example.test/tiktok/",
  ]) {
    await assert.rejects(
      publishTikTokVideo({ ...input, media: pullMedia, verifiedVideoUrlPrefix: prefix }, neverFetch),
      { code: "invalid_verified_video_url_prefix" },
    );
  }
  for (const url of [
    "https://media.example.test.evil.test/tiktok/video.mp4",
    "https://sub.media.example.test/tiktok/video.mp4",
    "https://media.example.test:443/tiktok/video.mp4",
    "https://media.example.test:444/tiktok/video.mp4",
    "https://user:pass@media.example.test/tiktok/video.mp4",
    "https://media.example.test/tiktok-other/video.mp4",
    "https://media.example.test/tiktok/../private/video.mp4",
    "https://media.example.test/tiktok/%2e%2e/private/video.mp4",
    "https://media.example.test/tiktok/%252e%252e/private/video.mp4",
    "https://media.example.test/tiktok/a%2fb.mp4",
    "https://media.example.test/tiktok/video.mp4?token=123",
    "https://media.example.test/tiktok/video.mp4#fragment",
    verifiedVideoUrlPrefix,
  ]) {
    await assert.rejects(
      publishTikTokVideo({ ...input, media: { ...pullMedia, url }, verifiedVideoUrlPrefix }, neverFetch),
      { code: "invalid_pull_video_url" },
    );
  }
});

test("URL transfer applies the same local media and creator consent validation", async () => {
  const post = { ...input, media: pullMedia, verifiedVideoUrlPrefix };
  for (const [changes, code] of [
    [{ media: { ...pullMedia, sizeBytes: 0 } }, "unsupported_file_size"],
    [{ media: { ...pullMedia, durationSeconds: 601 } }, "invalid_video_duration"],
    [{ consent: { ...input.consent, acceptedMusicUsage: false } }, "explicit_consent_required"],
  ]) {
    await assert.rejects(
      publishTikTokVideo({ ...post, ...changes }, () => assert.fail("unexpected network call")),
      { code },
    );
  }
  await assert.rejects(
    publishTikTokVideo(post, async (url) => {
      assert.match(url, /\/creator_info\/query\/$/);
      return ok({ ...creator, max_video_post_duration_sec: 19 });
    }),
    { code: "creator_video_duration_exceeded" },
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

test("video preflight checks documented media limits and the adapter's single-chunk limit", () => {
  const media = {
    sizeBytes: TIKTOK_MAX_UPLOAD_BYTES,
    mimeType: "video/mp4",
    durationSeconds: 600,
    width: 360,
    height: 4096,
    framesPerSecond: 23,
    codec: "h264",
  };
  validateTikTokVideo(media);
  validateTikTokVideo({ ...media, framesPerSecond: 60 });
  for (const [changes, code] of [
    [{ sizeBytes: TIKTOK_MAX_UPLOAD_BYTES + 1 }, "unsupported_file_size"],
    [{ sizeBytes: 1.5 }, "unsupported_file_size"],
    [{ mimeType: "video/avi" }, "unsupported_media_type"],
    [{ durationSeconds: 600.01 }, "invalid_video_duration"],
    [{ durationSeconds: NaN }, "invalid_video_duration"],
    [{ width: 359 }, "unsupported_video_dimensions"],
    [{ height: 4097 }, "unsupported_video_dimensions"],
    [{ height: undefined }, "unsupported_video_dimensions"],
    [{ framesPerSecond: 22.99 }, "unsupported_video_frame_rate"],
    [{ framesPerSecond: 60.01 }, "unsupported_video_frame_rate"],
    [{ codec: "av1" }, "unsupported_video_codec"],
  ]) {
    assert.throws(() => validateTikTokVideo({ ...media, ...changes }), { code });
  }
});

test("commercial consent and explicit cover timestamps are validated before network calls", async () => {
  for (const [changes, code] of [
    [{ brandedContent: true }, "invalid_branded_content_privacy"],
    [
      { brandedContent: true, privacyLevel: "FOLLOWER_OF_CREATOR" },
      "invalid_branded_content_privacy",
    ],
    [
      { brandedContent: true, privacyLevel: "PUBLIC_TO_EVERYONE" },
      "branded_content_consent_required",
    ],
    [{ videoCoverTimestampMs: -1 }, "invalid_video_cover_timestamp"],
    [{ videoCoverTimestampMs: 1.5 }, "invalid_video_cover_timestamp"],
    [{ videoCoverTimestampMs: 20_000 }, "invalid_video_cover_timestamp"],
  ]) {
    await assert.rejects(
      publishTikTokVideo({ ...input, consent: { ...input.consent, ...changes } }, () =>
        assert.fail("unexpected network call"),
      ),
      { code },
    );
  }
});

test("Direct Post forwards the selected frame and commercial disclosures", async () => {
  const consent = {
    ...input.consent,
    privacyLevel: "PUBLIC_TO_EVERYONE",
    brandOrganic: true,
    brandedContent: true,
    acceptedBrandedContentPolicy: true,
    videoCoverTimestampMs: 0,
  };
  const result = await publishTikTokVideo({ ...input, consent }, async (url, request) => {
    if (String(url).endsWith("creator_info/query/")) {
      return ok({ ...creator, privacy_level_options: ["PUBLIC_TO_EVERYONE"] });
    }
    if (String(url).endsWith("video/init/")) {
      const { post_info: postInfo } = JSON.parse(request.body);
      assert.equal(postInfo.video_cover_timestamp_ms, 0);
      assert.equal(postInfo.brand_organic_toggle, true);
      assert.equal(postInfo.brand_content_toggle, true);
      assert.equal("acceptedBrandedContentPolicy" in postInfo, false);
      return ok({ publish_id: publishId, upload_url: uploadUrl });
    }
    assert.equal(String(url), uploadUrl);
    return new Response(null, { status: 201 });
  });
  assert.deepEqual(result, { publishId });
});

test("initialization distinguishes provider rejections from uncertain outcomes", async () => {
  for (const [respond, code, outcome] of [
    [() => Promise.reject(new Error("connection lost")), "request_failed", "ambiguous"],
    [() => new Response(null, { status: 502 }), "unexpected_response_502", "ambiguous"],
    [() => ok({ upload_url: uploadUrl }), "missing_publish_id", "ambiguous"],
    [
      () => Response.json({ error: { code: "privacy_level_option_mismatch" } }, { status: 400 }),
      "privacy_level_option_mismatch",
      "rejected",
    ],
  ]) {
    let calls = 0;
    await assert.rejects(
      publishTikTokVideo(input, async (url) => {
        calls += 1;
        if (calls === 1) {
          assert.match(url, /creator_info\/query\/$/);
          return ok(creator);
        }
        assert.match(url, /video\/init\/$/);
        return respond();
      }),
      { code, outcome },
    );
    assert.equal(calls, 2);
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
