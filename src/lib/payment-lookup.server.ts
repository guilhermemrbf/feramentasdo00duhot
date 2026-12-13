import { readPaymentBody } from "./payment-adapters.server.ts";
import type { lookupProviders } from "./payment-gateways.ts";

const endpoints = {
  tribopay: "https://api.tribopay.com.br/api/public/v1/transactions/",
  atomopay: "https://api.atomopay.com.br/api/public/v1/transactions/",
} as const;
function parse(raw: Buffer) {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
  } catch {
    return null;
  }
}

// A postback is only a hint. Never derive ownership or a conversion from its status.
export async function confirmTransaction(
  gateway: (typeof lookupProviders)[number],
  body: Buffer,
  token: string,
  request: typeof fetch = fetch,
) {
  const hint = parse(body);
  const hash = hint?.transaction_hash;
  if (
    typeof hash !== "string" ||
    !/^[a-zA-Z0-9_-]{1,160}$/.test(hash) ||
    !token ||
    !Number.isSafeInteger(hint.amount) ||
    hint.amount <= 0 ||
    hint.payment_method !== "pix" ||
    typeof hint.status !== "string"
  )
    return null;
  const url = new URL(hash, endpoints[gateway]);
  url.searchParams.set("api_token", token);
  // The documented query token must never follow redirects or appear in logs.
  const response = await request(url, {
    headers: { Accept: "application/json" },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(6000),
  });
  if (response.status === 404) return null;
  if (response.status !== 200) throw new Error("Consulta indisponível");
  const bytes = await readPaymentBody(response);
  if (typeof bytes === "number") throw new Error("Resposta indisponível");
  const result = parse(bytes);
  const data = result?.data;
  if (
    result?.success !== true ||
    data?.hash !== hash ||
    data.amount !== hint.amount ||
    data.payment_method !== "pix" ||
    (data.currency != null && data.currency !== "BRL") ||
    !["pending", "canceled", "paid", "refunded"].includes(data.status)
  )
    return null;
  const paid = data.status === "paid" || data.status === "refunded";
  if (
    paid &&
    (typeof data.paid_at !== "string" ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(data.paid_at) ||
      !Number.isFinite(Date.parse(data.paid_at)) ||
      Date.parse(data.paid_at) > Date.now() + 300000)
  )
    return null;
  const item =
    Array.isArray(data.cart) && data.cart.length === 1 ? data.cart[0]?.product_hash : null;
  return {
    transaction: hash,
    amount: data.amount,
    status: data.status,
    paidAt: paid ? data.paid_at : null,
    product: typeof item === "string" && item.length <= 160 ? item : null,
  };
}
