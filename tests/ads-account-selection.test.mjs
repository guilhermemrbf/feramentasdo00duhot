import assert from "node:assert/strict";
import test from "node:test";
import { canSaveAdsAccounts } from "../src/lib/tracking/ads-account-selection.ts";

test("a seleção respeita as vagas do provedor na cota combinada", () => {
  assert.equal(canSaveAdsAccounts(["a", "b"], [], 2), true);
  assert.equal(canSaveAdsAccounts(["a", "b", "c"], [], 2), false);
  assert.equal(canSaveAdsAccounts(["a"], [], 0), false);
});

test("contas já conectadas podem ser mantidas acima da cota", () => {
  assert.equal(canSaveAdsAccounts(["a", "b"], ["a", "b"], 1), true);
  assert.equal(canSaveAdsAccounts(["a", "c"], ["a", "b"], 1), false);
  assert.equal(canSaveAdsAccounts(["c"], ["a", "b"], 1), true);
});

test("a seleção precisa ser explícita e administradores não têm cota", () => {
  assert.equal(canSaveAdsAccounts([], [], null), false);
  assert.equal(canSaveAdsAccounts(["a", "b", "c"], [], null), true);
});
