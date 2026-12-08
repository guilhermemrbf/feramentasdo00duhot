import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import * as layout from "../src/lib/instagram-story-layout.ts";

test("individual Drive Stories keep their own link, title and position and choose assisted mode only when required", () => {
  const first = { link: { value: "https://example.com/1", title: "Oferta 1", x: 20, y: 45 } };
  const second = { link: { value: "https://example.com/2", title: "Oferta 2", x: 70, y: 82 } };
  const a = layout.prepareStoryEditorItem(first, "story");
  const b = layout.prepareStoryEditorItem(second, "story");
  assert.deepEqual(a.stickers.link, first.link);
  assert.deepEqual(b.stickers.link, second.link);
  assert.equal(a.assisted, true);
  assert.equal(b.assisted, true);
  assert.equal(layout.prepareStoryEditorItem({}, "story").assisted, false);
  assert.equal(layout.prepareStoryEditorItem({}, "close_friends").assisted, true);
  assert.equal(layout.prepareStoryEditorItem({}, "story", true).assisted, true);
  assert.throws(
    () =>
      layout.prepareStoryEditorItem(
        { link: { value: "http://example.com", x: 50, y: 70 } },
        "story",
      ),
    /HTTPS/,
  );
});

test("the original visual editor uses the Drive source and no longer overrides per-item links", async () => {
  const source = await readFile(
    new URL("../src/components/postkit/InstagramStories.tsx", import.meta.url),
    "utf8",
  );
  assert.match(source, /<StoryPreview/);
  assert.match(source, /<DriveStoryPicker/);
  assert.match(source, /Link deste Story/);
  assert.doesNotMatch(source, /withStoryBatchLink\(/);
  assert.match(source, /scheduleDriveStoryEditor/);
});
