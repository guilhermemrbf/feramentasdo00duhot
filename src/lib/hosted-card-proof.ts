export function canStartHostedCard(
  viewer: { email: string; confirmedAt: string },
  claims: { email?: string; amr?: unknown },
) {
  // Only confirmations predating instant signup are evidence of mailbox ownership.
  if (Date.parse(viewer.confirmedAt) < Date.parse("2026-12-22T15:00:00Z")) return true;
  if (claims.email?.trim().toLowerCase() !== viewer.email.trim().toLowerCase()) return false;
  return Array.isArray(claims.amr) && claims.amr.some((entry) =>
    ["oauth", "otp", "magiclink"].includes(typeof entry === "string" ? entry : entry?.method),
  );
}
