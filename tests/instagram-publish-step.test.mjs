import assert from "node:assert/strict";
import { test } from "node:test";
import { runInstagramPublishStep } from "../src/lib/instagram-publish-step.ts";

function harness(overrides = {}) {
  const events = [];
  return {
    events,
    deps: {
      createContainer: async () => {
        events.push("create");
        return "container";
      },
      readStatus: async (id) => {
        events.push(`read:${id}`);
        return "FINISHED";
      },
      publish: async (id) => {
        events.push(`publish:${id}`);
        return { mediaId: "media" };
      },
      checkpoint: async (value) => {
        events.push(value);
      },
      ...overrides,
    },
  };
}
const waiting = { publish_phase: "waiting", meta_container_id: "container" };

test("container creation persists before returning, without publishing", async () => {
  const { deps, events } = harness();
  assert.equal(
    await runInstagramPublishStep({ publish_phase: "create", meta_container_id: null }, deps),
    "waiting",
  );
  assert.deepEqual(events, ["create", { outcome: "waiting", containerId: "container" }]);
});

test("resumption uses existing container and commits the marker before publishing", async () => {
  const { deps, events } = harness();
  assert.equal(await runInstagramPublishStep(waiting, deps), "published");
  assert.deepEqual(events, [
    "read:container",
    { outcome: "publishing", containerId: "container" },
    "publish:container",
    { outcome: "published", containerId: "container", mediaId: "media" },
  ]);
});

test("unfinished container is deferred without polling or creating another", async () => {
  const { deps, events } = harness({ readStatus: async () => "IN_PROGRESS" });
  assert.equal(await runInstagramPublishStep(waiting, deps), "waiting");
  assert.deepEqual(events, [{ outcome: "waiting", containerId: "container" }]);
});

test("lost checkpoint acknowledgement prevents publication", async () => {
  const { deps, events } = harness({
    checkpoint: async () => {
      throw new Error("database offline");
    },
  });
  await assert.rejects(runInstagramPublishStep(waiting, deps), /database offline/);
  assert.deepEqual(events, ["read:container"]);
});

test("ambiguous publish result requires review and is never retried", async () => {
  let attempts = 0;
  const { deps, events } = harness({
    publish: async () => {
      attempts++;
      throw new Error("connection lost");
    },
  });
  assert.equal(await runInstagramPublishStep(waiting, deps), "needs_review");
  assert.equal(attempts, 1);
  assert.equal(events.at(-1).outcome, "needs_review");
  events.length = 0;
  await runInstagramPublishStep({ ...waiting, publish_phase: "publishing" }, deps);
  assert.equal(attempts, 1);
  assert.deepEqual(events, [{ outcome: "needs_review", errorCode: "publish_interrupted" }]);
});

test("lost final database response does not overwrite a potentially committed success", async () => {
  const checkpoints = [];
  const { deps } = harness({
    checkpoint: async (value) => {
      checkpoints.push(value.outcome);
      if (value.outcome === "published") throw new Error("lost acknowledgement");
    },
  });
  await assert.rejects(runInstagramPublishStep(waiting, deps), /lost acknowledgement/);
  assert.deepEqual(checkpoints, ["publishing", "published"]);
});

test("already published containers are not submitted again", async () => {
  const { deps, events } = harness({ readStatus: async () => "PUBLISHED" });
  assert.equal(await runInstagramPublishStep(waiting, deps), "needs_review");
  assert.deepEqual(events, [{ outcome: "needs_review", errorCode: "container_already_published" }]);
});

test("expired and unknown containers fail before any publication", async () => {
  for (const status of ["EXPIRED", "ERROR", "UNKNOWN"]) {
    const { deps, events } = harness({ readStatus: async () => status });
    assert.equal(await runInstagramPublishStep(waiting, deps), "failed");
    assert.deepEqual(events, [{ outcome: "failed", errorCode: "preparation_failed" }]);
  }
});

test("Meta 403 code 4 repeats only status checks, bounded, never the publish request", async () => {
  const {InstagramRequestError} = await import("../src/lib/social-publishing.server.ts");
  const limited = async () => {throw new InstagramRequestError(403,4,0)};
  const {deps,events} = harness({readStatus:limited});
  const item={...waiting,attempt_count:2};
  for (let n=1;n<=2;n++) {
    assert.equal(await runInstagramPublishStep(item,deps),"waiting");
    item.last_error_code=events.at(-1).errorCode;
    assert.equal(item.last_error_code,"limit_retry_"+n+"_meta_403_4_0");
  }
  assert.equal(await runInstagramPublishStep(item,deps),"failed");
  assert.equal(events.at(-1).errorCode,"meta_403_4_0");
  assert.equal(await runInstagramPublishStep({...waiting,attempt_count:2},harness({publish:limited}).deps),"needs_review");
});

test("the retry-aware database receives the actual Meta failure before any publish", async () => {
  const { InstagramRequestError } = await import("../src/lib/social-publishing.server.ts");
  const limited = async () => { throw new InstagramRequestError(403, 4, 0); };
  const create = { publish_phase: "create", meta_container_id: null, publish_retry_count: 0 };
  const poll = { ...waiting, attempt_count: 2, publish_retry_count: 1 };
  for (const [post, operation] of [[create, "createContainer"], [poll, "readStatus"]]) {
    const { deps, events } = harness({ [operation]: limited });
    assert.equal(await runInstagramPublishStep(post, deps), "failed");
    assert.deepEqual(events, [{ outcome: "failed", errorCode: "meta_403_4_0" }]);
  }
  const { deps, events } = harness({ publish: limited });
  assert.equal(await runInstagramPublishStep(poll, deps), "needs_review");
  assert.deepEqual(events.at(-1), { outcome: "needs_review", errorCode: "meta_403_4_0" });
});
