import assert from "node:assert/strict";
import { test } from "node:test";
import { validateStoryStickers } from "../src/lib/instagram-story-layout.ts";

const sticker = (value) => ({ link: { value, x: 31, y: 75, title: "Oferta" } });
const validate = (value) => validateStoryStickers(sticker(value));

test("Telegram and offer links without a scheme are normalized to HTTPS", () => {
  for (const url of ["t.me/+Example", "www.example.com/oferta?ref=a#vip", "example.com:8443/path"])
    assert.deepEqual(validate(url).link, { ...sticker(url).link, value: new URL("https://" + url).href });
});

test("copied HTTPS URLs tolerate surrounding invisible formatting marks", () => {
  const url = "https://example.com/oferta?ref=abc%20def";
  assert.equal(validate("\u200b\u200e " + url + " \u2060\u200f").link.value, url);
});

test("normal HTTPS links and independent positions and titles are preserved", () => {
  const a = validate("https://example.com/a?x=1&y=2");
  const b = validateStoryStickers({ link: { value: "https://t.me/+xyz", x: 68, y: 30, title: "Outro" } });
  assert.deepEqual(a.link, sticker("https://example.com/a?x=1&y=2").link);
  assert.deepEqual(b.link, { value: "https://t.me/+xyz", x: 68, y: 30, title: "Outro" });
  assert.deepEqual(validate(""), {});
});

test("unsafe or incomplete links are not accepted or silently dropped", () => {
  for (const url of ["http://example.com", "javascript:alert(1)", "https://user:pass@example.com", "https://", "/oferta", "example", "t.me @example.com", "https://example.com/" + "x".repeat(2048)])
    assert.throws(() => validate(url), /HTTPS/, url);
});
