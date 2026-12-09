import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import {
  META_FEATURES,
  META_STORY_SUITE_STEPS,
  META_PERMISSIONS,
} from "../src/components/postkit/instagram-meta-guide.ts";

test("guide distinguishes automatic posting, metrics and the link-sticker alternative", () => {
  const f = Object.fromEntries(META_FEATURES.map((entry) => [entry.id, entry]));
  for (const id of ["reels", "stories", "schedule", "metrics", "drive", "links", "access"])
    assert.ok(f[id], id);
  assert.equal(f.links.status, "business-suite");
  assert.match(f.links.detail, /não.*automátic/i);
  assert.match(f.schedule.detail, /Mousefy/);
  assert.match(f.metrics.detail, /instagram_manage_insights/);
  assert.equal(
    META_PERMISSIONS.find((x) => x.value === "instagram_content_publish").value,
    "instagram_content_publish",
  );
  assert.match(f.access.detail, /Revisão do app/i);
});

test("Business Suite tutorial uses local annotated real captures and actionable instructions", () => {
  assert.equal(META_STORY_SUITE_STEPS.length, 4);
  assert.match(META_STORY_SUITE_STEPS.map((s) => s.detail).join(" "), /Mais figurinhas/);
  assert.match(META_STORY_SUITE_STEPS.map((s) => s.detail).join(" "), /Programad/);
  for (const step of META_STORY_SUITE_STEPS) {
    if (!step.image) continue;
    const [name, alt, caption, area] = step.image;
    assert.ok(alt && caption);
    assert.equal(area.length, 4);
    assert.ok(area[0] + area[2] <= 100 && area[1] + area[3] <= 100);
    const img = readFileSync(
      new URL("../public/tutorial-meta/meta-" + name + ".webp", import.meta.url),
    );
    assert.equal(img.subarray(8, 12).toString(), "WEBP");
  }
});
