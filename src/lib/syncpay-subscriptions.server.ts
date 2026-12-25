import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import QRCode from "qrcode";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  hostedCardEmailIdentity,
  hostedCardIdentity,
  mousefyCheckoutProduct,
  mousefyHostedCheckout,
  identifier,
  isMethod,
  listPlans,
  object,
  records,
  sellerSplit,
  sha,
  syncpay,
  SyncPayError,
  unwrap,
  type BillingMethod,
} from "./syncpay-client.server";

export const billingDb = supabaseAdmin as unknown as SupabaseClient;
const table = () => billingDb.from("syncpay_subscriptions");

type Payment = { code?: string; image?: string; expiresAt?: string; cardDeclined?: boolean };
type Row = {
  id: string;
  plan_token: string;
  billing_method: BillingMethod;
  request_hash: string;
  subscription_token: string | null;
  status: string;
  payment_status: string;
  next_charge_at: string | null;
  payment: Payment | null;
  manually_suspended: boolean;
  closed_at: string | null;
  checked_at: string | null;
  command: string | null;
  command_key: string | null;
  command_reason: string | null;
  command_lease_until: string | null;
};

type Command = "cancel" | "suspend" | "reactivate";
export type Enrollment = {
  plan: string;
  amount: number;
  days: number;
} & (
  | { method: "credit_card" }
  | {
      method: Exclude<BillingMethod, "credit_card">;
      name: string;
      document: string;
      abandonHostedCheckout?: boolean;
    }
);

export function result<T>(response: { data: T; error: unknown }): T {
  if (response.error) throw new Error("Não foi possível consultar a assinatura no Mousefy.");
  return response.data;
}

function text(value: unknown) {
  return typeof value === "string" ? value : undefined;
}

const inlineQr = /^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i;
const providerQr = /^https:\/\/(?:[a-z0-9-]+\.)*syncpayments\.com\.br\//i;
const qrImageLimit = 256 * 1024;

async function inlinePaymentImage(image: string | undefined) {
  if (!image) return undefined;
  if (inlineQr.test(image)) return image.length <= qrImageLimit * 1.4 ? image : undefined;
  if (!providerQr.test(image)) return undefined;

  try {
    const response = await fetch(image, { redirect: "error", signal: AbortSignal.timeout(5000) });
    if (!response.body) return undefined;
    const mime = response.headers.get("Content-Type")?.split(";")[0].toLowerCase();
    if (
      !response.ok ||
      !mime ||
      !["image/png", "image/jpeg", "image/webp"].includes(mime) ||
      Number(response.headers.get("Content-Length")) > qrImageLimit
    ) {
      await response.body.cancel();
      return undefined;
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.length;
      if (size > qrImageLimit) {
        await reader.cancel();
        return undefined;
      }
      chunks.push(part.value);
    }
    return size
      ? "data:" + mime + ";base64," + Buffer.concat(chunks, size).toString("base64")
      : undefined;
  } catch {
    return undefined;
  }
}

function payment(value: unknown, method: BillingMethod): Payment {
  const source = object(value);
  if (method === "credit_card") return { cardDeclined: source.status === "declined" };
  const qr = text(source.qr_code);
  const isImage = qr && (inlineQr.test(qr) || providerQr.test(qr));
  return {
    code:
      method === "pix_automatico"
        ? isImage
          ? undefined
          : qr
        : (text(source.qr_code_pix) ?? text(source.pix_code)),
    image: isImage ? qr : undefined,
    expiresAt: text(source.expires_at),
  };
}

async function renderPayment(instruction: Payment | null): Promise<Payment | null> {
  if (!instruction) return null;
  const provided = await inlinePaymentImage(instruction.image);
  const image =
    provided ??
    (instruction.code
      ? await QRCode.toDataURL(instruction.code, { width: 320, margin: 4 }).catch(() => undefined)
      : undefined);
  return { ...instruction, image };
}

async function current(user: string): Promise<Row | null> {
  return result(await table().select("*").eq("user_id", user).is("closed_at", null).maybeSingle());
}

async function latest(user: string): Promise<Row | null> {
  return (
    (await current(user)) ??
    result(
      await table()
        .select("*")
        .eq("user_id", user)
        .not("subscription_token", "is", null)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    )
  );
}

function date(value: unknown) {
  if (typeof value !== "string") return null;
  const normalized = value.replace(" ", "T");
  const parsed = Date.parse(
    /(?:Z|[+-]\d\d:?\d\d)$/i.test(normalized) ? normalized : normalized + "-03:00",
  );
  if (!Number.isFinite(parsed)) throw new Error("Vencimento SyncPay inválido.");
  return new Date(parsed).toISOString();
}

export async function linkHostedCard(subscriptionToken: string) {
  const awaiting = result(
    await table()
      .select("id")
      .eq("status", "hosted_pending")
      .is("closed_at", null)
      .is("subscription_token", null)
      .limit(1)
      .maybeSingle(),
  );
  if (!awaiting) return false;
  const state = unwrap(await syncpay("/subscriptions/" + subscriptionToken));
  const { token: plan, amount, periodicity_days } = object(state.plan);
  const realAmount = Number(amount);
  const days = Number(periodicity_days);
  const email = text(state.subscriber_email);
  const document = text(state.subscriber_document)?.replace(/\D/g, "");
  if (
    state.token !== subscriptionToken ||
    !isMethod(state.billing_method) ||
    state.payment_status !== "em_dia" ||
    state.status !== "active" ||
    !identifier(plan) ||
    !Number.isFinite(realAmount) ||
    realAmount <= 0 ||
    !Number.isSafeInteger(days) ||
    days < 1 ||
    !email ||
    !document ||
    !/^(?:\d{11}|\d{14})$/.test(document)
  )
    return false;

  const started = date(state.started_at);
  if (!started) return false;
  const product = object(state.product).reference_id;
  const method = state.billing_method;
  const productCheckout = product === mousefyCheckoutProduct;
  const planDetails = productCheckout
    ? (await listPlans()).find((entry) => entry.token === plan)
    : undefined;
  if (
    productCheckout &&
    (!planDetails?.hostedMethods.includes(method) ||
      planDetails.amount !== realAmount ||
      planDetails.days !== days)
  )
    return false;
  if (!productCheckout && method !== "credit_card") return false;

  const hashes = [hostedCardIdentity(email, document, { plan, amount: realAmount, days })];
  if (productCheckout) {
    hashes.push(hostedCardIdentity(email, document));
    if (method === "credit_card") hashes.push(hostedCardEmailIdentity(email));
  }
  const attempt = result(
    await table()
      .select("id,user_id,request_hash")
      .eq("billing_method", "credit_card")
      .eq("status", "hosted_pending")
      .in("request_hash", hashes)
      .not("user_id", "is", null)
      .is("closed_at", null)
      .is("subscription_token", null)
      .lte("created_at", started)
      .maybeSingle(),
  );
  if (!attempt) return false;
  const { data, error } = await supabaseAdmin.auth.admin.getUserById(attempt.user_id);
  if (error) throw new Error("Não foi possível confirmar a conta Mousefy.");
  if (
    !data.user?.email_confirmed_at ||
    data.user.email?.trim().toLowerCase() !== email.trim().toLowerCase()
  )
    return false;

  return !!result(
    await table()
      .update({
        subscription_token: subscriptionToken,
        status: "pending_first_payment",
        plan_token: plan,
        billing_method: method,
      })
      .eq("id", attempt.id)
      .eq("request_hash", attempt.request_hash)
      .is("closed_at", null)
      .is("subscription_token", null)
      .eq("status", "hosted_pending")
      .select("id")
      .maybeSingle(),
  );
}

// List only within the authenticated seller. Never infer payment from absence or ordering.
export async function subscriptionBatch(tokens: string[]) {
  const startedAt = new Date().toISOString();
  const wanted = new Set(tokens);
  const found = new Map<string, Record<string, unknown>>();
  for (let page = 1; page <= 5 && found.size < wanted.size; page++) {
    const response = await syncpay("/subscriptions?per_page=100&page=" + page);
    if (!Array.isArray(response.data)) throw new Error("Lista de assinaturas inválida.");
    for (const item of records(response.data)) {
      if (
        identifier(item.token) &&
        wanted.has(item.token) &&
        !found.has(item.token) &&
        typeof item.status === "string" &&
        typeof item.payment_status === "string" &&
        Object.hasOwn(item, "next_charge_at")
      )
        found.set(item.token, item);
    }
    const meta = object(response.meta);
    if (!response.data.length || !(Number(meta.last_page) > page || meta.has_more_pages === true))
      break;
  }
  return { found, startedAt };
}

async function latestPaidCycle(subscriptionToken: string) {
  let latest: { number: number; paidAt: string } | undefined;
  for (let page = 1; page <= 5; page++) {
    const response = await syncpay(
      "/subscriptions/" + subscriptionToken + "/charges?per_page=100&page=" + page,
    );
    if (!Array.isArray(response.data)) return undefined;
    for (const charge of records(response.data)) {
      const number = charge.cycle_number;
      if (
        charge.status !== "paid" ||
        typeof number !== "number" ||
        !Number.isInteger(number) ||
        number < 1 ||
        number > 2147483647
      )
        continue;
      let paidAt;
      try {
        paidAt = date(charge.paid_at);
      } catch {
        continue;
      }
      if (paidAt && Date.parse(paidAt) <= Date.now() && (!latest || number > latest.number)) {
        latest = { number, paidAt };
      }
    }
    const meta = object(response.meta);
    if (!response.data.length || !(Number(meta.last_page) > page || meta.has_more_pages === true))
      return latest;
  }
}

async function recordPaidCycle(subscriptionToken: string, checkedAt: string) {
  const cycle = await latestPaidCycle(subscriptionToken);
  if (!cycle) return;
  result(
    await table()
      .update({
        confirmed_cycle_number: cycle.number,
        confirmed_cycle_paid_at: cycle.paidAt,
        cycle_reconcile_pending: false,
      })
      .eq("subscription_token", subscriptionToken)
      .eq("checked_at", checkedAt)
      .or(
        "confirmed_cycle_number.is.null,and(confirmed_cycle_number.lt." +
          cycle.number +
          ",confirmed_cycle_paid_at.lte." +
          cycle.paidAt +
          ")",
      ),
  );
}

export async function reconcile(
  subscriptionToken: string,
  batch?: Awaited<ReturnType<typeof subscriptionBatch>>,
) {
  const cached = batch?.found.get(subscriptionToken);
  const startedAt = cached && batch ? batch.startedAt : new Date().toISOString();
  const state = cached ?? unwrap(await syncpay("/subscriptions/" + subscriptionToken));
  if (state.token !== undefined && state.token !== subscriptionToken)
    throw new Error("Estado SyncPay indisponível.");
  const status = text(state.status);
  const paymentStatus = text(state.payment_status);
  if (
    !status ||
    !paymentStatus ||
    !["aguardando", "em_dia", "pendente", "bloqueado"].includes(paymentStatus)
  ) {
    throw new Error("Estado SyncPay indisponível.");
  }
  const closed = ["cancelled", "expired", "completed"].includes(status);
  const nextChargeAt = date(state.next_charge_at);
  const cycleState =
    paymentStatus === "em_dia" && !closed
      ? await table()
          .select("payment_status,next_charge_at,cycle_reconcile_pending")
          .eq("subscription_token", subscriptionToken)
          .maybeSingle()
          .then(
            ({ data, error }) => (error ? null : data),
            () => null,
          )
      : null;
  const refreshCycle =
    cycleState &&
    (cycleState.cycle_reconcile_pending ||
      cycleState.payment_status !== paymentStatus ||
      (cycleState.next_charge_at ? date(cycleState.next_charge_at) : null) !== nextChargeAt);
  const cardConfirmed =
    paymentStatus === "em_dia" &&
    !!result(
      await table()
        .select("id")
        .eq("subscription_token", subscriptionToken)
        .eq("billing_method", "credit_card")
        .maybeSingle(),
    );
  result(
    await table()
      .update({
        status,
        payment_status: paymentStatus,
        ...(cardConfirmed ? { first_payment_confirmed: true } : {}),
        ...(refreshCycle ? { cycle_reconcile_pending: true } : {}),
        next_charge_at: nextChargeAt,
        checked_at: startedAt,
        next_check_at: new Date(
          Date.now() + (paymentStatus === "aguardando" ? 15 : 60) * 60_000,
        ).toISOString(),
        ...(closed ? { closed_at: startedAt } : {}),
      })
      .eq("subscription_token", subscriptionToken)
      .or("checked_at.is.null,checked_at.lte." + startedAt),
  );
  if (refreshCycle) {
    await recordPaidCycle(subscriptionToken, startedAt).catch(() => {
      console.warn("[SyncPay] Histórico de cobranças indisponível para reconciliação.");
    });
  }
  return { status, paymentStatus };
}

async function view(row: Row | null) {
  if (!row) return null;
  return {
    status: row.status,
    paymentStatus: row.payment_status,
    nextChargeAt: row.next_charge_at,
    method: row.billing_method,
    manuallySuspended: row.manually_suspended,
    hasSubscription: !!row.subscription_token,
    hostedPlan: row.status === "hosted_pending" && !row.subscription_token ? row.plan_token : null,
    closed: !!row.closed_at,
    payment: await renderPayment(row.payment_status === "aguardando" ? row.payment : null),
  };
}

export async function subscriptionView(user: string) {
  return view(await latest(user));
}

export async function chargesView(user: string, page: number) {
  const row = await latest(user);
  if (!row?.subscription_token) return { charges: [], upcoming: [], lastPage: 1 };
  const data = await syncpay(
    "/subscriptions/" + row.subscription_token + "/charges?per_page=10&page=" + page,
  );
  const upcoming = object(data.upcoming);
  return {
    charges: await Promise.all(
      records(data.data).map(async (charge) => ({
        cycle: typeof charge.cycle_number === "number" ? charge.cycle_number : undefined,
        amount: typeof charge.amount === "number" ? charge.amount : text(charge.amount),
        status: text(charge.status),
        chargeAt: text(charge.due_date),
        paidAt: text(charge.paid_at),
        payment:
          row.billing_method === "qr_code" &&
          row.payment_status !== "aguardando" &&
          (charge.status === "pending" || charge.status === "overdue")
            ? await renderPayment(payment(charge.payment, row.billing_method))
            : null,
      })),
    ),
    upcoming: records(upcoming.items ?? data.upcoming).map((charge) => ({
      cycle: typeof charge.cycle_number === "number" ? charge.cycle_number : undefined,
      date:
        text(charge.charge_date) ??
        text(charge.expected_at) ??
        text(charge.due_date) ??
        text(charge.estimated_charge_at) ??
        text(charge.scheduled_at) ??
        text(charge.expected_date),
      amount: typeof charge.amount === "number" ? charge.amount : text(charge.amount),
    })),
    lastPage: Number(object(data.meta).last_page) || 1,
  };
}

export async function enroll(user: string, email: string, input: Enrollment) {
  let row = await current(user);
  if (row?.subscription_token) return { subscription: await view(row) };
  if (
    row?.status === "hosted_pending" &&
    input.method !== "credit_card" &&
    !input.abandonHostedCheckout
  ) {
    return {
      error:
        "Já existe um checkout de cartão iniciado. Confira o pagamento antes de iniciar outra adesão.",
    };
  }

  const ready = result(await billingDb.rpc("syncpay_checkout_ready"));
  if (ready !== true) return { error: "Adesões temporariamente indisponíveis." };

  const plan = (await listPlans()).find(({ token }) => token === input.plan);
  if (!plan?.methods.includes(input.method)) {
    return {
      acceptedMethods: plan?.methods ?? [],
      error: "Escolha uma forma disponível neste plano.",
    };
  }

  if (
    (!row || row.status === "hosted_pending" || input.method === "credit_card") &&
    (plan.amount !== input.amount || plan.days !== input.days)
  ) {
    return { error: "O preço ou a periodicidade mudou. Atualize os planos antes de assinar." };
  }

  const card = input.method === "credit_card";

  const body = card
    ? undefined
    : {
        name: input.name,
        email,
        document: input.document,
        billing_method: input.method,
        split: sellerSplit(),
      };
  const hash = card
    ? hostedCardEmailIdentity(email)
    : sha(JSON.stringify({ plan: input.plan, body }));
  if (!row) {
    const created = await table()
      .insert({
        id: randomUUID(),
        user_id: user,
        plan_token: input.plan,
        billing_method: input.method,
        request_hash: hash,
        ...(card ? { status: "hosted_pending" } : {}),
      })
      .select()
      .single();
    row = created.error?.code === "23505" ? await current(user) : result(created);
  }
  if (!row) throw new Error("Não foi possível iniciar a adesão.");
  if (row.subscription_token) return { subscription: await view(row) };
  // If a webhook linked the card in the meantime, the guarded update changes nothing.
  if (!card && input.abandonHostedCheckout && row.status === "hosted_pending") {
    const replacement = result(
      await table()
        .update({
          id: randomUUID(),
          plan_token: plan.token,
          billing_method: input.method,
          request_hash: hash,
          status: "enrolling",
        })
        .eq("id", row.id)
        .eq("status", "hosted_pending")
        .is("subscription_token", null)
        .is("closed_at", null)
        .select()
        .maybeSingle(),
    );
    row = replacement ?? (await current(user));
    if (!row) return { error: "A tentativa mudou. Atualize o checkout." };
    if (row.subscription_token) return { subscription: await view(row) };
  }

  if (card && row.status === "hosted_pending") {
    // An authenticated buyer may reopen a legacy checkout without re-entering their document.
    if (row.request_hash !== hash) {
      const updated = result(
        await table()
          .update({ request_hash: hash })
          .eq("id", row.id)
          .eq("user_id", user)
          .eq("status", "hosted_pending")
          .eq("request_hash", row.request_hash)
          .is("subscription_token", null)
          .is("closed_at", null)
          .select()
          .maybeSingle(),
      );
      row = updated ?? (await current(user));
      if (row?.subscription_token) return { subscription: await view(row) };
      if (row?.request_hash !== hash || row.status !== "hosted_pending") {
        return { error: "A tentativa mudou. Atualize o checkout." };
      }
    }
    return { checkoutUrl: mousefyHostedCheckout };
  }

  if (
    card ||
    row.request_hash !== hash ||
    row.plan_token !== plan.token ||
    row.status === "hosted_pending"
  ) {
    return { error: "Há uma adesão em andamento. Tente novamente com o mesmo plano e dados." };
  }

  const path = "/subscription-plans/" + row.plan_token + "/enroll";
  let enrolled;
  try {
    try {
      enrolled = unwrap(await syncpay(path, "POST", body, row.id));
    } catch (error) {
      if (
        !(error instanceof SyncPayError) ||
        error.status !== 409 ||
        error.reason !== "idempotency_key_reused"
      )
        throw error;
      const renamed = result(
        await table()
          .update({ id: randomUUID() })
          .eq("id", row.id)
          .is("subscription_token", null)
          .select("*")
          .maybeSingle(),
      );
      if (!renamed) throw new Error("Adesão em processamento.");
      row = renamed as Row;
      enrolled = unwrap(await syncpay(path, "POST", body, row.id));
    }
  } catch (error) {
    if (error instanceof SyncPayError && [400, 404, 422].includes(error.status)) {
      result(
        await table()
          .update({ status: "rejected", closed_at: new Date().toISOString() })
          .eq("id", row.id)
          .is("subscription_token", null),
      );
      if (error.reason === "method_not_accepted") {
        const accepted = error.payload.accepted_methods ?? unwrap(error.payload).accepted_methods;
        return {
          error: "A forma de pagamento não é aceita neste plano.",
          acceptedMethods: Array.isArray(accepted)
            ? accepted.filter(isMethod).filter((method) => plan.methods.includes(method))
            : plan.methods,
        };
      }
      return { error: "A SyncPay recusou a adesão. Confira os dados e tente novamente." };
    }
    return {
      error: "Adesão em processamento. Tente novamente com os mesmos dados.",
    };
  }

  if (!identifier(enrolled.subscription_token)) {
    return {
      error: "Adesão em processamento. Tente novamente com os mesmos dados.",
    };
  }
  let saved: Row | null = result(
    await table()
      .update({
        subscription_token: enrolled.subscription_token,
        status: "pending_first_payment",
        payment: payment(enrolled.payment, input.method),
      })
      .eq("id", row.id)
      .is("subscription_token", null)
      .select("*")
      .maybeSingle(),
  );
  saved ??= await current(user);
  return { subscription: await view(saved) };
}

function stableCommandKey(subscriptionToken: string, reason: string) {
  const hash = sha(subscriptionToken + "\0" + reason);
  return (
    hash.slice(0, 8) +
    "-" +
    hash.slice(8, 12) +
    "-4" +
    hash.slice(13, 16) +
    "-8" +
    hash.slice(17, 20) +
    "-" +
    hash.slice(20, 32)
  );
}

export async function changeSubscription(user: string, command: Command, reason?: string) {
  const row = await latest(user);
  if (!row?.subscription_token) throw new Error("Nenhuma assinatura encontrada.");
  if (row.closed_at) return view(row);
  const subscriptionToken = row.subscription_token;
  if (
    (command === "suspend" && row.status === "suspended" && row.manually_suspended) ||
    (command === "reactivate" &&
      row.status !== "suspended" &&
      !row.manually_suspended &&
      !row.command)
  ) {
    return view(row);
  }
  if (row.command && (row.command !== command || row.command_reason !== (reason ?? null))) {
    throw new Error("Conclua a solicitação anterior antes de alterar a assinatura.");
  }

  const now = new Date().toISOString();
  const key =
    row.command_key ??
    (command === "cancel" ? stableCommandKey(subscriptionToken, reason ?? "") : randomUUID());
  const lease = result(
    await table()
      .update({
        command_key: key,
        command,
        command_reason: reason ?? null,
        command_lease_until: new Date(Date.now() + 45_000).toISOString(),
      })
      .eq("id", row.id)
      .is("closed_at", null)
      .or("command_lease_until.is.null,command_lease_until.lte." + now)
      .select("id")
      .maybeSingle(),
  );
  if (!lease) throw new Error("Já existe uma alteração em andamento.");

  try {
    await syncpay(
      "/subscriptions/" + subscriptionToken + "/" + command,
      "PATCH",
      command === "cancel" ? { reason } : {},
      key,
    );
    await reconcile(subscriptionToken);
    result(
      await table()
        .update({
          command_key: null,
          command: null,
          command_reason: null,
          command_lease_until: null,
          manually_suspended: command === "suspend",
        })
        .eq("id", row.id)
        .eq("command_key", key),
    );
  } catch (error) {
    const rejected = error instanceof SyncPayError && [400, 404, 422].includes(error.status);
    const collision =
      error instanceof SyncPayError &&
      error.status === 409 &&
      error.reason === "idempotency_key_reused";
    const nextKey =
      command === "cancel"
        ? stableCommandKey(subscriptionToken, "\0" + (reason ?? ""))
        : randomUUID();
    result(
      await table()
        .update({
          command_lease_until: null,
          ...(collision && nextKey !== key ? { command_key: nextKey } : {}),
          ...(rejected ? { command_key: null, command: null, command_reason: null } : {}),
        })
        .eq("id", row.id)
        .eq("command_key", key),
    );
    throw new Error(
      rejected
        ? "A SyncPay recusou esta alteração."
        : "Alteração em processamento. Repita a mesma solicitação.",
    );
  }
  return subscriptionView(user);
}
