import { createHash, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import webPush from "web-push";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { parseSaleEvent, type SalesProvider } from "./sales-events";
import { saleCostContext } from "./scalehot-costs";
import {
  mousefyNoticePayload,
  salesPushPayload,
  validPushEndpoint,
  type MousefyNotice,
} from "./sales-push";

export const salesService = supabaseAdmin as unknown as SupabaseClient;
export const hashSalesKey = (value: string) => createHash("sha256").update(value).digest("hex");

export function salesKeyMatches(value: string | null, digest: string) {
  return Boolean(
    value &&
    /^[a-f0-9]{64}$/.test(digest) &&
    timingSafeEqual(Buffer.from(hashSalesKey(value), "hex"), Buffer.from(digest, "hex")),
  );
}

export async function salesPushConfig() {
  const { data } = await salesService.rpc("platform_push_credentials");
  if (data?.publicKey && data?.privateKey && data?.subject) {
    return {
      publicKey: String(data.publicKey),
      privateKey: String(data.privateKey),
      subject: String(data.subject),
    };
  }
  const publicKey = process.env.SALES_PUSH_PUBLIC_KEY?.trim();
  const privateKey = process.env.SALES_PUSH_PRIVATE_KEY?.trim();
  const subject = process.env.SALES_PUSH_SUBJECT?.trim();
  return publicKey &&
    /^[A-Za-z0-9_-]{87}$/.test(publicKey) &&
    privateKey &&
    /^[A-Za-z0-9_-]{43}$/.test(privateKey) &&
    subject &&
    (/^mailto:[^\s@]+@[^\s@]+$/.test(subject) || /^https:\/\/[^\s]+$/.test(subject))
    ? { publicKey, privateKey, subject }
    : null;
}

export async function prepareSalesPush(userId: string) {
  if (await salesPushConfig()) return;
  const { data, error } = await salesService.rpc("platform_push_initialize", {
    p_actor: userId,
    p_credentials: {
      ...webPush.generateVAPIDKeys(),
      subject: "https://mausehot.vercel.app",
    },
  });
  if (error || data !== true) throw new Error("Não foi possível preparar as notificações.");
}

type PushDevice = { endpoint: string; public_key: string; auth_key: string };
type PushJob = PushDevice & { job_id: string; lease: string; sale_id: string };

export async function deliverSalesPush(device: PushDevice, saleId?: string) {
  const vapidDetails = await salesPushConfig();
  if (!vapidDetails) return "retry";
  if (!saleId) return deliverPush(device, salesPushPayload(), vapidDetails);

  // The claimed job references an approved ledger event. Never read amounts from a new webhook or fabricate them.
  const { data: sale, error } = await salesService
    .from("sales_events")
    .select("user_id,amount_cents,net_cents,product_name")
    .eq("id", saleId)
    .eq("kind", "approved")
    .maybeSingle();
  if (error) return "retry";
  if (!sale) return "failed";
  // Read the owner preference server-side; do not expose an amount if preferences cannot be loaded.
  const { data: owner, error: ownerError } = await salesService.auth.admin.getUserById(
    sale.user_id,
  );
  if (ownerError || !owner.user) return "retry";
  return deliverPush(
    device,
    salesPushPayload(saleId, sale, owner.user.user_metadata),
    vapidDetails,
    saleId,
  );
}

async function deliverPush(
  device: PushDevice,
  payload: ReturnType<typeof salesPushPayload>,
  vapidDetails: NonNullable<Awaited<ReturnType<typeof salesPushConfig>>>,
  eventId?: string,
) {
  if (!validPushEndpoint(device.endpoint)) return "expired";
  const topic = eventId?.replaceAll("-", "");
  try {
    const request = webPush.generateRequestDetails(
      { endpoint: device.endpoint, keys: { p256dh: device.public_key, auth: device.auth_key } },
      JSON.stringify(payload),
      { vapidDetails, TTL: 3600, urgency: "high", topic },
    );
    const response = await fetch(request.endpoint, {
      method: "POST",
      headers: request.headers,
      body: request.body ? new Uint8Array(request.body) : undefined,
      redirect: "error",
      signal: AbortSignal.timeout(4500),
    });
    await response.body?.cancel();
    if (response.ok) return "sent";
    if (response.status === 404 || response.status === 410) return "expired";
    if (response.status === 429 || response.status >= 500) return "retry";
    return "failed";
  } catch {
    return "retry";
  }
}

export async function processSalesPush(event?: string) {
  if (!(await salesPushConfig())) return 0;
  const { data, error } = await salesService.rpc("sales_claim_push", { p_event: event ?? null });
  if (error) throw new Error("Não foi possível acessar a fila de notificações.");
  const jobs = data as PushJob[];
  for (let offset = 0; offset < jobs.length; offset += 5) {
    await Promise.all(
      jobs.slice(offset, offset + 5).map(async (job) => {
        const delivery = await deliverSalesPush(job, job.sale_id);
        await salesService.rpc("sales_finish_push", {
          p_job: job.job_id,
          p_lease: job.lease,
          p_result: delivery,
        });
      }),
    );
  }
  return jobs.length;
}

export async function processMousefyNotices() {
  const vapid = await salesPushConfig();
  if (!vapid) return;
  const { data, error } = await salesService.rpc("mousefy_claim_notices");
  if (error) {
    if (error.code !== "PGRST202") console.warn("[Mousefy push] Fila indisponível.", error.code);
    return;
  }
  const jobs = data as (PushDevice & { id: string; lease: string; notice: MousefyNotice })[];
  for (let offset = 0; offset < jobs.length; offset += 5) {
    await Promise.all(
      jobs.slice(offset, offset + 5).map(async (job) => {
        const result = await deliverPush(
          job,
          mousefyNoticePayload(job.id, job.notice),
          vapid,
          job.id,
        );
        await salesService.rpc("mousefy_finish_notice", {
          p_id: job.id,
          p_lease: job.lease,
          p_result: result,
        });
      }),
    );
  }
}

export async function limitedJson(request: Request, maxBytes = 128 * 1024) {
  if (Number(request.headers.get("content-length")) > maxBytes) return { error: 413 } as const;
  const reader = request.body?.getReader();
  if (!reader) return { error: 400 } as const;
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.length;
      if (bytes > maxBytes) {
        await reader.cancel();
        return { error: 413 } as const;
      }
      chunks.push(part.value);
    }
    return { value: JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown };
  } catch {
    return { error: 400 } as const;
  } finally {
    reader.releaseLock();
  }
}

export function salesWebhookToken(headers: Headers) {
  const bearer = headers.get("authorization");
  return bearer === null
    ? (headers.get("x-api-token") ?? "")
    : (/^Bearer ([A-Za-z0-9_-]{43})$/i.exec(bearer)?.[1] ?? "");
}

export async function receiveSalesWebhook(request: Request, key: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(key))
    return Response.json({ error: "Invalid connection" }, { status: 401 });
  const hash = hashSalesKey(key);
  const { data: link, error } = await salesService
    .from("sales_webhook_links")
    .select("id,provider,provider_hash")
    .eq("secret_hash", hash)
    .eq("active", true)
    .maybeSingle();
  if (error) return Response.json({ error: "Unavailable" }, { status: 503 });
  if (
    !link ||
    (link.provider_hash &&
      !salesKeyMatches(request.headers.get("x-hotmart-hottok"), link.provider_hash))
  )
    return Response.json({ error: "Invalid connection" }, { status: 401 });
  const payload = await limitedJson(request);
  if (payload.error)
    return Response.json({ error: "Invalid request body" }, { status: payload.error });
  const parsed = parseSaleEvent(link.provider as SalesProvider, payload.value);
  if (parsed.result === "ignored") return Response.json({ status: "ignored" });
  if (parsed.result !== "event") return Response.json({ error: "Invalid event" }, { status: 422 });
  const { event } = parsed;
  const eventInput = {
    p_connection: link.id,
    p_hash: hash,
    p_external_id: event.externalId,
    p_kind: event.kind,
    p_amount: event.amountCents,
    p_net: event.netCents,
    p_occurred: event.occurredAt,
  };
  const { product, payment, recurring } = saleCostContext(
    link.provider as SalesProvider,
    payload.value,
  );
  const financialEvent =
    event.kind === "approved" && (product || payment || recurring !== null)
      ? await salesService.rpc("scalehot_record_cost_event", {
          ...eventInput,
          p_product_name: product,
          p_payment: payment,
          p_renewal: recurring,
        })
      : null;
  const legacyProduct =
    financialEvent?.error?.code === "PGRST202" && link.provider === "custom" && product
      ? await salesService.rpc("scalehot_record_product_event", {
          ...eventInput,
          p_product_name: product,
        })
      : null;
  const saved =
    financialEvent && financialEvent.error?.code !== "PGRST202"
      ? financialEvent
      : legacyProduct && legacyProduct.error?.code !== "PGRST202"
        ? legacyProduct
        : await salesService.rpc("sales_record_event", eventInput);
  const row = saved.data?.[0] as { event_id: string; outcome: string } | undefined;
  if (saved.error || !row) return Response.json({ error: "Unavailable" }, { status: 503 });
  if (row.outcome === "unauthorized")
    return Response.json({ error: "Invalid connection" }, { status: 401 });
  if (event.kind === "approved")
    await processSalesPush(row.event_id).catch(() =>
      console.error("[sales] push processing unavailable"),
    );
  return Response.json({ status: row.outcome }, { status: row.outcome === "recorded" ? 201 : 200 });
}
