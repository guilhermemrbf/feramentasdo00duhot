import assert from "node:assert/strict";
import test from "node:test";
import { currentStoryFileIds } from "../src/lib/api/instagram-story-library.server.ts";

test("Drive Story IDs stay scoped to current active assets, including after 1,000 historical revisions", async () => {
  const scope = { workspaceId: "workspace-a", accountId: "account-a" };
  const ids = Array.from({ length: 205 }, (_, i) => `asset-${i}`);
  const queries = [];
  const db = {
    from(table) {
      assert.equal(table, "instagram_drive_files");
      const filters = {};
      return {
        select(column) {
          assert.equal(column, "media_asset_id");
          return this;
        },
        eq(column, value) {
          filters[column] = value;
          return this;
        },
        async in(column, values) {
          assert.equal(column, "media_asset_id");
          assert.deepEqual(filters, {
            workspace_id: scope.workspaceId,
            account_id: scope.accountId,
            content_kind: "story",
            folder_id: "current-folder",
          });
          queries.push(values);
          // Only active references in the current folder are returned; old revisions are excluded.
          return {
            data: values
              .filter((id) => id !== "asset-1")
              .map((media_asset_id) => ({ media_asset_id })),
          };
        },
      };
    },
  };
  const current = await currentStoryFileIds(db, scope, "current-folder", ids);
  assert.deepEqual(
    queries.map((batch) => batch.length),
    [100, 100, 5],
  );
  assert.equal(current.size, 204);
  assert.ok(current.has("asset-204"));
  assert.ok(!current.has("asset-1"));
  assert.ok(!current.has("historical-revision-1001"));
});
