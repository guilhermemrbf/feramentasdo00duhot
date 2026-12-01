export const metaHubPeriods = [1, 7, 30, 90] as const;
export type MetaHubPeriod = (typeof metaHubPeriods)[number];
export type MetaHubKind = "campaigns" | "adsets" | "ads";
export type MetaHubTab = MetaHubKind | "accounts" | "pages" | "billing";
export type MetaHubContext = {
  account?: string;
  days?: MetaHubPeriod;
  campaign?: string;
  adset?: string;
  name?: string;
  status?: string;
};
const id = (value: unknown): value is string =>
  typeof value === "string" && /^\d{1,32}$/.test(value);

export function metaHubContext(tab: MetaHubTab, input: Record<string, unknown>): MetaHubContext {
  if (tab === "accounts" || tab === "pages" || tab === "billing") return {};
  const days = metaHubPeriods.find((period) => period === input.days);
  const account =
    typeof input.account === "string" && /^act_\d{1,32}$/.test(input.account)
      ? input.account
      : undefined;
  return {
    ...(days && { days }),
    ...(typeof input.name === "string" &&
      input.name.trim().length > 0 &&
      input.name.length <= 160 && { name: input.name }),
    ...(typeof input.status === "string" &&
      /^[A-Z_]{1,40}$/.test(input.status) && { status: input.status }),
    ...(account && { account }),
    ...(tab !== "campaigns" && account && id(input.campaign) && { campaign: input.campaign }),
    ...(tab === "ads" && account && id(input.adset) && { adset: input.adset }),
  };
}
