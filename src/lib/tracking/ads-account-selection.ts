type AdAccountSummary = { id: string; name: string; currency: string };

export type AdsAccountSelection = {
  id: string;
  accounts: AdAccountSummary[];
  existingIds: string[];
  slots: number | null;
};

export function canSaveAdsAccounts(
  ids: readonly string[],
  existingIds: readonly string[],
  slots: number | null,
) {
  if (ids.length === 0) return false;
  return slots === null || ids.length <= slots || ids.every((id) => existingIds.includes(id));
}
