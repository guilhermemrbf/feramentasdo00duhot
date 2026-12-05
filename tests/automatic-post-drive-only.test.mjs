import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const files = [
  "routes/automacao-instagram.tsx",
  "components/postkit/InstagramStories.tsx",
  "components/postkit/InstagramStoryPrograms.tsx",
  "components/postkit/InstagramProfileDrafts.tsx",
  "components/postkit/StoryLibrary.tsx",
];

test("Automatic Post does not offer local file input or binary uploads", async () => {
  for (const file of files) {
    const source = await readFile(new URL("../src/" + file, import.meta.url), "utf8");
    assert.doesNotMatch(source, /type="file"|webkitdirectory|dataTransfer\.files|\.upload\(/, file);
  }
});

test("Reels and Stories can both open the existing Google Drive integration", async () => {
  for (const file of [files[0], files[1]]) {
    const source = await readFile(new URL("../src/" + file, import.meta.url), "utf8");
    assert.match(source, /<InstagramDriveLibrary/, file);
  }
  const program = await readFile(new URL("../src/" + files[2], import.meta.url), "utf8");
  assert.match(program, /p_source: "drive"/);
});
