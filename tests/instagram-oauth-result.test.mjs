import test from "node:test";
import assert from "node:assert/strict";
import { instagramOAuthResult } from "../src/lib/instagram-oauth-result.ts";

test("OAuth result notifies the original tab through a nonce-bound script without an app session", async () => {
  const result = instagramOAuthResult("connected");
  const html = await result.text();
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("location"), null);
  assert.match(html, /conectada/);
  assert.match(html, /aba original/);
  assert.match(html, /href="\/automacao-instagram\?tab=contas">Voltar ao Mousefy/);
  assert.doesNotMatch(html, /Google/);
  const nonce = html.match(/<script nonce="([\da-f-]+)">/)[1];
  assert.match(result.headers.get("content-security-policy"), /default-src 'none'/);
  assert.ok(
    result.headers.get("content-security-policy").includes("script-src 'nonce-" + nonce + "'"),
  );
  assert.equal(result.headers.get("cache-control"), "no-store");
  assert.match(html, /BroadcastChannel/);
  assert.match(html, /type: 'oauth-result', id, success: true/);
  assert.match(html, /data\.id === id/);
  assert.match(html, /window.close\(\)/);
  assert.ok(!(await instagramOAuthResult("connected").text()).includes('nonce="' + nonce + '"'));
});

test("OAuth empty shared accounts exposes the Meta asset recovery without closing its popup", async () => {
  const html = await instagramOAuthResult("connection_failed", "unified_accounts_empty").text();
  assert.match(html, /Adicionar conta na Meta/);
  assert.match(html, /business\.facebook\.com\/latest\/settings\/instagram-accounts/);
  assert.match(html, /recovery: "meta_asset_setup"/);
  assert.match(html, /!"meta_asset_setup" && data\?\.type === 'ack'/);
});

test("OAuth failure and missing insights explain recovery without reflecting provider inputs", async () => {
  const result = await instagramOAuthResult("connection_failed", "state_validation").text();
  assert.match(result, /expirou/);
  assert.match(result, /Conectar Instagram/);
  assert.match(result, /success: false/);
  assert.match(result, /instagram_reason=state_validation">Voltar ao Mousefy/);
  const warning = await instagramOAuthResult("insights_not_granted").text();
  assert.match(warning, /conectada/);
  assert.match(warning, /m.tricas/);
  const malicious = await instagramOAuthResult(
    "</script><script>alert(1)",
    "<img onerror=evil()>",
  ).text();
  assert.doesNotMatch(malicious, /alert\(1\)|onerror|evil\(\)/);
  assert.equal((malicious.match(/<script /g) ?? []).length, 1);
  const scoped = await instagramOAuthResult("connected", undefined, {
    workspaceId: "00000000-0000-4000-8000-000000000001",
    instagramAccountIds: ["123", "</script><script>alert(1)</script>"],
  }).text();
  assert.match(scoped, /instagramAccountIds.*123/);
  assert.doesNotMatch(scoped, /alert\(1\)/);
});

test("callback identifies the originating tab without echoing provider inputs", async () => {
  const attempt = "x".repeat(22);
  for (const result of ["connected", "connection_failed"]) {
    const html = await instagramOAuthResult(result, undefined, undefined, attempt).text();
    assert.ok(html.includes('attemptId: "' + attempt + '"'));
  }
  const invalid = await instagramOAuthResult("connected", undefined, undefined, "<script>unsafe").text();
  assert.ok(!invalid.includes("<script>unsafe"));
});
