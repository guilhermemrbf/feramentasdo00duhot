import assert from "node:assert/strict";
import test from "node:test";
import {
  accessLinkIssue,
  clearFailedAccessCallback,
  isRecoveryPasswordValid,
  readAccessCallback,
} from "../src/components/access/access-callback.ts";

const page = (path) => new URL(path, "https://mousefy.invalid");

test("a callback whose PKCE code the SDK could not consume explains the same-browser requirement", () => {
  const url = page("/?code=test&sb_flow_id=local");
  assert.equal(accessLinkIssue(readAccessCallback(url), url, null), "browser");
  assert.equal(
    accessLinkIssue(readAccessCallback(url), url, { name: "AuthPKCECodeVerifierMissingError" }),
    "browser",
  );
});

test("expired links get a fresh-link prompt for query, fragment, and exchange errors", () => {
  for (const returnUrl of [
    "/?error=access_denied&error_code=otp_expired",
    "/#error=access_denied&error_code=otp_expired",
  ]) {
    const url = page(returnUrl);
    assert.equal(accessLinkIssue(readAccessCallback(url), url, null), "expired");
  }
  const url = page("/?code=test");
  assert.equal(
    accessLinkIssue(readAccessCallback(url), url, { code: "flow_state_expired" }),
    "expired",
  );
  assert.equal(
    accessLinkIssue(readAccessCallback(url), url, { name: "AuthRetryableFetchError" }),
    "failed",
  );
});

test("normal OAuth keeps the SDK's handling on success and denial", () => {
  const url = page("/?code=test&sb_flow_id=local");
  assert.equal(accessLinkIssue(readAccessCallback(url), page("/"), null), null);
  assert.equal(readAccessCallback(page("/?error=access_denied")), null);
  assert.equal(readAccessCallback(page("/convite?code=test")), null);
});

test("failed callback cleanup preserves unrelated query and anchors", () => {
  assert.equal(
    clearFailedAccessCallback(page("/?code=test&sb_flow_id=local&origem=email#acesso")).href,
    page("/?origem=email#acesso").href,
  );
  assert.equal(
    clearFailedAccessCallback(page("/#type=recovery&access_token=test&refresh_token=test")).href,
    page("/").href,
  );
});

test("new password and confirmation enforce the 8–72 character bounds", () => {
  for (const length of [7, 8, 72, 73]) {
    const password = "x".repeat(length);
    assert.equal(isRecoveryPasswordValid(password, password), length >= 8 && length <= 72);
    assert.equal(isRecoveryPasswordValid(password, "different"), false);
  }
});
