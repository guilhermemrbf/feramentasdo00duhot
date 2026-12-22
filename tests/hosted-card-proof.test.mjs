import { test } from "node:test";
import assert from "node:assert/strict";
import { canStartHostedCard } from "../src/lib/hosted-card-proof.ts";
const viewer = {email:"buyer@example.invalid",confirmedAt:"2026-12-23T03:00:00Z"};
test("existing verified buyer remains eligible",()=>assert.ok(canStartHostedCard({...viewer,confirmedAt:"2026-12-20T00:00:00Z"},{})));
test("password and client-provided metadata cannot prove ownership",()=>{
  for(const amr of [undefined,[],["password"],[{method:"password"}],["recovery"],[null]]) {
    assert.equal(canStartHostedCard(viewer,{email:viewer.email,amr,user_metadata:{email_verified:true}}),false);
  }
});
test("verified session must match checkout email",()=>{
  for(const amr of [["otp"],[{method:"oauth"}],[{method:"magiclink"}]]) {
    assert.ok(canStartHostedCard(viewer,{email:viewer.email,amr}));
    assert.equal(canStartHostedCard(viewer,{email:"other@example.invalid",amr}),false);
  }
});
