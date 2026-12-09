import assert from "node:assert/strict";
import { test } from "node:test";
import * as layout from "../src/lib/instagram-story-layout.ts";

const files = ["Story 1", "Story 2", "Story 3", "Story 4", "Story 5"];

test("one Story a day starts today and keeps the same time and original order", () => {
  const plan = layout.buildStoryFrequencySchedule(files, "2026-12-09", 1, "18:00", "10:43");
  assert.deepEqual(plan, files.map((media, i) => ({ media, date: `2026-12-${String(9 + i).padStart(2, "0")}`, time: "18:00" })));
});

test("tomorrow starts with the entire daily quota and continues until the last Story", () => {
  const plan = layout.buildStoryFrequencySchedule(files, "2026-12-10", 2, "18:00");
  assert.deepEqual(plan.map(({ date, time }) => [date, time]), [
    ["2026-12-10", "18:00"], ["2026-12-10", "18:15"],
    ["2026-12-11", "18:00"], ["2026-12-11", "18:15"],
    ["2026-12-12", "18:00"],
  ]);
  assert.deepEqual(plan.map(({ media }) => media), files);
});

test("today never schedules past slots and does not silently move the start to tomorrow", () => {
  const plan = layout.buildStoryFrequencySchedule(files, "2026-12-09", 2, "18:00", "18:05");
  assert.equal(plan[0].time, "18:15");
  assert.equal(plan[0].date, "2026-12-09");
  assert.equal(plan[1].date, "2026-12-10");
  assert.throws(() => layout.buildStoryFrequencySchedule(files, "2026-12-09", 1, "09:00", "10:43"), /Amanhã/);
});

test("90 Stories cross month and year boundaries without duplicates or missing files", () => {
  const batch = Array.from({ length: 90 }, (_, i) => ({ id: i }));
  const plan = layout.buildStoryFrequencySchedule(batch, "2026-12-10", 1, "09:00");
  assert.equal(plan.length, 90);
  assert.equal(plan.at(-1).date, "2027-03-09");
  assert.equal(new Set(plan.map(({ date, time }) => date + time)).size, 90);
  assert.deepEqual(plan.map(({ media }) => media), batch);
});

test("invalid counts and times or crossing midnight require correction", () => {
  for (const count of [0, -1, 1.5, 91]) assert.throws(() => layout.buildStoryFrequencySchedule(files, "2026-12-10", count, "09:00"), /quantidade/);
  assert.throws(() => layout.buildStoryFrequencySchedule(files, "2026-12-10", 2, "23:50"), /meia-noite/);
  assert.throws(() => layout.buildStoryFrequencySchedule(files, "2026-12-10", 1, "25:00"), /horário/);
});
