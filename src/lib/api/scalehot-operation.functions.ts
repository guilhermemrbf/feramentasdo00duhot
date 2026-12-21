import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requirePlatformAccess } from "@/integrations/supabase/platform-middleware";
import { metaTaxWindow, type FinancialRule } from "@/lib/scalehot-costs";

const date = z.string().date();
const dates = z.object({ since: date, until: date }).refine(({ since, until }) => {
  const days = (Date.parse(until) - Date.parse(since)) / 86_400_000;
  return days >= 0 && days <= 92;
});

export type ScaleHotOperation = {
  coverage?: {
    sources: number;
    metaCampaign: boolean;
    metaSales: number;
    metaGross: number;
    orders: number;
    approved: number;
    pending: number;
    pendingCents: number;
  };
  approved: number;
  gross_cents: number;
  reversed_cents: number;
  paid_sales: number;
  paid_gross_cents: number;
  net_cents: number | null;
  expense_cents: number;
  fee_cents: number;
  tax_cents: number;
  meta_tax_cents: number;
  product_cost_cents: number;
  campaigns: { id: string; name: string; sales: number; gross_cents: number }[];
  products: { name: string | null; sales: number; gross_cents: number }[];
  series: { day: string; gross_cents: number }[];
};

export const readScaleHotOperation = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(z.object({ range: dates, campaign: z.string().max(400).optional() }))
  .handler(async ({ context, data }) => {
    const db = context.supabase as unknown as SupabaseClient;
    const response = await db.rpc("scalehot_operation_report", {
      p_since: data.range.since,
      p_until: data.range.until,
      p_campaign: data.campaign ?? null,
    });
    const report = response.data as ScaleHotOperation | null;
    if (response.error || !report || !Array.isArray(report.products) ||
        !Array.isArray(report.campaigns) || !Array.isArray(report.series)) {
      throw new Error("Relatório da operação indisponível.");
    }
    const { salesService } = await import("@/lib/sales.server");
    const coverage = await salesService.rpc("scalehot_tracking_coverage", {
      p_user: context.userId,
      p_since: data.range.since,
      p_until: data.range.until,
      p_campaign: data.campaign ?? null,
    });
    return {
      ...report,
      coverage: coverage.error ? undefined : (coverage.data as ScaleHotOperation["coverage"]),
    };
  });

const adAccount = z.discriminatedUnion("provider", [
  z.object({ provider: z.literal("meta"), id: z.string().regex(/^act_[0-9]{1,32}$/) }),
  z.object({ provider: z.literal("google"), id: z.string().regex(/^\d{10}$/) }),
]);

export const readScaleHotAdAccount = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(
    z.object({
      range: dates,
      campaign: z
        .string()
        .regex(/^\d{1,32}$/)
        .optional(),
      accounts: z.array(adAccount).min(1).max(12),
    }),
  )
  .handler(async ({ context, data }) => {
    const { accounts, range, campaign } = data;
    if (
      new Set(accounts.map((a) => a.provider + ":" + a.id)).size !== accounts.length ||
      (campaign && accounts.some((a) => a.provider !== "meta"))
    )
      throw new Error("Seleção de contas inválida.");
    const metaIds = accounts.filter(({ provider }) => provider === "meta").map(({ id }) => id);
    const db = context.supabase as unknown as SupabaseClient;
    const metaRules = metaIds.length
      ? await db
          .from("scalehot_cost_rules")
          .select("account,currency,amount,effective_from,effective_to")
          .eq("kind", "meta_tax")
          .in("account", metaIds)
          .lt("effective_from", new Date(Date.parse(range.until) + 2 * 86_400_000).toISOString())
          .or(
            `effective_to.is.null,effective_to.gte.${new Date(Date.parse(range.since) - 86_400_000).toISOString()}`,
          )
      : null;
    if (metaRules?.error && metaRules.error.code !== "PGRST205") {
      throw new Error("Não foi possível consultar o imposto Meta.");
    }
    const rules = (metaRules?.data ?? []) as Pick<
      FinancialRule,
      "account" | "currency" | "amount" | "effective_from" | "effective_to"
    >[];
    const reports = await Promise.all(
      accounts.map(async (account) => {
        if (account.provider === "meta") {
          const { metaAdsReport } = await import("@/lib/tracking/meta-oauth.server");
          const report = await metaAdsReport(context.userId, account.id, range, campaign);
          const taxAmounts = await Promise.all(
            rules
              .filter(
                (rule) => rule.account === account.id && rule.currency === report.account.currency,
              )
              .map(async (rule) => {
                const window = metaTaxWindow(
                  range,
                  rule.effective_from,
                  rule.effective_to,
                  report.account.timezone,
                );
                if (!window || !rule.amount) return 0;
                const totals =
                  window.since === range.since && window.until === range.until
                    ? report.totals
                    : (await metaAdsReport(context.userId, account.id, window, campaign)).totals;
                return Math.round(((totals?.spend ?? 0) * rule.amount) / 100);
              }),
          );
          return {
            ...report,
            provider: account.provider,
            timezone: report.account.timezone,
            metaTaxCents: taxAmounts.reduce((sum, amount) => sum + amount, 0),
          };
        }
        const { googleAdsReport } = await import("@/lib/tracking/google-oauth.server");
        const report = await googleAdsReport(context.userId, account.id, range);
        return {
          ...report,
          provider: account.provider,
          timezone: report.account.timezone,
          metaTaxCents: 0,
        };
      }),
    );
    return reports.map(({ account, totals, metaTaxCents, provider, timezone }) => ({
      provider,
      timezone,
      currency: account.currency,
      totals,
      metaTaxCents,
    }));
  });
