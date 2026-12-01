export type MetaBillingMode = "automatic" | "prepaid" | "monthly";
type MetaBillingFields = {
  currency?: unknown;
  balance?: unknown;
  amount_spent?: unknown;
  spend_cap?: unknown;
};

function unsignedUnits(value: unknown) {
  if (typeof value !== "string" || !/^\d{1,16}$/.test(value)) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : null;
}

export function readMetaBillingSnapshot(row: MetaBillingFields) {
  const currency =
    typeof row.currency === "string" && /^[A-Z]{3}$/.test(row.currency) ? row.currency : null;
  return {
    currency,
    dueMinor: currency ? unsignedUnits(row.balance) : null,
    spentMinor: currency ? unsignedUnits(row.amount_spent) : null,
    spendCapMinor: currency ? unsignedUnits(row.spend_cap) || null : null,
  };
}

export function forecastMetaBilling({
  mode,
  dueMinor,
  manualMinor,
  dailySpendMinor,
}: {
  mode: MetaBillingMode;
  dueMinor: number | null;
  manualMinor: number | null;
  dailySpendMinor: number | null;
}) {
  const postpaid =
    mode === "automatic" && dueMinor !== null && manualMinor !== null && manualMinor > 0;
  const remainingMinor = postpaid
    ? Math.max(0, manualMinor - dueMinor)
    : mode === "prepaid"
      ? manualMinor
      : null;
  const percent = postpaid ? (dueMinor / manualMinor) * 100 : null;
  const hours =
    remainingMinor === null || !dailySpendMinor || dailySpendMinor <= 0
      ? null
      : (remainingMinor / dailySpendMinor) * 24;
  const alert =
    percent !== null
      ? ([100, 95, 85, 70].find((limit) => percent >= limit) ?? null)
      : mode === "prepaid" && hours !== null
        ? ([6, 12, 24].find((limit) => hours <= limit) ?? null)
        : null;
  return { remainingMinor, percent, hours, alert };
}
