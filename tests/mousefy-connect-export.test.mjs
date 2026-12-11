import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildMousefyConnectBatch,
  buildMousefyConnectProgramBatch,
  readMousefyConnectReceipt,
} from "../src/lib/mousefy-connect-export.ts";
const now = Date.parse("2026-12-09T18:00:00Z");
const account = { id: "account-1", username: "profile_one" };
const row = (n = 1, overrides = {}) => ({
  id: "story-" + n,
  workspace_id: "workspace-1",
  instagram_account_id: account.id,
  filename: "neutral-" + n + (n % 2 ? ".jpg" : ".mp4"),
  scheduled_at: new Date(now + n * 3600000).toISOString(),
  state: "pending",
  audience: "story",
  link_url: "https://example.com/" + n,
  link_title: "Neutral " + n,
  sticker_x: 50,
  sticker_y: 75,
  stickers: null,
  storage_path: "private/path",
  access_token: "must-not-export",
  ...overrides,
});
const build = (rows, a = account, w = "workspace-1") => buildMousefyConnectBatch(w, a, rows, now);
test("receipt accepts only reports for the selected account and unchanged agenda", () => {
  const { items, ...scope } = build([row()]);
  const item = { ...items[0], status: "scheduled-reported" };
  const receipt = { ...scope, kind: "mousefy-connect-receipt", items: [item] };
  const read = (value, rows = [row()]) =>
    readMousefyConnectReceipt(JSON.stringify(value), "workspace-1", account, rows);
  assert.deepEqual(read(receipt), { "story-1": "scheduled-reported" });
  assert.throws(() => read({ ...receipt, accountId: "account-2" }));
  assert.throws(() => read({ ...receipt, items: [{ ...item, status: "published" }] }));
  assert.throws(() => read({ ...receipt, items: [item, item] }));
  assert.throws(() => read(receipt, [row(1, { link_url: "https://example.com/changed" })]));
  assert.throws(() => read(receipt, [row(1, { state: "cancelled" })]));
});
test("exports only pending future stories for the chosen account, sorted, with a strict field allowlist", () => {
  const input = [
    row(2),
    row(1),
    row(3, { state: "done" }),
    row(-1),
    row(4, { state: "cancelled" }),
  ];
  const result = build(input);
  assert.deepEqual(Object.keys(result), [
    "version",
    "workspaceId",
    "accountId",
    "username",
    "items",
  ]);
  assert.equal(result.version, 1);
  assert.deepEqual(
    result.items.map((i) => i.id),
    ["story-1", "story-2"],
  );
  assert.deepEqual(result.items[0], {
    id: "story-1",
    workspaceId: "workspace-1",
    accountId: "account-1",
    mediaName: "neutral-1.jpg",
    scheduledAt: "2026-12-09T19:00:00.000Z",
    link: "https://example.com/1",
    title: "Neutral 1",
    x: 50,
    y: 75,
  });
  assert.equal(result.items[1].mediaName, "neutral-2.mp4");
  assert.ok(!JSON.stringify(result).includes("private/path"));
  assert.ok(!JSON.stringify(result).includes("must-not-export"));
});
test("rejects mixed workspaces and accounts, never silently crosses scope", () => {
  assert.throws(() => build([row(1), row(2, { workspace_id: "workspace-2" })]));
  assert.throws(() => build([row(1, { instagram_account_id: "account-2" })]));
  assert.throws(() => build([row()], { id: "account-1", username: "@bad!" }));
});
test("uses current link sticker rather than legacy link and preserves its position", () => {
  const result = build([
    row(1, {
      stickers: { link: { value: "https://example.com/new", title: "New", x: 24, y: 67 } },
    }),
  ]);
  assert.deepEqual(
    [result.items[0].link, result.items[0].title, result.items[0].x, result.items[0].y],
    ["https://example.com/new", "New", 24, 67],
  );
});
test("fails closed for unsupported audiences, extra stickers and unsafe links or media", () => {
  for (const changes of [
    { audience: "close_friends" },
    { link_url: null },
    { link_url: "http://example.com" },
    { link_url: "https://u:p@example.com" },
    { filename: "../neutral.jpg" },
    { filename: "clip.webm" },
    { link_title: "A".repeat(26) },
    {
      stickers: {
        link: { value: "https://example.com", x: 50, y: 75 },
        text: { value: "Do not drop", x: 50, y: 25 },
      },
    },
  ])
    assert.throws(() => build([row(1, changes)]));
});
test("rejects empty, duplicate and over-limit queues", () => {
  assert.throws(() => build([]));
  assert.throws(() => build([row(), row()]));
  assert.throws(() => build([row(), row(2, { scheduled_at: row().scheduled_at })]));
  assert.throws(() => build(Array.from({ length: 91 }, (_, n) => row(n + 1))));
  assert.equal(build(Array.from({ length: 90 }, (_, n) => row(n + 1))).items.length, 90);
});

test("delivers exactly the newly saved Stories and preserves their links", () => {
  const program = (rows, expectedCount = 2) =>
    buildMousefyConnectProgramBatch("workspace-1", account, "batch-2", expectedCount, rows, now);
  const unrelated = row(3, { story_schedule_id: "batch-1" });
  const first = row(1, { story_schedule_id: "batch-2" });
  const second = row(2, { filename: "neutral-2.jpg", story_schedule_id: "batch-2" });
  assert.deepEqual(
    program([unrelated, second, first]).items.map(({ link }) => link),
    ["https://example.com/1", "https://example.com/2"],
  );
  assert.throws(() => program([unrelated, first]), /completo/);
  assert.throws(() => program([first, { ...second, state: "cancelled" }]), /completo/);
  assert.throws(
    () => program([first, { ...second, scheduled_at: row(-2).scheduled_at }]),
    /completo/,
  );
  assert.throws(() => program([first, { ...second, link_url: null }]), /figurinha/);
  assert.throws(
    () => program([first, { ...second, instagram_account_id: "other" }]),
    /outra conta/,
  );
});

test("sends only photos in the guided Story with link flow", () => {
  const buildPhotos = (filename) =>
    buildMousefyConnectProgramBatch(
      "workspace-1",
      account,
      "photos",
      1,
      [row(1, { filename, story_schedule_id: "photos" })],
      now,
    );
  assert.equal(buildPhotos("piloto.JPG").items[0].link, "https://example.com/1");
  assert.equal(buildPhotos("piloto.png").items[0].mediaName, "piloto.png");
  assert.throws(() => buildPhotos("piloto.mp4"), /somente fotos/);
  assert.throws(() => buildPhotos("piloto.mov"), /somente fotos/);
});
