import assert from "node:assert/strict";
import test from "node:test";
import { runMetaStoryBatch } from "./meta-story-pilot.mjs";

const first = { id: "photo-a", link: "https://example.com/a" };
const second = { id: "photo-b", link: "https://example.com/b" };

function fixture(overrides = {}) {
  const events = [];
  const adapter = {
    prepare: async (item) => events.push(`check:${item.id}:${item.link}`),
    saveState: async (item, state) => events.push(`state:${item.id}:${state}`),
    submit: async (item) => events.push(`submit:${item.id}`),
    verify: async (item) => events.push(`verify:${item.id}`),
    ...overrides,
  };
  return { events, adapter };
}

test("each photo goes through prep, a durable sending marker, and Meta verification", async () => {
  const { adapter, events } = fixture();
  await runMetaStoryBatch([first, second], adapter);
  assert.deepEqual(events, [
    "check:photo-a:https://example.com/a", "state:photo-a:sending", "submit:photo-a",
    "verify:photo-a", "state:photo-a:scheduled",
    "check:photo-b:https://example.com/b", "state:photo-b:sending", "submit:photo-b",
    "verify:photo-b", "state:photo-b:scheduled",
  ]);
});

test("stops the batch if the composer cannot verify the link or destination before sending", async () => {
  const { adapter, events } = fixture({ prepare: async () => { throw Error("Conta divergente"); } });
  await assert.rejects(runMetaStoryBatch([first, second], adapter), /Conta divergente/);
  assert.deepEqual(events, ["state:photo-a:failed"]);
});

test("keeps an uncertain submission for review and prevents the next item from being sent", async () => {
  const { adapter, events } = fixture({ verify: async () => { throw Error("Horário indisponível"); } });
  await assert.rejects(runMetaStoryBatch([first, second], adapter), /Horário indisponível/);
  assert.deepEqual(events, [
    "check:photo-a:https://example.com/a", "state:photo-a:sending", "submit:photo-a",
    "state:photo-a:review",
  ]);
});

test("a resumed batch skips confirmed items and blocks any item with an uncertain send", async () => {
  const { adapter, events } = fixture();
  await assert.rejects(runMetaStoryBatch([
    { ...first, state: "scheduled" }, { ...second, state: "sending" },
  ], adapter), /revisão/i);
  assert.deepEqual(events, []);
});

test("pilot rejects another account, non-photo media, too-soon slots and another day", async () => {
  const { validateMetaPilot } = await import("./meta-story-composer.mjs");
  const now = Date.parse("2026-12-11T19:00:00Z");
  const item = { id: "test-photo", mediaName: "test.png", scheduledAt: "2026-12-11T19:30:00Z" };
  const batch = { username: "jajasapecaa", items: [item] };
  const photos = { "test-photo": "data:image/png;base64,AA==" };
  assert.doesNotThrow(() => validateMetaPilot(batch, photos, now));
  assert.throws(() => validateMetaPilot({ ...batch, username: "other" }, photos, now), /jajasapecaa/);
  assert.throws(() => validateMetaPilot({ ...batch, items: [{ ...item, mediaName: "test.mp4" }] }, photos, now), /PNG ou JPEG/);
  assert.throws(() => validateMetaPilot({ ...batch, items: [{ ...item, scheduledAt: "2026-12-11T19:05:00Z" }] }, photos, now), /20 minutos/);
  assert.throws(() => validateMetaPilot({ ...batch, items: [{ ...item, scheduledAt: "2026-12-12T19:30:00Z" }] }, photos, now), /horários de hoje/);
});
