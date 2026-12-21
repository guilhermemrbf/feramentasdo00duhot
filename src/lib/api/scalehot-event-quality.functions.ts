import type { SupabaseClient } from "@supabase/supabase-js";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requirePlatformAccess } from "@/integrations/supabase/platform-middleware";
import type { MetaQualityCoverage } from "@/lib/meta-ads/event-quality";

export type ScaleHotEventQuality = {
  pixels: { id: string; label: string; dataset_id: string }[];
  events: {
    id: string;
    pixel: string;
    dataset_id: string;
    occurred_at: string;
    amount: number;
    state: "sent" | "test_sent" | "failed" | "pending" | "refunded" | "unavailable";
    covered: number | null;
  }[];
  sample: number;
  coverage: MetaQualityCoverage;
};

const date = z.string().date();
const range = z.object({ since: date, until: date }).refine(({ since, until }) => {
  const days = (Date.parse(until) - Date.parse(since)) / 86_400_000;
  return days >= 0 && days <= 92;
});

async function campaignIds(user: string, account: string) {
  const { metaHubRows } = await import("@/lib/tracking/meta-oauth.server");
  const ids = new Set<string>();
  let after: string | undefined;
  for (let page = 0; page < 20; page++) {
    const result = await metaHubRows(user, { account, kind: "campaigns", days: 7, after });
    for (const { id } of result.rows) ids.add(id);
    if (!result.next) return [...ids];
    after = result.next;
  }
  throw new Error("O volume de campanhas desta conta excede o limite da consulta.");
}

export const readScaleHotEventQuality = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(
    z.object({
      range,
      account: z
        .union([z.literal("without-campaign"), z.string().regex(/^act_[0-9]{1,32}$/)])
        .optional(),
      pixel: z.string().uuid().optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    const db = context.supabase as unknown as SupabaseClient;
    const withoutCampaign = data.account === "without-campaign";
    const campaigns =
      data.account && !withoutCampaign ? await campaignIds(context.userId, data.account) : null;
    const response = await db.rpc("scalehot_meta_event_quality", {
      p_since: data.range.since,
      p_until: data.range.until,
      p_pixel: data.pixel ?? null,
      p_campaigns: campaigns,
      p_without_campaign: withoutCampaign,
    });
    const report = response.data as ScaleHotEventQuality | null;
    if (response.error || !report || !Array.isArray(report.pixels) ||
        !Array.isArray(report.events) || (report.sample > 0 && !report.coverage)) {
      throw new Error("Relatório de eventos indisponível.");
    }
    return report;
  });
