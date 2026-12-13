import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requirePlatformAccess } from "@/integrations/supabase/platform-middleware";
import { paymentGateways, nativeProviders } from "../payment-gateways";

const failure = "Não foi possível acessar as integrações. Tente novamente.";
export const configurePayment = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(
    z.object({
      id: z.string().uuid().optional(),
      draft: z.string().uuid().optional(),
      gateway: z.enum(nativeProviders),
      label: z.string().trim().min(1).max(80),
      secret: z.string().trim().min(16).max(512),
    }),
  )
  .handler(async ({ data, context }) => {
    const { salesService, hashSalesKey } = await import("../sales.server");
    const { randomUUID, randomBytes } = await import("node:crypto");
    const { protect, secretFingerprint } = await import("../payment-adapters.server");
    const id = data.id ?? data.draft ?? randomUUID();
    const { paymentKeys } = await import("../payment-store.server");
    const { encryptionKey, fingerprintKey } = await paymentKeys(id);
    try {
      const { error } = await salesService.rpc("payment_connect", {
        p_user: context.userId,
        p_id: id,
        p_gateway: data.gateway,
        p_label: data.label,
        p_hash: hashSalesKey(randomBytes(32).toString("hex")),
        p_cipher: protect(data.secret, [context.userId, id, data.gateway].join(":"), encryptionKey),
        p_fingerprint: secretFingerprint(data.secret, fingerprintKey),
        p_rotate: !!data.id,
      });
      if (error) throw error;
      return id;
    } catch {
      throw new Error(
        "Não foi possível salvar. Use um segredo exclusivo e confira a configuração do servidor.",
      );
    }
  });

export const paymentHealth = createServerFn({ method: "GET" })
  .middleware([requirePlatformAccess])
  .handler(async ({ context }) => {
    const { salesService: db } = await import("../sales.server");
    const url = new URL(process.env.APP_BASE_URL ?? "http://127.0.0.1:5173");
    if (url.protocol !== "https:" && (process.env.VERCEL || url.hostname !== "127.0.0.1"))
      throw new Error(failure);
    const keys = await db.rpc("payment_keys", { p_id: null });
    if (keys.error || !keys.data?.ready) throw new Error(failure);
    const links = await db
      .from("sales_webhook_links")
      .select("id,label,provider,active,last_event_at")
      .eq("user_id", context.userId)
      .in("provider", nativeProviders)
      .order("created_at", { ascending: false });
    const docs = await db.from("payment_gateway_docs").select("gateway,url");
    if (links.error || docs.error) throw new Error(failure);
    const connections = await Promise.all(
      links.data.map(async (link) => {
        const [events, logs, sales] = await Promise.all([
          db
            .from("payment_webhook_events")
            .select("id,kind,state,received_at,deliveries")
            .eq("integration_id", link.id)
            .order("received_at", { ascending: false })
            .limit(20),
          db
            .from("payment_integration_logs")
            .select("action,created_at")
            .eq("integration_id", link.id)
            .order("created_at", { ascending: false })
            .limit(5),
          db
            .from("payment_transactions")
            .select("id", { head: true, count: "exact" })
            .eq("integration_id", link.id)
            .eq("user_id", context.userId)
            .eq("payment_status", "paid"),
        ]);
        if (events.error || logs.error || sales.error) throw new Error(failure);
        return {
          id: String(link.id),
          label: String(link.label),
          provider: String(link.provider),
          active: Boolean(link.active),
          url: new URL("/api/vendas/webhook/p_" + link.id, url.origin).href,
          events: events.data as {
            id: string;
            kind: string;
            state: string;
            received_at: string;
            deliveries: number;
          }[],
          logs: logs.data as { action: string; created_at: string }[],
          count: sales.count ?? 0,
        };
      }),
    );
    return {
      configured: true,
      webhookPrefix: new URL("/api/vendas/webhook/p_", url.origin).href,
      connections,
      docs: docs.data as { gateway: string; url: string }[],
    };
  });

export const retryPayment = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(z.object({ event: z.string().uuid(), id: z.string().uuid() }))
  .handler(async ({ context, data }) => {
    const { processPayment } = await import("../payment-store.server");
    return (await processPayment(data.event, data.id, context.userId)) === "processed";
  });

export const savePaymentDocs = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(
    z.object({
      gateway: z.string().refine((id) => paymentGateways.some((g) => g.id === id)),
      url: z.string().url().max(500),
    }),
  )
  .handler(async ({ context, data }) => {
    const { salesService } = await import("../sales.server");
    const { data: access, error } = await context.supabase.rpc("platform_access_status" as never);
    const url = new URL(data.url);
    if (
      error ||
      (access as { status?: string } | null)?.status !== "admin" ||
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      throw new Error("Verifique o acesso e o endereço HTTPS.");
    const saved = await salesService
      .from("payment_gateway_docs")
      .upsert({ ...data, updated_at: new Date().toISOString() });
    if (saved.error) throw new Error(failure);
    return true;
  });
