import assert from "node:assert/strict";
import { test } from "node:test";
import { storyProgramInput } from "../src/lib/instagram-story-program.ts";

test("programs accept one to three distinct daily times in chronological order", () => {
  for (const times of [["12:00"], ["18:00", "12:00"], ["18:00", "09:00", "12:00"]]) {
    assert.deepEqual(
      storyProgramInput(times, "https://example.com/oferta").times,
      [...times].sort(),
    );
  }
  assert.throws(() => storyProgramInput(["12:00", "12:00"], ""), /diferentes/);
  assert.throws(() => storyProgramInput([""], ""), /horário/);
});

test("a clickable URL always selects assisted scheduling and validates the destination", () => {
  assert.equal(storyProgramInput(["12:00"], "").mode, "automatic");
  assert.deepEqual(storyProgramInput(["12:00"], " https://example.com "), {
    times: ["12:00"],
    link: "https://example.com/",
    mode: "reminder",
  });
  assert.throws(() => storyProgramInput(["12:00"], "https://user:pass@example.com"), /HTTPS/);
});
