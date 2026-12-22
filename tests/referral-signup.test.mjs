import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  beginReferralSignup,
  bindEmailReferral,
  captureReferral,
  clearReferralVisit,
  prepareGoogleReferral,
  takeSignupReferral,
} from "../src/lib/referral-signup.ts";

const epoch = Date.parse("2026-12-22T12:00:00Z");
const firstCode = "0123456789abcdef".repeat(2);
const secondCode = "fedcba9876543210".repeat(2);

function storage() {
  const data = new Map();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
}

function landing(code, path = "/") {
  return new URL(`https://mousefy.example${path}?ref=${code}`);
}

function account(provider, id, createdAt = epoch + 100) {
  return { id, created_at: new Date(createdAt).toISOString(), app_metadata: { provider } };
}

beforeEach(() => {
  globalThis.window = { localStorage: storage(), sessionStorage: storage() };
});

test("captures the first valid code at the landing and expires it after 24 hours", () => {
  captureReferral(landing(firstCode.toUpperCase()), epoch);
  captureReferral(landing(firstCode + "%0A"), epoch);
  captureReferral(landing(firstCode, "/convite"), epoch);
  assert.equal(beginReferralSignup(epoch), null);
  captureReferral(landing(firstCode), epoch);
  captureReferral(landing(secondCode), epoch + 1);
  assert.equal(beginReferralSignup(epoch + 2).code, firstCode);
  assert.equal(beginReferralSignup(epoch + 24 * 60 * 60 * 1000), null);
  captureReferral(landing(secondCode), epoch);
  clearReferralVisit();
  assert.equal(beginReferralSignup(epoch), null);
});

test("Google only has a referral after starting the Google signup and consumes it once", () => {
  captureReferral(landing(firstCode), epoch);
  const googleUser = account("google", "new-google-user");
  assert.equal(takeSignupReferral("google", googleUser, epoch + 200), null);
  prepareGoogleReferral(beginReferralSignup(epoch));
  assert.equal(takeSignupReferral("google", googleUser, epoch + 200), firstCode);
  assert.equal(takeSignupReferral("google", googleUser, epoch + 201), null);
});

test("Google ignores existing accounts, other providers and expired attempts", () => {
  captureReferral(landing(firstCode), epoch);
  function prepare() {
    prepareGoogleReferral(beginReferralSignup(epoch));
  }
  prepare();
  assert.equal(takeSignupReferral("google", account("google", "existing", epoch - 1), epoch), null);
  prepare();
  assert.equal(takeSignupReferral("google", account("apple", "other-provider"), epoch + 200), null);
  prepare();
  assert.equal(takeSignupReferral("google", account("google", "expired"), epoch + 1_800_000), null);
});

test("email confirmation in another tab only uses the new signup's matching account ID", () => {
  captureReferral(landing(firstCode), epoch);
  bindEmailReferral(beginReferralSignup(epoch), "new-email-user");
  globalThis.window.sessionStorage = storage();
  assert.equal(takeSignupReferral("email", account("email", "different-user"), epoch + 200), null);
  const emailUser = account("email", "new-email-user");
  assert.equal(takeSignupReferral("email", emailUser, epoch + 200), firstCode);
  assert.equal(takeSignupReferral("email", emailUser, epoch + 201), null);
});

test("a browser that blocks storage can still continue through the access form", () => {
  Object.defineProperty(globalThis.window, "sessionStorage", {
    get() {
      throw new Error("storage blocked");
    },
  });
  captureReferral(landing(firstCode), epoch);
  assert.equal(beginReferralSignup(epoch), null);
  prepareGoogleReferral(null);
  clearReferralVisit();
});
