export function metricChange(current?: number, previous?: number) {
  if (current === undefined || previous === undefined) return null;
  if (previous === 0) return current === 0 ? 0 : null;
  return (current - previous) / Math.abs(previous);
}

export function scaleHotComparisonSeries<Key extends string>(
  keys: Key[],
  current: Partial<Record<Key, number>>,
  previous: Partial<Record<Key, number>>,
) {
  return (
    [
      ["Anterior", previous],
      ["Selecionado", current],
    ] as const
  ).map(([period, values]) => ({
    ...Object.fromEntries(keys.map((key) => [key, values[key] ?? null])),
    period,
  }));
}

type MetaTotals = Partial<
  Record<
    | "reach"
    | "frequency"
    | "linkClicks"
    | "views"
    | "leads"
    | "cart"
    | "checkout"
    | "metaPurchases"
    | "metaValue",
    number
  >
>;
type Delivery = { spend: number; clicks: number; impressions: number } & MetaTotals;
type AccountReport = {
  provider: string;
  currency: string;
  timezone: string;
  totals: Delivery | null;
  metaTaxCents: number;
};

export function sumAdTotals(rows?: AccountReport[]) {
  if (!rows?.length) return;
  const meta = rows.filter((r) => r.provider === "meta");
  // Only add values actually returned by every selected Meta account. Reach overlaps across accounts.
  const sum = (group: AccountReport[], key: keyof Delivery, money = false) => {
    if (!group.length) return;
    let total = 0;
    for (const row of group) {
      const value = row.totals?.[key];
      if (value === undefined || !Number.isFinite(value) || (money && row.currency !== "BRL"))
        return;
      total += money ? Math.round(value * 100) : value;
    }
    return total;
  };
  const metaSpend = sum(meta, "spend", true);
  const metaValue = sum(meta, "metaValue", true);
  const spend = sum(rows, "spend", true);
  return {
    spend,
    impressions: sum(rows, "impressions"),
    clicks: sum(rows, "clicks"),
    metaTaxCents:
      metaSpend === undefined ? undefined : meta.reduce((s, r) => s + r.metaTaxCents, 0),
    metaSpend,
    metaValue,
    metaPurchases: sum(meta, "metaPurchases"),
    metaRoas: metaSpend && metaValue !== undefined ? metaValue / metaSpend : undefined,
    reach: meta.length === 1 ? meta[0].totals?.reach : undefined,
    frequency: meta.length === 1 ? meta[0].totals?.frequency : undefined,
    linkClicks: sum(meta, "linkClicks"),
    views: sum(meta, "views"),
    cart: sum(meta, "cart"),
    checkout: sum(meta, "checkout"),
    leads: sum(meta, "leads"),
    sameCalendar: rows.every((row) => row.timezone === "America/Sao_Paulo"),
    onlyMeta: rows.length === meta.length,
    onlyGoogle: !meta.length,
  };
}
