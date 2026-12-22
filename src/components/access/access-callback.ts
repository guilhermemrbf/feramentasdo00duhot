export type AccessLinkIssue = "browser" | "expired" | "failed";

const problemFields = ["error", "error_code", "error_description"];
const expiredCodes = new Set(["otp_expired", "flow_state_expired", "flow_state_not_found"]);

export function readAccessCallback(url: URL) {
  if (url.pathname !== "/") return null;
  const fragment = new URLSearchParams(url.hash.slice(1));
  const read = (name: string) => url.searchParams.get(name) ?? fragment.get(name);
  const code = Boolean(read("code"));
  const recovery = read("type") === "recovery";
  const expired = expiredCodes.has(read("error_code") ?? "");
  return code || recovery || expired ? { code, recovery, expired } : null;
}

export function accessLinkIssue(
  callback: NonNullable<ReturnType<typeof readAccessCallback>>,
  current: URL,
  error: { code?: string; name?: string } | null,
): AccessLinkIssue | null {
  if (callback.expired || (error?.code && expiredCodes.has(error.code))) return "expired";
  if (error?.name === "AuthPKCECodeVerifierMissingError") return "browser";
  if (error) return "failed";
  if (callback.code && readAccessCallback(current)?.code) return "browser";
  if (callback.recovery && !callback.code) return "failed";
  return null;
}

export function clearFailedAccessCallback(url: URL) {
  const fragment = new URLSearchParams(url.hash.slice(1));
  const fields = ["code", "sb_flow_id", ...problemFields];
  if (url.searchParams.get("type") === "recovery") url.searchParams.delete("type");
  if (fragment.get("type") === "recovery") {
    fields.push("type", "access_token", "refresh_token", "expires_at", "expires_in", "token_type");
  }
  const containsCallbackFragment = fields.some((field) => fragment.has(field));
  for (const field of fields) {
    url.searchParams.delete(field);
    fragment.delete(field);
  }
  if (containsCallbackFragment) url.hash = fragment.toString();
  return url;
}

export const recoveryPasswordLength = { min: 8, max: 72 };

export function isRecoveryPasswordValid(password: string, confirmation: FormDataEntryValue | null) {
  return (
    password.length >= recoveryPasswordLength.min &&
    password.length <= recoveryPasswordLength.max &&
    password === confirmation
  );
}
