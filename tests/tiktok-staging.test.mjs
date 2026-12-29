import test from "node:test";
import assert from "node:assert/strict";
import { createTikTokStaging } from "../src/lib/tiktok-staging.server.ts";

function fixture({ failSigning = false, status } = {}) {
  const calls = [];
  const origin = "https://mousefy.example";
  let now = 1_000;
  const storage = {
    async upload(path, body, options) {
      calls.push(["upload", path, await body.text(), options]);
      return { error: null };
    },
    async createSignedUrl(path, seconds) {
      calls.push(["sign", path, seconds]);
      if (failSigning) return { error: new Error("private upstream detail") };
      return {
        error: null,
        data: {
          signedUrl:
            "https://db.example/storage/v1/object/sign/postkit-drive-staging/" +
            path +
            "?token=private-storage-token",
        },
      };
    },
    async remove(paths) {
      calls.push(["remove", paths]);
      return { error: null };
    },
  };
  const supabase = {
    storage: {
      from(bucket) {
        assert.equal(bucket, "postkit-drive-staging");
        return storage;
      },
    },
    from(table) {
      assert.equal(table, "instagram_drive_staging");
      return {
        async insert(record) {
          calls.push(["insert", record]);
          return { error: null };
        },
        delete() {
          return {
            async eq(column, path) {
              calls.push(["delete", column, path]);
              return { error: null };
            },
          };
        },
      };
    },
  };
  const staging = createTikTokStaging({
    supabase,
    publicOrigin: origin,
    secret: "fixture-only-secret-32-or-more-characters",
    now: () => now,
    fetcher: async (url, init) => {
      const range = init.headers.get("Range");
      calls.push(["fetch", url, init.redirect, range]);
      return new Response(range ? "vi" : "video", {
        status: status ?? (range ? 206 : 200),
        headers: {
          "Content-Type": "video/mp4",
          "Content-Length": range ? "2" : "5",
          ...(range && { "Content-Range": "bytes 0-1/5" }),
          Location: "https://private.example",
          "Set-Cookie": "secret=value",
        },
      });
    },
  });
  return {
    ...staging,
    calls,
    advance: (seconds) => {
      now += seconds * 1_000;
    },
    stageVideo: () => staging.stage({ body: new Blob(["video"]), contentType: "video/mp4" }),
  };
}

test("stages under a private opaque key and serves only selected media headers", async () => {
  const f = fixture();
  const url = await f.stageVideo();
  const path = f.calls[0][1].path;
  assert.match(path, /^tiktok\/[a-f0-9-]{36}\.mp4$/);
  assert.equal(path, "tiktok/" + f.calls[0][1].post_id + ".mp4");
  assert.equal(f.calls[1][2], "video");
  assert.equal(f.calls[1][3].upsert, false);
  assert.deepEqual(f.calls[2], ["sign", path, 4500]);
  assert.ok(url.startsWith(f.verifiedVideoUrlPrefix));
  const token = url.slice(f.verifiedVideoUrlPrefix.length);
  assert.match(token, /^[A-Za-z0-9_-]+$/);
  assert.doesNotMatch(
    Buffer.from(token, "base64url").toString(),
    /private-storage-token|db\.example/,
  );

  const response = await f.download(new Request(url, { headers: { Range: "bytes=0-1" } }), token);
  assert.equal(response.status, 206);
  assert.equal(response.headers.get("Content-Range"), "bytes 0-1/5");
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.equal(response.headers.get("Location"), null);
  assert.equal(response.headers.get("Set-Cookie"), null);
  assert.equal(await response.text(), "vi");
  assert.equal(f.calls[3][2], "error");
  assert.equal(f.calls[3][3], "bytes=0-1");

  const head = await f.download(new Request(url, { method: "HEAD" }), token);
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("Content-Length"), "5");
  assert.equal(await head.text(), "");
});

test("rejects altered and expired tokens before fetching any media", async () => {
  const f = fixture();
  const url = await f.stageVideo();
  const token = url.slice(f.verifiedVideoUrlPrefix.length);
  const tampered = (token[0] === "A" ? "B" : "A") + token.slice(1);
  assert.equal((await f.download(new Request(url), tampered)).status, 404);
  f.advance(4500);
  assert.equal((await f.download(new Request(url), token)).status, 404);
  assert.equal(f.calls.length, 3);
});

test("rejects multiple ranges and refuses upstream redirects", async () => {
  const f = fixture({ status: 302 });
  const url = await f.stageVideo();
  const token = url.slice(f.verifiedVideoUrlPrefix.length);
  const request = new Request(url, { headers: { Range: "bytes=0-1,3-4" } });
  assert.equal((await f.download(request, token)).status, 416);
  assert.equal(f.calls.length, 3);
  const response = await f.download(new Request(url), token);
  assert.equal(response.status, 404);
  assert.equal(response.headers.get("Location"), null);
});

test("cleans staging on signing failure and hides upstream details", async () => {
  const f = fixture({ failSigning: true });
  await assert.rejects(f.stageVideo, {
    message: "Não foi possível preparar a mídia temporária do TikTok.",
  });
  const path = f.calls[0][1].path;
  assert.deepEqual(f.calls.slice(3), [
    ["remove", [path]],
    ["delete", "path", path],
  ]);
});
