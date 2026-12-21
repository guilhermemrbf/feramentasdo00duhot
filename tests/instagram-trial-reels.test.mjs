import test from "node:test";
import assert from "node:assert/strict";
import { createInstagramReelContainer } from "../src/lib/social-publishing.server.ts";

test("Reels preserve the audience across both Instagram login paths", async (t) => {
  process.env.META_GRAPH_API_VERSION = "v27.0";
  const requests = [];
  let reject = false;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    requests.push(new URLSearchParams(init.body));
    return reject ? Response.json({error:{code:100}}, {status:400}) : Response.json({id:"mock"});
  });
  const base = {instagramUserId:"123", accessToken:"fixture", caption:"Olá", publicVideoUrl:"https://example.org/a.mp4", publicCoverUrl:"https://example.org/c.jpg"};
  await createInstagramReelContainer(base);
  assert.equal(requests[0].get("share_to_feed"), "true");
  assert.equal(requests[0].has("trial_params"), false);
  for (const authMode of ["instagram_login","instagram_unified_login"]) {
    await createInstagramReelContainer({...base, authMode, reelPublishMode:"trial"});
    const body = requests.at(-1);
    assert.deepEqual(JSON.parse(body.get("trial_params")), {graduation_strategy:"MANUAL"});
    assert.equal(body.has("share_to_feed"), false);
    assert.equal(body.get("caption"), base.caption);
    assert.equal(body.get("cover_url"), base.publicCoverUrl);
  }
  reject = true;
  await assert.rejects(createInstagramReelContainer({...base,reelPublishMode:"trial"}), /HTTP 400/);
  await assert.rejects(createInstagramReelContainer({...base,reelPublishMode:"typo"}), /Invalid Reel/);
  assert.equal(requests.length,4);
  assert.ok(requests.at(-1).has("trial_params"));
});
