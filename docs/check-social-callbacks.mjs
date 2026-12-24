import assert from "node:assert/strict";

// Check only configuration and rejection of unsolicited callbacks. No cookies or user data.
for (const provider of ["youtube", "tiktok"]) {
  const url = new URL("/api/social/" + provider + "/oauth/callback", "https://mousefy.online");
  const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(15000) });
  assert.equal(res.status, 303);
  const next = new URL(res.headers.get("location"), url);
  assert.equal(next.origin, url.origin);
  assert.equal(next.pathname, "/automacao-instagram");
  assert.equal(next.searchParams.get("provider"), provider);
  assert.equal(next.searchParams.get("section"), "accounts");
  assert.equal(next.searchParams.get("social_oauth"), "error");
  assert.equal(next.searchParams.get("reason"), "invalid_state", provider + " callback configuration");
  assert.match(res.headers.get("cache-control") || "", /no-store/i);
  console.log(provider, "OK");
}
