const visitKey = "mousefy.referral.visit";
const googleKey = "mousefy.referral.google";
const emailKey = "mousefy.referral.email";
const visitDuration = 24 * 60 * 60 * 1000;
const signupDuration = 30 * 60 * 1000;

type PendingReferral = {
  code: string;
  startedAt: number;
  expiresAt: number;
  userId?: string;
};
type ReferralUser = { id: string; created_at: string; app_metadata: { provider?: string } };

function isReferralCode(code: unknown): code is string {
  return typeof code === "string" && code.length === 32 && /^[a-f0-9]{32}$/.test(code);
}

function storageFor(key: string) {
  // Email confirmation can open in another tab. Only the signup's returned account ID can use it.
  return key === emailKey ? window.localStorage : window.sessionStorage;
}

function forget(key: string) {
  try {
    storageFor(key).removeItem(key);
  } catch {
    // Storage may be disabled. Access still works.
  }
}

function remember(key: string, pending: PendingReferral) {
  try {
    storageFor(key).setItem(key, JSON.stringify(pending));
  } catch {
    // Storage may be disabled. Access still works.
  }
}

function read(key: string, now = Date.now()): PendingReferral | null {
  try {
    const raw = storageFor(key).getItem(key);
    if (!raw) return null;
    const pending: PendingReferral = JSON.parse(raw);
    if (
      isReferralCode(pending?.code) &&
      Number.isFinite(pending.startedAt) &&
      Number.isFinite(pending.expiresAt) &&
      pending.expiresAt > now
    ) {
      return pending;
    }
  } catch {
    // Ignore malformed or unavailable browser storage.
  }
  forget(key);
  return null;
}

export function captureReferral(url: URL, now = Date.now()) {
  if (url.pathname !== "/") return;
  const code = url.searchParams.get("ref");
  if (isReferralCode(code) && !read(visitKey, now)) {
    remember(visitKey, { code, startedAt: now, expiresAt: now + visitDuration });
  }
}

export function clearReferralVisit() {
  forget(visitKey);
}

export function beginReferralSignup(now = Date.now()): PendingReferral | null {
  const visit = read(visitKey, now);
  if (!visit) return null;
  return { code: visit.code, startedAt: now, expiresAt: now + signupDuration };
}

export function prepareGoogleReferral(pending: PendingReferral | null) {
  if (pending) remember(googleKey, pending);
  else forget(googleKey);
}

export function bindEmailReferral(pending: PendingReferral, userId: string) {
  remember(emailKey, { ...pending, userId });
}

export function takeSignupReferral(kind: "google" | "email", user: ReferralUser, now = Date.now()) {
  const key = kind === "google" ? googleKey : emailKey;
  const pending = read(key, now);
  if (!pending || (kind === "email" && pending.userId !== user.id)) return null;
  forget(key);
  if (user.app_metadata.provider !== kind || !(Date.parse(user.created_at) >= pending.startedAt))
    return null;
  return pending.code;
}
