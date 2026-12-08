import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import * as layout from "../src/lib/instagram-story-layout.ts";
test("all 48 imported items can be scheduled without truncation", () => {
  const items = Array.from({ length: 48 }, (_, i) => ({ assetId: String(i) }));
  assert.deepEqual(
    layout.defaultStorySelection(items),
    items.map((x) => x.assetId),
  );
  assert.equal(layout.buildStorySchedule(items, "2026-12-09", "09:00", false).length, 48);
});
test("next and previous traverse the complete list, including after deletion", () => {
  const rows = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.equal(layout.adjacentStoryId(rows, "a", 1), "b");
  assert.equal(layout.adjacentStoryId(rows, "b", 1), "c");
  assert.equal(layout.adjacentStoryId(rows, "c", 1), null);
  assert.equal(layout.adjacentStoryId(rows, "c", -1), "b");
  assert.equal(layout.adjacentStoryId(rows, "missing", 1), "b");
  assert.equal(layout.adjacentStoryId([], "missing", 1), null);
});
test("phone preview stays above the editor on mobile and navigation remains available at the end", async () => {
  const s = await readFile(
    new URL("../src/components/postkit/InstagramStories.tsx", import.meta.url),
    "utf8",
  );
  assert.match(s, /aspect-\[9\/16\]/);
  assert.match(s, /order-first.*lg:sticky/);
  assert.match(s, /Próximo: horários/);
  assert.doesNotMatch(s, /\.slice\(0, storyBatchLimit\)/);
  const picker = await readFile(
    new URL("../src/components/postkit/DriveStoryPicker.tsx", import.meta.url),
    "utf8",
  );
  assert.match(picker, /setSelected\(defaultStorySelection\(result\)\)/);
});

test("default selection includes every eligible import but never reuses a previously scheduled file", () => {
  const rows = [
    { assetId: "first", available: true },
    { assetId: "used", available: false },
    { assetId: "last", available: true },
  ];
  assert.deepEqual(layout.defaultStorySelection(rows), ["first", "last"]);
});
