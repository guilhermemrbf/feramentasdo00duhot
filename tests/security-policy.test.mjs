import assert from "node:assert/strict";
import { test } from "node:test";
import { allowsRequestOrigin, isPublicSupabaseKey, isSensitivePath } from "../src/lib/security-policy.ts";

test("browser RPC origins must match exactly, even for sibling domains", () => {
  const origin = "https://mausehot.vercel.app";
  assert.equal(allowsRequestOrigin(null, origin), true);
  assert.equal(allowsRequestOrigin(origin, origin), true);
  assert.equal(allowsRequestOrigin("https://other.vercel.app", origin), false);
  assert.equal(allowsRequestOrigin("null", origin), false);
});
test("only public Supabase key types can reach a production bundle", () => {
  assert.equal(isPublicSupabaseKey("sb_publishable_" + "a".repeat(32)), true);
  assert.equal(isPublicSupabaseKey("sb_secret_" + "a".repeat(32)), false);
  const token = (role) => "eyJhbGciOiJIUzI1NiJ9." + Buffer.from(JSON.stringify({role})).toString("base64url") + ".signature";
  assert.equal(isPublicSupabaseKey(token("anon")), true);
  assert.equal(isPublicSupabaseKey(token("service_role")), false);
});
test("configuration and repository paths are blocked without blocking well-known paths", () => {
  for (const path of ["/.env", "/nested/.env.production", "/.git/config", "/%2eenv", "/%252eenv", "/foo/.npmrc"])
    assert.equal(isSensitivePath(path), true, path);
  assert.equal(isSensitivePath("/.well-known/assetlinks.json"), false);
  assert.equal(isSensitivePath("/automacao-instagram"), false);
});
