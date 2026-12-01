import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  allowedPage,
  browserUserAgent,
  buildPurchase,
  decode,
  digest,
  opaqueToken,
  parseMetaClick,
  parseSyncpayTransaction,
  randomToken,
  seal,
  unseal,
  uuid,
  verifySyncpay,
  type ConversionRecord,
} from "./contract";
import { metaQualityFields } from "./event-quality";

export const metaDb = supabaseAdmin as unknown as SupabaseClient;

async function deploymentSecret(purpose: "worker" | "encryption") {
  const configured =
    purpose === "worker"
      ? process.env.SCALEHOT_META_WORKER_SECRET
      : process.env.SCALEHOT_META_ENCRYPTION_KEY;
  if (configured) return configured;
  const { data, error } = await metaDb.rpc("scalehot_pixel_runtime_secret", { p_purpose: purpose });
  return !error && typeof data === "string" ? data : "";
}

export async function encryptionKey() {
  try {
    const key = decode(await deploymentSecret("encryption"));
    if (key.length === 32) return key;
  } catch {
    // Report missing configuration without exposing the configured value.
  }
  throw new Error("Configure a chave de criptografia do módulo de traqueamento no servidor.");
}

export function scalehotOrigin() {
  const publicOrigin = process.env.APP_BASE_URL ?? "";
  const url = allowedPage(publicOrigin);
  if (!url || url.href !== url.origin + "/") {
    throw new Error("Configure a origem pública HTTPS do módulo de traqueamento no servidor.");
  }
  return url.origin;
}

export function pixelEndpoints(origin: string, id: string) {
  return {
    checkoutUrl: origin + "/api/public/meta-checkout/" + id,
    webhookUrl: origin + "/api/public/meta-syncpay/" + id,
  };
}

export async function sealCredential(
  id: string,
  purpose: "meta" | "syncpay" | "user-agent",
  value: string,
) {
  return seal(value, await encryptionKey(), id + ":" + purpose);
}

function reply(status: number, body: object) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

async function requestBytes(request: Request, limit: number) {
  if (Number(request.headers.get("content-length")) > limit || !request.body) return null;
  const reader = request.body.getReader();
  const buffer = new Uint8Array(limit);
  let length = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) return buffer.slice(0, length);
      if (length + part.value.length > limit) {
        await reader.cancel();
        return null;
      }
      buffer.set(part.value, length);
      length += part.value.length;
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

function jsonObject(bytes: Uint8Array): Record<string, unknown> | null {
  try {
    const value = JSON.parse(new TextDecoder().decode(bytes));
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

export async function receiveMetaCheckout(request: Request, id: string) {
  const key = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!uuid.test(id) || !key || !opaqueToken.test(key))
    return reply(401, { error: "unauthorized" });
  const keyHash = await digest(key);
  const { data: source, error } = await metaDb
    .from("scalehot_meta_pixels")
    .select("checkout_origin")
    .eq("id", id)
    .eq("checkout_key_hash", keyHash)
    .eq("active", true)
    .maybeSingle();
  if (error) return reply(503, { error: "unavailable" });
  if (!source) return reply(401, { error: "unauthorized" });
  const bytes = await requestBytes(request, 8192);
  if (!bytes) return reply(413, { error: "invalid_body" });
  const data = jsonObject(bytes);
  if (!data) return reply(400, { error: "invalid_json" });

  if (data.action === "click" && typeof data.landingUrl === "string") {
    const click = parseMetaClick(
      data.landingUrl,
      source.checkout_origin,
      data.advertisingConsent === true,
    );
    if (!click) return reply(422, { error: "invalid_click" });
    const clickToken = randomToken();
    const userAgent = browserUserAgent(data.clientUserAgent);
    const userAgentCiphertext = userAgent
      ? await sealCredential(id, "user-agent", userAgent).catch(() => null)
      : null;
    if (userAgent && !userAgentCiphertext) return reply(503, { error: "unavailable" });
    const stored = await metaDb.rpc("scalehot_meta_capture_web", {
      p_pixel: id,
      p_key: keyHash,
      p_hash: await digest(clickToken),
      p_campaign: click.campaign,
      p_adset: click.adset,
      p_ad: click.ad,
      p_fbc: click.fbc,
      p_user_agent: userAgentCiphertext,
    });
    if (stored.error) return reply(503, { error: "unavailable" });
    return stored.data ? reply(201, { clickToken }) : reply(401, { error: "unauthorized" });
  }

  if (
    data.action === "bind" &&
    typeof data.clickToken === "string" &&
    opaqueToken.test(data.clickToken) &&
    typeof data.referenceId === "string" &&
    uuid.test(data.referenceId) &&
    typeof data.checkoutUrl === "string"
  ) {
    const checkout = allowedPage(data.checkoutUrl, source.checkout_origin);
    const sourceUrl = checkout ? checkout.origin + checkout.pathname : "";
    if (!sourceUrl || sourceUrl.length > 2048) return reply(422, { error: "invalid_checkout_url" });
    const result = await metaDb.rpc("scalehot_meta_bind", {
      p_pixel: id,
      p_key: keyHash,
      p_hash: await digest(data.clickToken),
      p_reference: data.referenceId,
      p_url: sourceUrl,
    });
    if (result.error) return reply(503, { error: "unavailable" });
    if (result.data === "bound") return reply(200, { status: "bound" });
    if (result.data === "unauthorized") return reply(401, { error: "unauthorized" });
    return reply(result.data === "conflict" ? 409 : 422, { error: result.data });
  }
  return reply(422, { error: "invalid_request" });
}

export async function receiveMetaSyncpay(request: Request, id: string) {
  const signature = request.headers.get("x-syncpay-signature");
  if (!uuid.test(id) || !signature) return reply(401, { error: "unauthorized" });
  const { data: source, error } = await metaDb
    .from("scalehot_meta_pixels")
    .select("syncpay_secret")
    .eq("id", id)
    .eq("active", true)
    .maybeSingle();
  if (error) return reply(503, { error: "unavailable" });
  if (!source?.syncpay_secret) return reply(401, { error: "unauthorized" });
  const body = await requestBytes(request, 64 * 1024);
  if (!body) return reply(413, { error: "invalid_body" });
  try {
    const secret = await unseal(source.syncpay_secret, await encryptionKey(), id + ":syncpay");
    if (!(await verifySyncpay(signature, body, secret)))
      return reply(401, { error: "unauthorized" });
  } catch {
    return reply(503, { error: "unavailable" });
  }
  const payload = jsonObject(body);
  if (!payload) return reply(400, { error: "invalid_json" });
  const paid = parseSyncpayTransaction(payload);
  if (!paid) return reply(200, { status: "ignored" });
  const result = await metaDb.rpc("scalehot_meta_record_syncpay", {
    p_pixel: id,
    p_secret: source.syncpay_secret,
    p_reference: paid.reference,
    p_type: paid.type,
    p_amount: paid.amount,
    p_net: paid.net,
    p_at: paid.occurredAt,
  });
  if (result.error) return reply(503, { error: "unavailable" });
  if (result.data === "unauthorized") return reply(401, { error: "unauthorized" });
  return reply(200, { status: result.data });
}

type ConversionJob = Omit<ConversionRecord, "client_user_agent"> & {
  client_user_agent_ciphertext: string | null;
  lease: string;
  pixel_id: string;
  dataset_id: string;
  meta_token: string;
  test_event_code: string | null;
};

async function deliver(job: ConversionJob, version: string, key: Uint8Array<ArrayBuffer>) {
  try {
    const userAgent = job.client_user_agent_ciphertext
      ? await unseal(job.client_user_agent_ciphertext, key, job.pixel_id + ":user-agent")
      : null;
    const purchase = buildPurchase({
      ...job,
      amount: Number(job.amount),
      client_user_agent: userAgent,
    });
    if (!purchase) return { state: "failed" };
    const token = await unseal(job.meta_token, key, job.pixel_id + ":meta");
    const response = await fetch(
      new URL("/" + version + "/" + job.dataset_id + "/events", "https://graph.facebook.com"),
      {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({
          data: [purchase],
          ...(job.test_event_code ? { test_event_code: job.test_event_code } : {}),
        }),
        signal: AbortSignal.timeout(8000),
        redirect: "error",
      },
    );
    if (response.status === 429 || response.status >= 500) return { state: "retry" };
    if (!response.ok) return { state: "failed" };
    const receipt: { events_received?: number } = await response.json();
    if (receipt.events_received !== 1) return { state: "failed" };
    if (job.test_event_code) return { state: "test_sent" };
    return { state: "sent", qualityFields: metaQualityFields(purchase) };
  } catch {
    return { state: "retry" };
  }
}

export async function processMetaQueue(request: Request) {
  const provided = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!provided || !opaqueToken.test(provided)) return reply(401, { error: "unauthorized" });
  const secret = await deploymentSecret("worker");
  const version = process.env.META_GRAPH_API_VERSION;
  if (!secret || !opaqueToken.test(secret) || !version || !/^v\d+\.\d+$/.test(version)) {
    return reply(503, { error: "not_configured" });
  }
  if ((await digest(provided)) !== (await digest(secret))) {
    return reply(401, { error: "unauthorized" });
  }
  if (new URL(request.url).searchParams.get("job") === "billing") {
    const { processMetaBilling } = await import("@/lib/tracking/meta-billing-monitor.server");
    try {
      return reply(200, { claimed: await processMetaBilling() });
    } catch {
      return reply(503, { error: "billing_queue_unavailable" });
    }
  }
  try {
    const key = await encryptionKey();
    const claimed = await metaDb.rpc("scalehot_meta_claim_web");
    if (claimed.error) return reply(503, { error: "unavailable" });
    const jobs = (claimed.data ?? []) as ConversionJob[];
    const outcomes = await Promise.all(
      jobs.map(async (job) => {
        const { state, qualityFields } = await deliver(job, version, key);
        const finished = {
          p_id: job.id,
          p_lease: job.lease,
          p_state: state,
        };
        const result = await metaDb.rpc("scalehot_meta_finish_with_quality", {
          ...finished,
          p_quality_fields: qualityFields ?? null,
        });
        return result.error?.code === "PGRST202"
          ? metaDb.rpc("scalehot_meta_finish", finished)
          : result;
      }),
    );
    if (outcomes.some(({ error }) => error)) return reply(503, { error: "unavailable" });
    return reply(200, { processed: jobs.length });
  } catch {
    return reply(503, { error: "unavailable" });
  }
}
