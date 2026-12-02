import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import {
  InstagramPublishAmbiguousError,
  createInstagramStoryContainer,
  getInstagramContainerStatus,
  publishInstagramContainer,
  publishInstagramReel,
} from "../src/lib/social-publishing.server.ts";

import { runInstagramPublishStep } from "../src/lib/instagram-publish-step.ts";

const originalFetch = globalThis.fetch;
const originalMetaVersion = process.env.META_GRAPH_API_VERSION;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalMetaVersion === undefined) delete process.env.META_GRAPH_API_VERSION;
  else process.env.META_GRAPH_API_VERSION = originalMetaVersion;
});

test("Instagram Reel waits for a finished container then publishes once", async () => {
  process.env.META_GRAPH_API_VERSION = "v25.0";
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    calls.push({ url, init });
    if (url.pathname.endsWith("/media") && !url.pathname.endsWith("/media_publish")) {
      assert.equal(new URLSearchParams(init.body).get("media_type"), "REELS");
      assert.equal(
        new URLSearchParams(init.body).get("video_url"),
        "https://media.example/video.mp4",
      );
      return Response.json({ id: "container-1" });
    }
    if (url.pathname.endsWith("/container-1")) return Response.json({ status_code: "FINISHED" });
    if (url.pathname.endsWith("/media_publish")) return Response.json({ id: "media-1" });
    throw new Error(`Unexpected URL ${url}`);
  };

  const result = await publishInstagramReel({
    accessToken: "test-token",
    instagramUserId: "ig-user-1",
    publicVideoUrl: "https://media.example/video.mp4",
    caption: "hello",
  });

  assert.deepEqual(result, { mediaId: "media-1" });
  assert.equal(calls.length, 3);
  assert.equal(calls[2].init.method, "POST");
});

test("Instagram refuses non-HTTPS media URLs before calling Meta", async () => {
  process.env.META_GRAPH_API_VERSION = "v25.0";
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return Response.json({ id: "container" });
  };

  await assert.rejects(
    publishInstagramReel({
      accessToken: "test-token",
      instagramUserId: "ig-user-1",
      publicVideoUrl: "http://media.example/video.mp4",
      caption: "hello",
    }),
    /public HTTPS URL/i,
  );
  assert.equal(calls, 0);
});

test("Instagram does not retry a publish request whose result is ambiguous", async () => {
  process.env.META_GRAPH_API_VERSION = "v25.0";
  let publishCalls = 0;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/media")) return Response.json({ id: "container-1" });
    if (url.pathname.endsWith("/container-1")) return Response.json({ status_code: "FINISHED" });
    if (url.pathname.endsWith("/media_publish")) {
      publishCalls += 1;
      throw new TypeError("network connection closed after request");
    }
    throw new Error(`Unexpected URL ${url}`);
  };

  await assert.rejects(
    publishInstagramReel({
      accessToken: "test-token",
      instagramUserId: "ig-user-1",
      publicVideoUrl: "https://media.example/video.mp4",
      caption: "hello",
    }),
    InstagramPublishAmbiguousError,
  );
  assert.equal(publishCalls, 1);
});

test("Story uploads a photo or video using STORIES and the matching URL parameter", async () => {
  process.env.META_GRAPH_API_VERSION = "v25.0";
  for (const mimeType of ["image/jpeg", "video/mp4", "video/quicktime"]) {
    globalThis.fetch = async (_, init) => {
      const body = new URLSearchParams(init.body);
      assert.equal(body.get("media_type"), "STORIES");
      assert.equal(
        body.get(mimeType === "image/jpeg" ? "image_url" : "video_url"),
        "https://media.example/story",
      );
      assert.equal(body.has("caption"), false);
      return Response.json({ id: "story-container" });
    };
    assert.equal(
      await createInstagramStoryContainer({
        accessToken: "fixture-token",
        instagramUserId: "fixture-id",
        mediaUrl: "https://media.example/story",
        mimeType,
      }),
      "story-container",
    );
  }
});

test("a due Story checkpoints its container and persists the final media ID after a single publish", async () => {
  const calls = [];
  globalThis.fetch = async (input) => {
    const path = new URL(input).pathname;
    calls.push(path.split("/").at(-1));
    if (path.endsWith("/media")) return Response.json({ id: "story-container" });
    if (path.endsWith("/story-container")) return Response.json({ status_code: "FINISHED" });
    return Response.json({ id: "story-published" });
  };
  const auth = {
    accessToken: "fixture-token",
    instagramUserId: "fixture-id",
    authMode: "instagram_unified_login",
  };
  const checkpoints = [];
  const dependencies = {
    createContainer: () =>
      createInstagramStoryContainer({
        ...auth,
        mediaUrl: "https://media.example/story.jpg",
        mimeType: "image/jpeg",
      }),
    readStatus: (id) => getInstagramContainerStatus(auth.accessToken, id, auth.authMode),
    publish: (containerId) => {
      assert.equal(checkpoints.at(-1).outcome, "publishing");
      return publishInstagramContainer({ ...auth, containerId });
    },
    checkpoint: async (value) => {
      checkpoints.push(value);
    },
  };
  assert.equal(
    await runInstagramPublishStep(
      { publish_phase: "create", meta_container_id: null },
      dependencies,
    ),
    "waiting",
  );
  assert.equal(
    await runInstagramPublishStep(
      { publish_phase: "waiting", meta_container_id: "story-container" },
      dependencies,
    ),
    "published",
  );
  assert.deepEqual(calls, ["media", "story-container", "media_publish"]);
  assert.equal(checkpoints.at(-1).mediaId, "story-published");
});

test("Meta authorization errors preserve only technical codes at the checkpoint", async () => {
  globalThis.fetch = async () =>
    Response.json(
      { error: { message: "private request", code: 190, error_subcode: 463 } },
      { status: 400 },
    );
  const checkpoints = [];
  const outcome = await runInstagramPublishStep(
    { publish_phase: "create", meta_container_id: null },
    {
      createContainer: () =>
        createInstagramStoryContainer({
          accessToken: "fixture-token",
          instagramUserId: "fixture-id",
          authMode: "instagram_unified_login",
          mediaUrl: "https://media.example/story.jpg",
          mimeType: "image/jpeg",
        }),
      readStatus: () => assert.fail("Must not check a rejected container"),
      publish: () => assert.fail("Must not publish a rejected container"),
      checkpoint: async (value) => {
        checkpoints.push(value);
      },
    },
  );
  assert.equal(outcome, "failed");
  assert.deepEqual(checkpoints, [{ outcome: "failed", errorCode: "meta_400_190_463" }]);
});
