import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requirePlatformAccess } from "@/integrations/supabase/platform-middleware";
import { trackingOrigin } from "@/lib/tracking/attribution";

export type TrackingOverview = {
  approved: number;
  attributed: number;
  unattributed: number;
  gross_cents: number;
  gross_attributed_cents: number;
  reversed_attributed_cents: number;
  series: {
    day: string;
    gross_attributed_cents: number;
    gross_unattributed_cents: number;
    attributed: number;
  }[];
  campaigns: {
    source: string | null;
    medium: string | null;
    campaign: string | null;
    campaign_id: string | null;
    ad_id: string | null;
    sales: number;
    gross_cents: number;
    reversed_cents: number;
  }[];
  sources: {
    id: string;
    origin: string;
    label: string;
    gateway_active: boolean;
    active: boolean;
    last_click_at: string | null;
  }[];
};

export const trackingOverview = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(
    z.object({
      days: z.union([z.literal(7), z.literal(14), z.literal(30)]),
      breakdown: z.enum(["campaign", "ad"]),
    }),
  )
  .handler(async ({ context, data }) => {
    const db = context.supabase as unknown as SupabaseClient;
    const result = await db.rpc("sales_tracking_report", {
      p_days: data.days,
      p_breakdown: data.breakdown,
    });
    const report = result.data as unknown as TrackingOverview | null;
    if (result.error || !report || !Array.isArray(report.series) ||
        !Array.isArray(report.campaigns) || !Array.isArray(report.sources) ||
        !report.series.every((row) => typeof row?.day === "string")) {
      throw new Error("Não foi possível carregar o rastreamento.");
    }
    return report;
  });

export const createTrackingSource = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(z.object({ gateway: z.string().uuid(), origin: z.string().trim().max(255) }))
  .handler(async ({ context, data }) => {
    const origin = trackingOrigin(data.origin);
    if (!origin) throw new Error("Informe apenas o domínio HTTPS, sem o caminho da página.");
    const base = new URL(process.env.APP_BASE_URL ?? "http://127.0.0.1:5173");
    if (base.protocol !== "https:" && process.env.VERCEL === "1") {
      throw new Error("O domínio HTTPS do Mousefy precisa estar configurado.");
    }
    const [{ hashSalesKey, salesService }, { randomBytes }] = await Promise.all([
      import("@/lib/sales.server"),
      import("node:crypto"),
    ]);
    const gateway = await salesService
      .from("sales_webhook_links")
      .select("id")
      .eq("id", data.gateway)
      .eq("user_id", context.userId)
      .eq("active", true)
      .maybeSingle();
    if (gateway.error || !gateway.data) throw new Error("Selecione um gateway ativo da sua conta.");

    const key = randomBytes(32).toString("base64url");
    const source = await salesService
      .from("sales_tracking_sources")
      .insert({
        user_id: context.userId,
        link_id: data.gateway,
        origin,
        secret_hash: hashSalesKey(key),
      })
      .select("id")
      .single();
    if (source.error?.code === "23505")
      throw new Error("Este domínio já está ativo para o gateway escolhido.");
    if (source.error || !source.data) throw new Error("Não foi possível configurar este domínio.");
    return {
      id: source.data.id as string,
      key,
      endpoint: new URL("/api/vendas/tracking/" + source.data.id, base.origin).href,
    };
  });

export const disableTrackingSource = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(z.object({ id: z.string().uuid() }))
  .handler(async ({ context, data }) => {
    const { salesService } = await import("@/lib/sales.server");
    const result = await salesService
      .from("sales_tracking_sources")
      .update({ active: false })
      .eq("id", data.id)
      .eq("user_id", context.userId)
      .select("id")
      .maybeSingle();
    if (result.error || !result.data) throw new Error("Não foi possível desativar o rastreamento.");
    return true;
  });

export const getMetaAdsStatus = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .handler(async ({ context }) => {
    const { metaAdsStatus } = await import("@/lib/tracking/meta-oauth.server");
    return metaAdsStatus(context.userId);
  });

export const beginMetaAdsConnection = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(
    z
      .object({
        hub: z.boolean().optional(),
        pages: z.boolean().optional(),
        handoff: z
          .string()
          .regex(/^\d{10}\.[A-Za-z0-9_-]{43}$/)
          .optional(),
      })
      .optional(),
  )
  .handler(async ({ context, data }) => {
    const { startMetaAds } = await import("@/lib/tracking/meta-oauth.server");
    return startMetaAds(
      context.userId,
      data?.hub || Boolean(data?.handoff),
      data?.handoff,
      data?.pages,
    );
  });

export const prepareMetaAdsHandoff = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .handler(async ({ context }) => {
    const { createMetaAdsHandoff } = await import("@/lib/tracking/meta-oauth.server");
    return createMetaAdsHandoff(context.userId);
  });

const metaId = z.string().regex(/^\d{1,32}$/);
const metaAccount = z.string().regex(/^act_[0-9]{1,32}$/);

export const changeMetaHubAccounts = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(
    z.union([
      z.object({ ids: z.array(metaAccount).min(1).max(500), enabled: z.boolean() }),
      z.object({ profile: z.union([metaId, z.literal("legacy")]) }),
    ]),
  )
  .handler(async ({ context, data }) => {
    const { updateMetaHubAccounts } = await import("@/lib/tracking/meta-oauth.server");
    return updateMetaHubAccounts(context.userId, data);
  });

export const getMetaBillingMonitor = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(z.object({ account: metaAccount }))
  .handler(async ({ context, data }) => {
    const { readMetaBillingMonitor } = await import("@/lib/tracking/meta-billing-monitor.server");
    return readMetaBillingMonitor(context.userId, data.account);
  });

export const setMetaBillingMonitor = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(
    z.object({
      account: metaAccount,
      mode: z.enum(["automatic", "prepaid", "monthly"]),
      manualMinor: z.number().int().min(0).max(1_000_000_000_000_000).nullable(),
      enabled: z.boolean(),
    }),
  )
  .handler(async ({ context, data }) => {
    const { saveMetaBillingMonitor } = await import("@/lib/tracking/meta-billing-monitor.server");
    await saveMetaBillingMonitor(context.userId, data);
    return true;
  });

export const getMetaAccountBilling = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(z.object({ account: metaAccount }))
  .handler(async ({ context, data }) => {
    const { metaAccountBilling } = await import("@/lib/tracking/meta-oauth.server");
    return metaAccountBilling(context.userId, data.account);
  });

export const getMetaHubRows = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(
    z.object({
      account: metaAccount,
      kind: z.enum(["campaigns", "adsets", "ads"]),
      days: z.union([z.literal(1), z.literal(7), z.literal(30), z.literal(90)]),
      after: z.string().min(1).max(4096).optional(),
      campaignId: metaId.optional(),
      adSetId: metaId.optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    const { metaHubRows } = await import("@/lib/tracking/meta-oauth.server");
    return metaHubRows(context.userId, data);
  });

export const getMetaHubPages = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .handler(async ({ context }) => {
    const { metaHubPages } = await import("@/lib/tracking/meta-oauth.server");
    return metaHubPages(context.userId);
  });

export const confirmMetaAdsAccounts = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(
    z.object({
      id: z.string().uuid(),
      accounts: z
        .array(z.string().regex(/^act_[0-9]{1,32}$/))
        .min(1)
        .max(500),
    }),
  )
  .handler(async ({ context, data }) => {
    const { selectMetaAdsAccounts } = await import("@/lib/tracking/meta-oauth.server");
    return selectMetaAdsAccounts(context.userId, data.id, data.accounts);
  });

export const disconnectMetaAds = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .handler(async ({ context }) => {
    const { removeMetaAds } = await import("@/lib/tracking/meta-oauth.server");
    return removeMetaAds(context.userId);
  });

export const getMetaAdSpend = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(
    z.object({
      account: z.string().regex(/^act_[0-9]{1,32}$/),
      days: z.union([z.literal(7), z.literal(30)]),
    }),
  )
  .handler(async ({ context, data }) => {
    const { metaAdsReport } = await import("@/lib/tracking/meta-oauth.server");
    return metaAdsReport(context.userId, data.account, data.days);
  });
