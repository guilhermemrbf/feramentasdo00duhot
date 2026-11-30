import test from "node:test";
import assert from "node:assert/strict";
import { metaHubContext } from "../src/lib/tracking/meta-hub-navigation.ts";

test("campanhas, conjuntos e anúncios mantêm a hierarquia na URL", () => {
  const input = { account: "act_10", days: 7, campaign: "20", adset: "30" };
  assert.deepEqual(metaHubContext("campaigns", input), { account: "act_10", days: 7 });
  assert.deepEqual(metaHubContext("adsets", input), { account: "act_10", days: 7, campaign: "20" });
  assert.deepEqual(metaHubContext("ads", input), input);
  assert.deepEqual(metaHubContext("accounts", input), {});
  assert.deepEqual(metaHubContext("ads", { ...input, adset: undefined }), {
    account: "act_10",
    days: 7,
    campaign: "20",
  });
  assert.deepEqual(metaHubContext("ads", { ...input, account: "bad" }), { days: 7 });
});
