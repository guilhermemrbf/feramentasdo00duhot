import assert from "node:assert/strict";
import test from "node:test";
import { readConnectAgendaCache } from "../src/lib/connect-agenda-cache.ts";
import { mousefyConnectAgendaKey } from "../src/lib/mousefy-connect-extension.ts";

test("Connect agenda is isolated by actor, workspace and active account, rejecting invalid or duplicate entries", () => {
  const storage = new Map();
  const previousStorage = globalThis.localStorage;
  globalThis.localStorage = { getItem: (key) => storage.get(key) ?? null };
  try {
    const account = { id: "account-a", username: "active-a" };
    const other = { id: "account-b", username: "active-b" };
    const scheduledAt = new Date(Date.now() + 86_400_000).toISOString();
    const story = { scheduledAt, mediaName: "photo.jpg" };
    const cache = {
      accountId: account.id,
      username: "previous-name",
      stories: [story, story, null, { ...story, scheduledAt: "invalid" }],
    };
    storage.set(
      mousefyConnectAgendaKey("actor-a", "workspace-a", account.id),
      JSON.stringify(cache),
    );
    storage.set(
      mousefyConnectAgendaKey("actor-a", "workspace-a", other.id),
      JSON.stringify({ accountId: other.id, stories: [] }),
    );
    const rows = readConnectAgendaCache("actor-a", "workspace-a", account);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].username, account.username);
    assert.equal(rows[0].accountId, account.id);
    assert.deepEqual(readConnectAgendaCache("actor-a", "workspace-a", other), []);
    assert.equal(readConnectAgendaCache("actor-b", "workspace-a", account), null);
    assert.equal(readConnectAgendaCache("actor-a", "workspace-b", account), null);
    storage.set(mousefyConnectAgendaKey("actor-a", "workspace-a", other.id), JSON.stringify(cache));
    assert.equal(readConnectAgendaCache("actor-a", "workspace-a", other), null);
  } finally {
    globalThis.localStorage = previousStorage;
  }
});
