import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptsUpload, hostedUploadLimit } from "../src/lib/hosted-upload.ts";

test("recognizes allowed media and rejects an unrelated file declared as an image", () => {
  assert.equal(acceptsUpload("image/png", Uint8Array.of(137,80,78,71,13,10,26,10)), true);
  assert.equal(acceptsUpload("image/png", new TextEncoder().encode("plain text")), false);
  assert.equal(acceptsUpload("image/svg+xml", new TextEncoder().encode("plain text")), false);
  assert.equal(acceptsUpload("video/mp4", Uint8Array.of(0,0,0,16,102,116,121,112,0,0,0,0)), true);
  assert.equal(hostedUploadLimit, 4 * 1024 * 1024);
});
