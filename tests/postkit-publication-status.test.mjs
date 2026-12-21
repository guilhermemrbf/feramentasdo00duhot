import assert from "node:assert/strict";
import test from "node:test";
import {
  isInstagramPublicationConfirmed,
  upcomingInstagramStatus,
} from "../src/lib/postkit-publication-status.ts";

test("an automatic publication is only confirmed with the Instagram media ID and publication time", () => {
  const saved = { status: "published", meta_media_id: "123", published_at: "2026-12-02T16:17:14Z" };
  assert.equal(isInstagramPublicationConfirmed(saved), true);
  assert.equal(isInstagramPublicationConfirmed({ ...saved, status: "scheduled" }), false);
  assert.equal(isInstagramPublicationConfirmed({ ...saved, meta_media_id: null }), false);
  assert.equal(isInstagramPublicationConfirmed({ ...saved, published_at: null }), false);
});

test("the queue distinguishes future, late and processing items", () => {
  const now = Date.parse("2026-12-02T16:16:00Z");
  assert.equal(upcomingInstagramStatus("2026-12-02T16:17:00Z", false, now), "Agendado");
  assert.equal(upcomingInstagramStatus("2026-12-02T16:15:00Z", false, now), "Em atraso");
  assert.equal(upcomingInstagramStatus("2026-12-02T16:15:00Z", true, now), "Em processamento");
});

test("dashboard queue filters connected accounts before limiting upcoming posts and confirmations", async () => {
  const { registerHooks } = await import("node:module");
  const now = Date.now();
  const past = new Date(now - 60_000).toISOString();
  const upcoming = new Date(now + 60_000).toISOString();
  const published = {
    id: "published",
    content_type: "story",
    status: "published",
    published_at: past,
    meta_media_id: "123",
  };
  const posts = [
    { id: "story", content_type: "story", status: "scheduled", scheduled_at: upcoming },
    { id: "reel", content_type: "reel", status: "processing", scheduled_at: past },
    published,
    { ...published, id: "unconfirmed", meta_media_id: null },
    { ...published, id: "old", published_at: new Date(now - 8 * 86400_000).toISOString() },
    { ...published, id: "other", workspace_id: "other-workspace" },
    { ...published, id: "disconnected-confirmed", instagram_account_id: "disconnected" },
    {
      id: "disconnected-scheduled",
      content_type: "story",
      status: "scheduled",
      scheduled_at: past,
      instagram_account_id: "disconnected",
    },
  ].map((row) => ({ workspace_id: "workspace", instagram_account_id: "connected", ...row }));
  const reminders = ["connected", "disconnected"].map((instagram_account_id) => ({
    workspace_id: "workspace",
    state: "pending",
    id: "reminder-" + instagram_account_id,
    instagram_account_id,
  }));
  const clientSource = `
    const tables = ${JSON.stringify({ posts, instagram_story_reminders: reminders })};
    export const supabase = {
      from(table) {
        let data = tables[table];
        let head = false;
        let limit = Infinity;
        return {
          select(_, options) { head = options?.head; return this; },
          eq(key, value) { data = data.filter(row => row[key] === value); return this; },
          in(key, values) { data = data.filter(row => values.includes(row[key])); return this; },
          gte(key, value) { data = data.filter(row => row[key] >= value); return this; },
          not(key, _, value) { data = data.filter(row => row[key] !== value); return this; },
          order(key, options) {
            if (key !== "id") data.sort((a, b) => a[key].localeCompare(b[key]) * (options?.ascending === false ? -1 : 1));
            return this;
          },
          limit(value) { limit = value; return this; },
          then(resolve) { resolve({ data: head ? null : data.slice(0, limit), count: data.length, error: null }); },
        };
      },
    };
  `;
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === "@/integrations/supabase/client") {
        return {
          url: "data:text/javascript," + encodeURIComponent(clientSource),
          shortCircuit: true,
        };
      }
      if (specifier === "@/lib/postkit-publication-status") {
        return {
          url: new URL("../src/lib/postkit-publication-status.ts", import.meta.url).href,
          shortCircuit: true,
        };
      }
      return next(specifier, context);
    },
  });
  try {
    const { readPostkitQueue } = await import("../src/lib/postkit-dashboard-data.ts");
    const queue = await readPostkitQueue("workspace", ["connected"]);
    assert.deepEqual(
      queue.upcoming.map(({ key, kind }) => [key, kind]),
      [
        ["reel", "Reel"],
        ["story", "Story"],
      ],
    );
    assert.deepEqual(
      queue.recentlyPublished.map(({ key }) => key),
      ["published"],
    );
    assert.equal(queue.queued, 2);
    assert.equal(queue.reminderCount, 1);
    const stories = await readPostkitQueue("workspace", ["connected"], 1, "story");
    assert.deepEqual(stories.upcoming.map(({ key }) => key), ["story"]);
    assert.deepEqual(stories.recentlyPublished.map(({ key }) => key), ["published"]);
    const reels = await readPostkitQueue("workspace", ["connected"], 5, "reel");
    assert.deepEqual(reels.upcoming.map(({ key }) => key), ["reel"]);
    assert.deepEqual(reels.recentlyPublished, []);
    const empty = await readPostkitQueue("workspace", [], 5, "story");
    assert.equal(empty.queued, 0);
    assert.deepEqual(empty.upcoming, []);
    assert.deepEqual(empty.recentlyPublished, []);
  } finally {
    hooks.deregister();
  }
});
