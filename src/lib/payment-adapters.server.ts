import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import type { SignedProvider } from "./payment-gateways.ts";

function key() {
  const value = process.env.PAYMENT_ENCRYPTION_KEY;
  if (!value || !/^[a-f0-9]{64}$/i.test(value)) throw new Error("Chave de proteção indisponível.");
  return Buffer.from(value, "hex");
}
export function protect(value: string, context: string, encryptionKey: Buffer = key()) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey, iv);
  cipher.setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}
export function unprotect(value: string, context: string, encryptionKey: Buffer = key()) {
  const bytes = Buffer.from(value, "base64");
  const cipher = createDecipheriv("aes-256-gcm", encryptionKey, bytes.subarray(0, 12));
  cipher.setAAD(Buffer.from(context));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString("utf8");
}
export function secretFingerprint(value: string, fingerprintKey = key()) {
  return createHmac("sha256", fingerprintKey).update("webhook-secret:").update(value).digest("hex");
}

export type PaymentStatus =
  | "pending"
  | "paid"
  | "canceled"
  | "refunded"
  | "partially_refunded"
  | "chargeback"
  | "expired"
  | "failed"
  | "unknown";
type Payment = {
  kind: "payment.confirmed";
  transaction: string;
  order: string | null;
  amount: number;
  net: number | null;
  paidAt: string;
  status: "paid";
};
type Result = Payment | { kind: "invalid" | "ignored" | "review" | "unauthorized" };
type GatewayAdapter = {
  id: SignedProvider;
  read: (body: Buffer, header: string | null, secret: string, now?: number) => Result;
};

function cents(value: unknown) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1e10)
    return null;
  const result = Math.round(value * 100);
  return result / 100 === value ? result : null;
}
function identifier(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 160 &&
    value === value.trim() &&
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}

// The three published Pix contracts sign timestamp + "." + the original request bytes.
function readPix(raw: Buffer, header: string | null, secret: string, now = Date.now()): Result {
  const match = /^t=(\d{10}),v1=([a-f0-9]{64})$/i.exec(header ?? "");
  if (!secret || !match || Math.abs(now / 1000 - Number(match[1])) > 300)
    return { kind: "unauthorized" };
  const digest = createHmac("sha256", secret)
    .update(match[1] + ".")
    .update(raw)
    .digest();
  if (!timingSafeEqual(digest, Buffer.from(match[2], "hex"))) return { kind: "unauthorized" };
  let data;
  try {
    data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
  } catch {
    return { kind: "invalid" };
  }
  if (!data || typeof data.event !== "string" || !identifier(data.event))
    return { kind: "invalid" };
  if (["cashout.success", "cashout.failed"].includes(data.event)) return { kind: "ignored" };
  if (data.event !== "payment.confirmed") return { kind: "review" };
  const amount = cents(data.amount),
    net = cents(data.net_amount);
  if (
    !amount ||
    data.status !== "paid" ||
    (data.currency != null && data.currency !== "BRL") ||
    !identifier(data.transaction_id) ||
    (data.external_id != null && !identifier(data.external_id)) ||
    (data.net_amount != null && (net === null || net > amount)) ||
    typeof data.paid_at !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(data.paid_at) ||
    !Number.isFinite(Date.parse(data.paid_at)) ||
    Date.parse(data.paid_at) > now + 300000
  )
    return { kind: "invalid" };
  return {
    kind: "payment.confirmed",
    transaction: data.transaction_id,
    order: data.external_id ?? null,
    amount,
    net,
    paidAt: data.paid_at,
    status: "paid",
  };
}
function readMarcha(raw: Buffer, header: string | null, secret: string, now = Date.now()): Result {
  const signature = /^sha256=([a-f0-9]{64})$/.exec(header ?? "");
  if (
    !secret ||
    !signature ||
    !timingSafeEqual(
      createHmac("sha256", secret).update(raw).digest(),
      Buffer.from(signature[1], "hex"),
    )
  )
    return { kind: "unauthorized" };
  let payload;
  try {
    payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
  } catch {
    return { kind: "invalid" };
  }
  if (!identifier(payload?.event)) return { kind: "invalid" };
  if (payload.event !== "payment.approved") return { kind: "review" };
  const tx = payload.data?.transaction;
  const order = payload.data?.order;
  if (
    !identifier(tx?.id) ||
    !identifier(order?.uuid) ||
    order.status !== "PAID" ||
    tx.method !== "PIX" ||
    tx.status !== "APPROVED" ||
    (tx.currency != null && tx.currency !== "BRL") ||
    !Number.isSafeInteger(tx.gross_amount) ||
    tx.gross_amount <= 0 ||
    !Number.isSafeInteger(tx.net_amount) ||
    tx.net_amount < 0 ||
    tx.net_amount > tx.gross_amount ||
    typeof tx.approved_at !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(tx.approved_at) ||
    !Number.isFinite(Date.parse(tx.approved_at)) ||
    Date.parse(tx.approved_at) > now + 300000
  )
    return { kind: "invalid" };
  return {
    kind: "payment.confirmed",
    transaction: tx.id,
    order: order.uuid,
    amount: tx.gross_amount,
    net: tx.net_amount,
    paidAt: tx.approved_at,
    status: "paid",
  };
}

export const adapters: Record<SignedProvider, GatewayAdapter> = {
  marcha: { id: "marcha", read: readMarcha },
  atenaspay: { id: "atenaspay", read: readPix },
  tichupay: { id: "tichupay", read: readPix },
  gothampay: { id: "gothampay", read: readPix },
};

export async function readPaymentBody(request: Request | Response) {
  if (
    request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json"
  )
    return 415;
  const max = 128 * 1024;
  if (Number(request.headers.get("content-length")) > max) return 413;
  const reader = request.body?.getReader();
  if (!reader) return 400;
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.length;
      if (size > max) {
        await reader.cancel();
        return 413;
      }
      chunks.push(part.value);
    }
    return Buffer.concat(chunks);
  } catch {
    return 400;
  } finally {
    reader.releaseLock();
  }
}
