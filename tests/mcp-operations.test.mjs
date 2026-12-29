import assert from "node:assert/strict";
import test from "node:test";
import { operationTools, runOperation } from "../src/lib/mcp-operations.server.ts";

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const grant = { sub: id(1), wid: id(2), gid: id(3), client: "mcp-client" };
const schedule = {
  requestId: id(4),
  accountId: id(5),
  assetId: id(6),
  coverAssetId: id(7),
  caption: "Legenda aprovada",
  scheduledAt: "2099-01-01T17:00:00-03:00",
  confirmed: true,
};
const call = (args, rpc) => runOperation("mousefy_schedule_reel", args, grant, rpc);

test("requires confirmed, closed schemas and rejects workspace or trial overrides", async () => {
  assert.equal(operationTools.length, 5);
  assert.ok(operationTools.every(({ inputSchema }) => inputSchema.additionalProperties === false));
  const mutations = [
    { confirmed: false },
    { workspaceId: id(9) },
    { reelPublishMode: "trial" },
    { caption: "" },
    { scheduledAt: "2099-01-01T17:00:00" },
    {
      direct: {
        keyword: "GUIA",
        openingMessage: "Material",
        deliveryText: "Seu guia",
        buttons: [],
      },
    },
  ];
  for (const mutation of mutations) {
    let called = false;
    const result = await call({ ...schedule, ...mutation }, async () => {
      called = true;
    });
    assert.equal(called, false);
    assert.equal(result.ok, false);
  }
});

test("passes trusted authorization and filters private RPC fields and errors", async () => {
  const result = await call(schedule, async (operation) => {
    assert.deepEqual(operation, {
      p_action: "mousefy_schedule_reel",
      p_args: schedule,
      p_user: grant.sub,
      p_space: grant.wid,
      p_grant: grant.gid,
      p_client: grant.client,
    });
    return { data: { postId: id(8), internal: "private" }, error: null };
  });
  assert.deepEqual(result, { ok: true, postId: id(8) });
  const denied = await call(schedule, async () => ({
    data: null,
    error: { message: "Private error" },
  }));
  assert.equal(denied.ok, false);
  assert.doesNotMatch(denied.message, /Private error/);
});
