import { test } from "node:test";
import assert from "node:assert/strict";
import { dispatchDestination } from "../src/lib/automatic-post-dispatch.server.ts";
const time = (s) => new Date(Date.now() + s * 1000).toISOString();
const src = {
  workspace_id: "w",
  media_asset_id: "one",
  revision: "r",
  folder_id: "dir",
  size_bytes: 3,
  mime: "video/mp4",
  duration: 40,
  width: 1080,
  height: 1920,
};
const base = {
  ...src,
  external_account: "channel",
  approved_by: "user",
  approved_at: time(-400),
  state: "sending",
  lease: "mine",
};
const yt = {
  ...base,
  provider: "youtube",
  settings: { title: "Teste", selfDeclaredMadeForKids: false },
  publish_at: time(600),
};
const tt = {
  ...base,
  provider: "tiktok",
  publish_at: time(-4),
  settings: {
    title: "teste",
    creatorUsername: "example",
    acceptedMusicUsage: true,
    privacyLevel: "SELF_ONLY",
    allowComments: false,
    allowDuet: false,
    allowStitch: false,
    brandOrganic: false,
    brandedContent: false,
    isAigc: false,
  },
};
const ok = (data) => Response.json({ data, error: { code: "ok" } });
const svc = {
  tiktokStaging: {
    verifiedVideoUrlPrefix: "https://media.example.com/videos/",
    stage: async () => "https://media.example.com/videos/opaque-id.mp4",
  },
  authorize: async (j) => ({
    provider: j.provider,
    workspace: "w",
    account: "channel",
    source: src,
    token: "mock",
  }),
  download: async () => new Response("abc").body,
  fetch: async (url, init) => {
    if (String(url).includes("creator_info"))
      return ok({
        creator_username: "example",
        creator_nickname: "Example",
        max_video_post_duration_sec: 90,
        privacy_level_options: ["SELF_ONLY"],
        comment_disabled: false,
        duet_disabled: false,
        stitch_disabled: false,
      });
    if (String(url).includes("video/init"))
      return ok({
        publish_id: "tt-id",
        upload_url: "https://open-upload.tiktokapis.com/video/?upload_id=123",
      });
    if (String(url).includes("tiktokapis")) return new Response(null, { status: 201 });
    if (init.method === "POST")
      return new Response(null, {
        headers: { Location: "https://www.googleapis.com/upload/youtube/v3/videos?upload_id=abc" },
      });
    return Response.json({
      id: "yt-id",
      status: { privacyStatus: "private", publishAt: yt.publish_at },
    });
  },
};
test("one library asset, independent receipts", async () => {
  assert.deepEqual(await dispatchDestination(yt, svc), {
    state: "remote_scheduled",
    remote_id: "yt-id",
  });
  assert.deepEqual(await dispatchDestination(tt, svc), { state: "processing", remote_id: "tt-id" });
});
test("changed source, wrong account, early TikTok blocked", async () => {
  for (const change of [
    { publish_at: time(30) },
    { external_account: "other" },
    { revision: "changed" },
  ])
    assert.equal(
      (await dispatchDestination({ ...tt, ...change }, { ...svc, download: () => assert.fail() }))
        .state,
      "blocked",
    );
});
test("TikTok worker rejects non-private settings before authorizing or transferring media", async () => {
  assert.deepEqual(
    await dispatchDestination(
      { ...tt, settings: { ...tt.settings, privacyLevel: "PUBLIC_TO_EVERYONE" } },
      {
        ...svc,
        authorize: () => assert.fail(),
        download: () => assert.fail(),
        fetch: () => assert.fail(),
      },
    ),
    { state: "blocked", reason: "private_pilot_only" },
  );
});
test("lost acknowledgement retained for review", async () => {
  const r = await dispatchDestination(tt, {
    ...svc,
    fetch: async (url, init) => {
      if (String(url).includes("video/init")) throw Error("network");
      return svc.fetch(url, init);
    },
  });
  assert.equal(r.state, "review");
  assert.equal(r.remote_id, undefined);
});

test("TikTok fails closed before downloading invalid or unstaged Drive media", async () => {
  for (const patch of [
    { tiktokStaging: undefined },
    { authorize: async (j) => ({ ...(await svc.authorize(j)), source: { ...src, width: 80 } }) },
  ]) {
    const r = await dispatchDestination(tt, {
      ...svc,
      ...patch,
      download: () => assert.fail(),
      fetch: () => assert.fail(),
    });
    assert.equal(r.state, "blocked");
  }
});
test("Drive is pulled by TikTok only from trusted staging and never via PUT", async () => {
  let calls = [];
  const r = await dispatchDestination(tt, {
    ...svc,
    fetch: async (url, init) => {
      calls.push([init.method, JSON.parse(init.body)]);
      return svc.fetch(url, init);
    },
  });
  assert.equal(r.state, "processing");
  assert.deepEqual(
    calls.map((x) => x[0]),
    ["POST", "POST"],
  );
  assert.deepEqual(calls[1][1].source_info, {
    source: "PULL_FROM_URL",
    video_url: "https://media.example.com/videos/opaque-id.mp4",
  });
  assert.equal(calls[1][1].post_info.privacy_level, "SELF_ONLY");
});

test("enfileira o teste privado apenas quando vence o horario local", async () => {
  const privateJob = { ...yt, settings: { ...yt.settings, privacyStatus: "private" } };
  for (const publish_at of [time(10), time(-1000), "invalid"]) {
    assert.deepEqual(
      await dispatchDestination({ ...privateJob, publish_at }, { ...svc, authorize: () => assert.fail() }),
      { state: "blocked", reason: "time_or_approval" },
    );
  }
  assert.deepEqual(
    await dispatchDestination({ ...privateJob, publish_at: time(-2) }, {
      ...svc,
      fetch: async (url, init) => {
        if (init.method === "POST") return svc.fetch(url, init);
        return Response.json({ id: "yt-private", status: { privacyStatus: "private" } });
      },
    }),
    { state: "processing", remote_id: "yt-private" },
  );
});

test("blocks a private YouTube upload if the Drive read outlasts its dispatch window", async (t) => {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const job = {
    ...yt,
    publish_at: time(-2),
    settings: { ...yt.settings, privacyStatus: "private" },
  };

  assert.deepEqual(
    await dispatchDestination(job, {
      ...svc,
      download: async () => {
        now += 15 * 60 * 1000;
        return new Response("abc").body;
      },
      fetch: () => assert.fail("A janela do envio privado expirou."),
    }),
    { state: "blocked", reason: "time_or_approval" },
  );
});

test("blocks failed Drive verification before staging or provider transfer", async () => {
  for (const job of [yt, tt]) {
    assert.deepEqual(
      await dispatchDestination(job, {
        ...svc,
        download: async () => new ReadableStream({
          start(controller) {
            controller.error(new Error("Drive revision changed while downloading"));
          },
        }),
        tiktokStaging: { ...svc.tiktokStaging, stage: () => assert.fail() },
        fetch: () => assert.fail(),
      }),
      { state: "blocked", reason: "drive_read" },
    );
  }
});
