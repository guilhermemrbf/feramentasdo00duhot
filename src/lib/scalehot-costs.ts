import type { SalesProvider } from "./sales-events";

export const financialRuleSections = [
  { kind: "meta_tax", title: "Imposto Meta", action: "Configurar imposto Meta" },
  { kind: "fee", title: "Taxas", action: "Adicionar taxa" },
  { kind: "tax", title: "Impostos", action: "Adicionar imposto" },
  { kind: "product", title: "Custos de produto", action: "Adicionar custo" },
  { kind: "recurrence", title: "Recorrência", action: "Configurar recorrência" },
] as const;

export type FinancialRuleKind = (typeof financialRuleSections)[number]["kind"];
export type FinancialRule = {
  id: string;
  kind: FinancialRuleKind;
  label: string;
  effective_from: string;
  effective_to: string | null;
  mode: "percent" | "fixed" | null;
  base: "revenue" | "commission" | null;
  amount: number | null;
  payment: string | null;
  product: string | null;
  recurrence: string | null;
  account: string | null;
  currency: string | null;
};

export const paymentOptions = {
  pix: "Pix",
  credit_card: "Cartão de crédito",
  debit_card: "Cartão de débito",
  boleto: "Boleto",
} as const;

type Payment = keyof typeof paymentOptions;

function fields(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function readPayment(value: unknown): Payment | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase().replace(/[ -]+/g, "_");
  if (["credit_card", "creditcard", "card", "cartao_credito"].includes(normalized))
    return "credit_card";
  if (["debit_card", "debitcard", "cartao_debito"].includes(normalized)) return "debit_card";
  if (normalized === "pix" || normalized === "boleto") return normalized;
  return null;
}

export function saleCostContext(provider: SalesProvider, input: unknown) {
  const body = fields(input);
  const data = fields(body.data);
  const transaction = fields(body.transaction);
  const purchase = fields(data.purchase);
  const productFields = fields(
    body.product ?? body.Product ?? body.produto ?? data.product ?? transaction.product,
  );
  const productData =
    body.product_name ??
    data.product_name ??
    transaction.product_name ??
    productFields.product_name ??
    productFields.name ??
    productFields.nome;
  const product =
    typeof productData === "string"
      ? productData
          .replace(/\p{Cc}/gu, "")
          .trim()
          .slice(0, 120) || null
      : null;
  const selectedPayment =
    body.payment_method ??
    body.paymentMethod ??
    data.payment_method ??
    data.paymentMethod ??
    transaction.payment_method ??
    transaction.paymentMethod ??
    fields(purchase.payment).type ??
    fields(body.venda).forma_pagamento;
  const payment = readPayment(selectedPayment);
  const explicitRenewal = body.is_renewal ?? transaction.is_renewal ?? data.is_renewal;
  const cycle = purchase.recurrence_number ?? body.recurrence_number;
  const recurring =
    typeof explicitRenewal === "boolean"
      ? explicitRenewal
      : typeof cycle === "number" && Number.isInteger(cycle) && cycle > 0
        ? cycle > 1
        : null;
  return {
    product: provider === "custom" && body.isTest === true ? null : product,
    payment,
    recurring,
  };
}

export function metaTaxWindow(
  range: { since: string; until: string },
  effectiveFrom: string,
  effectiveTo: string | null,
  timezone = "America/Sao_Paulo",
) {
  const calendar = new Intl.DateTimeFormat("sv-SE", { timeZone: timezone, dateStyle: "short" });
  const date = new Date(calendar.format(new Date(effectiveFrom)) + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + 1);
  const nextDay = date.toISOString().slice(0, 10);
  const lastDay = effectiveTo ? calendar.format(new Date(effectiveTo)) : range.until;
  const since = nextDay > range.since ? nextDay : range.since;
  const until = lastDay < range.until ? lastDay : range.until;
  return since <= until ? { since, until } : null;
}
