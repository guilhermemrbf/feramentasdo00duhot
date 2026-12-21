import { useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { MoreHorizontal, Percent, Plus, Wallet } from "lucide-react";
import { usePlanAccess, usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { supabase } from "@/integrations/supabase/client";
import {
  readScaleHotAdAccount,
  readScaleHotOperation,
} from "@/lib/api/scalehot-operation.functions";
import { getMetaAdsStatus } from "@/lib/api/tracking.functions";
import {
  financialRuleSections,
  paymentOptions,
  type FinancialRule,
  type FinancialRuleKind,
} from "@/lib/scalehot-costs";
import { scaleHotDateRange, SCALEHOT_PERIODS } from "@/lib/scalehot-period";
import { salesMoney, type SalesPeriod } from "@/lib/sales-events";
import { SalesPageHeader } from "./SalesLayout";

type Period = Exclude<SalesPeriod, "all">;
type Expense = {
  id: string;
  label: string;
  category: string;
  cents: number;
  occurred_on: string;
  starts_on: string | null;
  due_day: number | null;
  active: boolean;
};
type RuleInput = Omit<FinancialRule, "id" | "effective_from" | "effective_to">;
type RuleDraft = Omit<RuleInput, "amount"> & { type: "rule"; id?: string; value: string };
type ExpenseDraft = {
  type: "expense";
  id?: string;
  recurring: boolean;
  label: string;
  category: string;
  value: string;
  date: string;
  day: string;
};
type Editor = ExpenseDraft | RuleDraft;
type Target = { id: string; label: string; source: "unique" | "recurring" | "rule" };
type Account = { id: string; name: string; currency: string };

const db = supabase as unknown as SupabaseClient;
const bases = { revenue: "Faturamento", commission: "Comissão" } as const;
const modes = { percent: "Percentual", fixed: "Valor fixo" } as const;
const recurrenceOptions = { none: "Não recorrente", monthly: "Mensal", yearly: "Anual" };
const applyOptions = {
  all: "Todos os pedidos",
  initial: "Apenas primeira cobrança",
  renewal: "Apenas renovações",
};
const operationKeys = {
  fee: "fee_cents",
  tax: "tax_cents",
  product: "product_cost_cents",
} as const;
const categoryDefaults = ["Anúncios", "Equipe", "Ferramentas", "Operacional", "Outros", "Serviços"];
const disambiguatedDate = (day: string) => day.split("-").reverse().join("/");
const numberLabel = (number: number) =>
  (number / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
const draftValue = (amount?: number | null) =>
  amount == null ? "" : numberLabel(amount).replace(/\./g, "");

function readValue(raw: string) {
  const value = raw.trim();
  if (!/^\d{1,11}(?:[.,]\d{1,2})?$/.test(value)) return null;
  const amount = Math.round(Number(value.replace(",", ".")) * 100);
  return amount > 0 && amount <= 1_000_000_000_000 ? amount : null;
}

function options(values: Record<string, string>) {
  return Object.entries(values).map(([value, label]) => (
    <option key={value} value={value}>
      {label}
    </option>
  ));
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid min-w-0 gap-2 text-sm font-medium">
      {label}
      {children}
    </label>
  );
}

function MoreActions({
  label,
  onEdit,
  onRemove,
  stop,
}: {
  label: string;
  onEdit: () => void;
  onRemove: () => void;
  stop: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={"Mais opções para " + label}>
          <MoreHorizontal aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={onEdit}>Editar</DropdownMenuItem>
        <DropdownMenuItem onSelect={onRemove}>{stop ? "Desativar" : "Excluir"}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ruleDescription(rule: FinancialRule, accounts: Account[]) {
  const amount = rule.amount ?? 0;
  const value = rule.mode === "percent" ? numberLabel(amount) + "%" : salesMoney(amount);
  switch (rule.kind) {
    case "meta_tax":
      return [
        accounts.find((item) => item.id === rule.account)?.name ?? rule.label,
        rule.currency,
        value,
      ].join(" · ");
    case "fee":
    case "tax":
      return [
        value,
        rule.base && bases[rule.base],
        rule.kind === "fee" &&
          (rule.payment
            ? paymentOptions[rule.payment as keyof typeof paymentOptions]
            : "Todos os pagamentos"),
      ]
        .filter(Boolean)
        .join(" · ");
    case "product":
      return [
        value + " por unidade",
        applyOptions[rule.recurrence as keyof typeof applyOptions],
      ].join(" · ");
    case "recurrence":
      return recurrenceOptions[rule.recurrence as keyof typeof recurrenceOptions];
  }
}

function ExpenseFields({
  draft,
  update,
  categories,
}: {
  draft: ExpenseDraft;
  update: (value: ExpenseDraft) => void;
  categories: string[];
}) {
  return (
    <>
      <Field label="Descrição">
        <input
          className="field"
          value={draft.label}
          required
          maxLength={120}
          onChange={(e) => update({ ...draft, label: e.target.value })}
        />
      </Field>
      <Field label="Tipo de despesa">
        <select
          className="field"
          value={draft.recurring ? "recurring" : "unique"}
          disabled={Boolean(draft.id)}
          onChange={(e) => update({ ...draft, recurring: e.target.value === "recurring" })}
        >
          <option value="unique">Gasto único</option>
          <option value="recurring">Gasto recorrente</option>
        </select>
      </Field>
      <Field label="Categoria">
        <input
          className="field"
          list="mousefy-expense-categories"
          value={draft.category}
          maxLength={80}
          required
          onChange={(e) => update({ ...draft, category: e.target.value })}
        />
        <datalist id="mousefy-expense-categories">
          {categories.map((category) => (
            <option key={category} value={category} />
          ))}
        </datalist>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={draft.recurring ? "Data de início" : "Data"}>
          <input
            className="field"
            type="date"
            required
            value={draft.date}
            onChange={(e) => update({ ...draft, date: e.target.value })}
          />
        </Field>
        {draft.recurring && (
          <Field label="Dia do mês">
            <input
              className="field"
              type="number"
              min={1}
              max={31}
              required
              value={draft.day}
              onChange={(e) => update({ ...draft, day: e.target.value })}
            />
          </Field>
        )}
      </div>
      <Field label="Valor em reais">
        <input
          className="field"
          inputMode="decimal"
          required
          value={draft.value}
          onChange={(e) => update({ ...draft, value: e.target.value })}
        />
      </Field>
      {draft.recurring && (
        <p className="text-sm text-muted-foreground">
          A programação começa após hoje. Em meses mais curtos, o gasto cai no último dia do mês.
        </p>
      )}
    </>
  );
}

function RuleFields({
  draft,
  update,
  accounts,
  products,
}: {
  draft: RuleDraft;
  update: (value: RuleDraft) => void;
  accounts: Account[];
  products: string[];
}) {
  const salesRule = draft.kind === "fee" || draft.kind === "tax";
  const productRule = draft.kind === "product" || draft.kind === "recurrence";
  return (
    <>
      {draft.kind === "meta_tax" && (
        <>
          <Field label="Conta de anúncios Meta">
            <select
              className="field"
              required
              value={draft.account ?? ""}
              onChange={(e) => {
                const account = accounts.find(({ id }) => id === e.target.value);
                update({
                  ...draft,
                  account: account?.id ?? null,
                  currency: account?.currency ?? null,
                  label: account?.name ?? "",
                });
              }}
            >
              <option value="">
                {accounts.length ? "Selecione uma conta" : "Nenhuma conta Meta conectada"}
              </option>
              {accounts.map(({ id, name, currency }) => (
                <option value={id} key={id}>
                  {name} · {currency}
                </option>
              ))}
            </select>
          </Field>
          {draft.currency && (
            <Field label="Moeda">
              <input className="field" value={draft.currency} readOnly />
            </Field>
          )}
          <p className="text-sm text-muted-foreground">
            A alíquota vale a partir do próximo dia no fuso da conta.
          </p>
        </>
      )}
      {salesRule && (
        <>
          <Field label={draft.kind === "fee" ? "Nome da taxa" : "Nome do imposto"}>
            <input
              className="field"
              required
              maxLength={120}
              value={draft.label}
              onChange={(e) => update({ ...draft, label: e.target.value })}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Base de cálculo">
              <select
                className="field"
                value={draft.base ?? ""}
                onChange={(e) =>
                  update({
                    ...draft,
                    base: e.target.value as RuleInput["base"],
                  })
                }
              >
                {options(bases)}
              </select>
            </Field>
            <Field label="Forma de cálculo">
              <select
                className="field"
                value={draft.mode ?? ""}
                onChange={(e) =>
                  update({
                    ...draft,
                    mode: e.target.value as RuleInput["mode"],
                  })
                }
              >
                {options(modes)}
              </select>
            </Field>
          </div>
        </>
      )}
      {draft.kind === "fee" && (
        <Field label="Forma de pagamento">
          <select
            className="field"
            value={draft.payment ?? ""}
            onChange={(e) =>
              update({
                ...draft,
                payment: e.target.value || null,
              })
            }
          >
            <option value="">Todas</option>
            {options(paymentOptions)}
          </select>
        </Field>
      )}
      {productRule && (
        <Field label="Produto">
          <input
            className="field"
            list="mousefy-cost-products"
            value={draft.product ?? ""}
            maxLength={120}
            required
            onChange={(e) =>
              update({
                ...draft,
                label: e.target.value,
                product: e.target.value,
              })
            }
          />
          <datalist id="mousefy-cost-products">
            {products.map((product) => (
              <option key={product} value={product} />
            ))}
          </datalist>
        </Field>
      )}
      {draft.kind !== "recurrence" && (
        <Field
          label={
            draft.mode === "percent"
              ? "Alíquota (%)"
              : draft.kind === "product"
                ? "Custo unitário (R$)"
                : "Valor em reais"
          }
        >
          <input
            className="field"
            inputMode="decimal"
            required
            value={draft.value}
            onChange={(e) => update({ ...draft, value: e.target.value })}
          />
        </Field>
      )}
      {productRule && (
        <Field label={draft.kind === "product" ? "Aplicar o custo em" : "Recorrência"}>
          <select
            className="field"
            value={draft.recurrence ?? ""}
            onChange={(e) =>
              update({
                ...draft,
                recurrence: e.target.value,
              })
            }
          >
            {options(draft.kind === "product" ? applyOptions : recurrenceOptions)}
          </select>
        </Field>
      )}
      {draft.kind !== "meta_tax" && (
        <p className="text-sm text-muted-foreground">
          A nova regra vale para os próximos pedidos aprovados.
        </p>
      )}
    </>
  );
}

export function ScaleHotCosts({ expenses = false }: { expenses?: boolean }) {
  const { user, offsetMs } = usePlatformAccess();
  const { canExecute, requirePlan } = usePlanAccess();
  const queryClient = useQueryClient();
  const [period, setPeriod] = useState<Period>("month");
  const [term, setTerm] = useState("");
  const [category, setCategory] = useState("");
  const [draft, setDraft] = useState<Editor>();
  const [confirming, setConfirming] = useState<Target>();
  const [formError, setFormError] = useState("");
  const now = new Date(Date.now() + offsetMs);
  const range = scaleHotDateRange(period, now);
  const today = scaleHotDateRange("today", now).until;
  const enabled = canExecute && Boolean(user);
  const loadMeta = useServerFn(getMetaAdsStatus);
  const loadAds = useServerFn(readScaleHotAdAccount);
  const loadOperation = useServerFn(readScaleHotOperation);
  const baseKey = ["scalehot-costs", user?.id];
  const rules = useQuery({
    queryKey: [...baseKey, "rules", range.since],
    enabled: enabled && !expenses,
    retry: false,
    queryFn: async () => {
      const { data, error } = await db
        .from("scalehot_cost_rules")
        .select(
          "id,kind,label,effective_from,effective_to,mode,base,amount,payment,product,recurrence,account,currency",
        )
        .or(
          `effective_to.is.null,and(kind.eq.meta_tax,effective_to.gte.${new Date(Date.parse(range.since) - 86_400_000).toISOString()})`,
        )
        .order("label");
      if (error) throw new Error("Não foi possível carregar as regras.");
      return data as FinancialRule[];
    },
  });
  const catalog = useQuery({
    queryKey: [...baseKey, "products"],
    enabled: enabled && !expenses,
    retry: false,
    queryFn: async () => {
      const { data, error } = await db.rpc("scalehot_cost_products");
      if (error) throw new Error("Não foi possível carregar os produtos.");
      return (data as { name: string }[]).map(({ name }) => name);
    },
  });
  const meta = useQuery({
    queryKey: ["scalehot-meta-ads", user?.id],
    queryFn: () => loadMeta(),
    enabled: enabled && !expenses,
    retry: false,
  });
  const report = useQuery({
    queryKey: ["scalehot-operation", user?.id, range, undefined],
    queryFn: () => loadOperation({ data: { range } }),
    enabled: enabled && !expenses,
    retry: false,
  });
  const relevantAccounts = (meta.data?.accounts ?? []).filter(({ id }) =>
    rules.data?.some((rule) => rule.account === id),
  );
  const metaCosts = useQuery({
    queryKey: [...baseKey, "meta-tax", range, relevantAccounts.map(({ id }) => id)],
    queryFn: async () =>
      (
        await Promise.all(
          relevantAccounts.map(({ id }) =>
            loadAds({ data: { accounts: [{ provider: "meta", id }], range } }),
          ),
        )
      ).flat(),
    enabled: enabled && !expenses && relevantAccounts.length > 0,
    retry: false,
  });
  const entries = useQuery({
    queryKey: [...baseKey, "expenses", range],
    enabled: enabled && expenses,
    retry: false,
    queryFn: async () => {
      const { data, error } = await db.rpc("scalehot_expense_occurrences", {
        p_since: range.since,
        p_until: range.until,
      });
      if (error) throw new Error("Não foi possível carregar os gastos do período.");
      return (data as Expense[]).sort(
        (a, b) =>
          b.occurred_on.localeCompare(a.occurred_on) || a.label.localeCompare(b.label, "pt-BR"),
      );
    },
  });
  const schedules = useQuery({
    queryKey: [...baseKey, "schedules"],
    enabled: enabled && expenses,
    retry: false,
    queryFn: async () => {
      const { data, error } = await db
        .from("scalehot_recurring_expenses")
        .select("id,label,category,cents,starts_on,due_day")
        .is("applies_before", null)
        .order("label");
      if (error) throw new Error("Não foi possível carregar os gastos recorrentes.");
      return (data as Omit<Expense, "occurred_on" | "active">[]).map((item) => ({
        ...item,
        occurred_on: item.starts_on ?? today,
        active: true,
      }));
    },
  });
  const refresh = async () => {
    setDraft(undefined);
    setConfirming(undefined);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: baseKey }),
      queryClient.invalidateQueries({ queryKey: ["scalehot-operation", user?.id] }),
      queryClient.invalidateQueries({ queryKey: ["scalehot-operation-ads", user?.id] }),
      queryClient.invalidateQueries({ queryKey: ["scalehot-operation-comparison", user?.id] }),
    ]);
  };
  const save = useMutation({
    mutationFn: async ({ editor, amount }: { editor: Editor; amount: number | null }) => {
      let error;
      if (editor.type === "rule") {
        const rule: RuleInput = {
          kind: editor.kind,
          label: editor.label.trim(),
          account: editor.account,
          currency: editor.currency,
          product: editor.product?.trim() || null,
          recurrence: editor.recurrence,
          payment: editor.payment,
          base: editor.base,
          mode: editor.mode,
          amount,
        };
        ({ error } = await db.rpc("scalehot_save_cost_rule", {
          p_previous: editor.id ?? null,
          p_rule: rule,
        }));
      } else {
        const expense = {
          label: editor.label.trim(),
          category: editor.category.trim(),
          cents: amount,
        };
        if (editor.recurring) {
          ({ error } = await db.rpc("scalehot_save_recurring_expense", {
            p_previous: editor.id ?? null,
            p_expense: { ...expense, starts_on: editor.date, due_day: Number(editor.day) },
          }));
        } else {
          const row = { ...expense, kind: "expense", occurred_on: editor.date };
          const costs = db.from("scalehot_costs");
          const write = editor.id
            ? costs.update(row).eq("id", editor.id).eq("kind", "expense")
            : costs.insert(row);
          ({ error } = await write.select("id").single());
        }
      }
      if (error?.code === "23505")
        throw new Error(
          "Já existe uma regra ativa para esta conta ou produto. Edite a regra existente.",
        );
      if (error) throw new Error("Não foi possível salvar. Confira os dados e tente novamente.");
    },
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: async ({ source, id }: Target) => {
      const { error } =
        source === "rule"
          ? await db.rpc("scalehot_save_cost_rule", { p_previous: id })
          : source === "recurring"
            ? await db.rpc("scalehot_save_recurring_expense", { p_previous: id })
            : await db
                .from("scalehot_costs")
                .delete()
                .eq("id", id)
                .eq("kind", "expense")
                .select("id")
                .single();
      if (error) throw new Error("Não foi possível concluir a alteração.");
    },
    onSuccess: refresh,
  });

  const openRule = (kind: FinancialRuleKind, rule?: FinancialRule) => {
    if (!requirePlan()) return;
    save.reset();
    setFormError("");
    const salesRule = kind === "fee" || kind === "tax";
    setDraft({
      type: "rule",
      kind,
      id: rule?.id,
      label: rule?.label ?? "",
      value: draftValue(rule?.amount),
      mode: rule?.mode ?? (kind === "recurrence" ? null : kind === "product" ? "fixed" : "percent"),
      base: rule?.base ?? (salesRule ? "revenue" : null),
      payment: rule?.payment ?? null,
      account: rule?.account ?? null,
      currency: rule?.currency ?? null,
      product: rule?.product ?? null,
      recurrence:
        rule?.recurrence ?? (kind === "recurrence" ? "none" : kind === "product" ? "all" : null),
    });
  };
  const openExpense = (row?: Expense) => {
    if (!requirePlan()) return;
    save.reset();
    setFormError("");
    setDraft({
      type: "expense",
      id: row?.id,
      recurring: Boolean(row?.due_day),
      label: row?.label ?? "",
      category: row?.category ?? "Outros",
      value: draftValue(row?.cents),
      date: row?.starts_on ?? row?.occurred_on ?? today,
      day: String(row?.due_day ?? Number(today.slice(8))),
    });
  };
  const confirm = (target: Target) => {
    if (!requirePlan()) return;
    remove.reset();
    setConfirming(target);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!draft || !requirePlan()) return;
    const classification = draft.type === "rule" && draft.kind === "recurrence";
    const amount = classification ? null : readValue(draft.value);
    if (!draft.label.trim() || (draft.type === "expense" && !draft.category.trim())) {
      setFormError("Preencha o nome ou a descrição e os demais campos obrigatórios.");
      return;
    }
    if (!classification && amount === null) {
      setFormError("Informe um valor maior que zero com até duas casas decimais.");
      return;
    }
    if (draft.type === "rule" && draft.mode === "percent" && (amount ?? 0) > 10000) {
      setFormError("Informe uma alíquota de até 100%.");
      return;
    }
    setFormError("");
    save.mutate({ editor: draft, amount });
  };
  const categories = [
    ...new Set([
      ...categoryDefaults,
      ...(entries.data ?? []).map((row) => row.category),
      ...(schedules.data ?? []).map((row) => row.category),
    ]),
  ].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const visibleEntries = (entries.data ?? []).filter(
    ({ label, category: rowCategory }) =>
      (!category || rowCategory === category) &&
      label.toLocaleLowerCase("pt-BR").includes(term.trim().toLocaleLowerCase("pt-BR")),
  );
  const actions = (row: Expense) =>
    row.active && (
      <MoreActions
        label={row.label}
        stop={Boolean(row.due_day)}
        onEdit={() => openExpense(row)}
        onRemove={() =>
          confirm({
            id: row.id,
            label: row.label,
            source: row.due_day ? "recurring" : "unique",
          })
        }
      />
    );
  const active = (rules.data ?? []).filter((rule) => rule.effective_to === null);
  const accounts = [...(meta.data?.accounts ?? [])];
  if (
    draft?.type === "rule" &&
    draft.account &&
    draft.currency &&
    !accounts.some(({ id }) => id === draft.account)
  ) {
    accounts.push({
      id: draft.account,
      name: draft.label || draft.account,
      currency: draft.currency,
      timezone: "America/Sao_Paulo",
      active: false,
    });
  }

  return (
    <div className="scalehot-dashboard">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SalesPageHeader
          icon={expenses ? Wallet : Percent}
          iconName={expenses ? "/vendas/despesas" : "/vendas/taxas"}
          title={expenses ? "Despesas" : "Taxas"}
          subtitle={
            expenses
              ? "Acompanhe gastos únicos e recorrentes da operação."
              : "Configure os descontos que entram no resultado da operação."
          }
        />
        {expenses && (
          <Button onClick={() => openExpense()}>
            <Plus size={16} aria-hidden="true" />
            Adicionar gasto
          </Button>
        )}
      </div>
      {!expenses && (
        <section className="sales-panel p-5">
          <h2 className="font-semibold">Regras ativas</h2>
          <dl className="mt-3 grid grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-3 xl:grid-cols-5">
            {financialRuleSections.map(({ kind, title }) => (
              <div key={kind}>
                <dt className="text-sm text-muted-foreground">{title}</dt>
                <dd className="mt-1 text-xl font-semibold tabular-nums">
                  {rules.isSuccess ? active.filter((rule) => rule.kind === kind).length : "—"}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <div className="scalehot-filters">
        {expenses && (
          <>
            <Field label="Descrição">
              <input
                className="field"
                placeholder="Buscar despesa"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
              />
            </Field>
            <Field label="Categoria">
              <select
                className="field"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="">Todas</option>
                {categories.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
            </Field>
          </>
        )}
        <Field label="Período">
          <select
            className="field"
            value={period}
            onChange={(e) => setPeriod(e.target.value as Period)}
          >
            {SCALEHOT_PERIODS.map(({ key, label }) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {(expenses
        ? [entries.error, schedules.error]
        : [rules.error, catalog.error, report.error, metaCosts.error]
      ).map(
        (error, index) =>
          error && (
            <p key={index} className="scalehot-notice" role="alert">
              {error.message}
            </p>
          ),
      )}
      {expenses ? (
        <>
          <section className="sales-panel p-5">
            <header className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="font-semibold">Gastos do período</h2>
              {entries.isSuccess && (
                <strong className="tabular-nums">
                  {salesMoney(visibleEntries.reduce((sum, row) => sum + row.cents, 0))}
                </strong>
              )}
            </header>
            {enabled && entries.isPending && (
              <p className="scalehot-empty" role="status">
                Carregando gastos…
              </p>
            )}
            {entries.isSuccess && (
              <div className="overflow-x-auto">
                <table className="scalehot-table">
                  <thead>
                    <tr>
                      <th>Data</th>
                      <th>Tipo</th>
                      <th>Categoria</th>
                      <th>Descrição</th>
                      <th>Valor</th>
                      <th>Mais</th>
                    </tr>
                  </thead>
                  <tbody>
                    {!visibleEntries.length && (
                      <tr>
                        <td colSpan={6}>
                          <p className="scalehot-empty">Nenhuma despesa neste período.</p>
                        </td>
                      </tr>
                    )}
                    {visibleEntries.map((row) => (
                      <tr key={row.id + row.occurred_on}>
                        <td className="whitespace-nowrap">{disambiguatedDate(row.occurred_on)}</td>
                        <td>{row.due_day ? "Recorrente" : "Único"}</td>
                        <td>{row.category}</td>
                        <td>{row.label}</td>
                        <td className="whitespace-nowrap tabular-nums">{salesMoney(row.cents)}</td>
                        <td>{actions(row)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          {Boolean(schedules.data?.length) && (
            <section className="sales-panel p-5">
              <h2 className="mb-3 font-semibold">Gastos recorrentes ativos</h2>
              <ul className="divide-y divide-border">
                {schedules.data?.map((row) => (
                  <li className="flex items-center justify-between gap-4 py-3" key={row.id}>
                    <div>
                      <strong className="text-sm">{row.label}</strong>
                      <p className="text-sm text-muted-foreground">
                        {row.category} · Dia {row.due_day} · {salesMoney(row.cents)}
                      </p>
                    </div>
                    {actions(row)}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      ) : (
        financialRuleSections.map(({ kind, title, action }) => {
          const items = active.filter((rule) => rule.kind === kind);
          const amounts = new Map<string, number>();
          if (kind === "meta_tax") {
            if (report.data) amounts.set("BRL", report.data.meta_tax_cents);
            for (const { currency, metaTaxCents } of metaCosts.data ?? []) {
              amounts.set(currency, (amounts.get(currency) ?? 0) + metaTaxCents);
            }
          }
          if (kind !== "meta_tax" && kind !== "recurrence" && report.data)
            amounts.set("BRL", report.data[operationKeys[kind]]);
          return (
            <section className="sales-panel p-5" key={kind}>
              <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-semibold">{title}</h2>
                  {amounts.size > 0 && (
                    <p className="mt-1 text-sm tabular-nums text-muted-foreground">
                      {[...amounts.entries()]
                        .map(([currency, cents]) =>
                          new Intl.NumberFormat("pt-BR", {
                            style: "currency",
                            currency,
                          }).format(cents / 100),
                        )
                        .join(" · ")}{" "}
                      no período
                    </p>
                  )}
                </div>
                <Button onClick={() => openRule(kind)} disabled={enabled && !rules.isSuccess}>
                  <Plus size={16} aria-hidden="true" />
                  {action}
                </Button>
              </header>
              {enabled && rules.isPending && (
                <p className="scalehot-empty" role="status">
                  Carregando regras…
                </p>
              )}
              {rules.isSuccess &&
                (items.length ? (
                  <ul className="divide-y divide-border">
                    {items.map((rule) => (
                      <li className="flex items-center justify-between gap-4 py-3" key={rule.id}>
                        <div>
                          <strong className="text-sm">{rule.label}</strong>
                          <p className="text-sm text-muted-foreground">
                            {ruleDescription(rule, accounts)}
                          </p>
                        </div>
                        <MoreActions
                          label={rule.label}
                          stop
                          onEdit={() => openRule(kind, rule)}
                          onRemove={() =>
                            confirm({ label: rule.label, id: rule.id, source: "rule" })
                          }
                        />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="scalehot-empty">Nenhuma regra ativa.</p>
                ))}
            </section>
          );
        })
      )}
      <Dialog
        open={Boolean(draft)}
        onOpenChange={(open) => {
          if (!open && !save.isPending) setDraft(undefined);
        }}
      >
        <DialogContent className="max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {draft?.type === "expense"
                ? draft.id
                  ? "Editar gasto"
                  : "Adicionar despesa"
                : draft?.id
                  ? "Editar regra"
                  : financialRuleSections.find(({ kind }) => kind === draft?.kind)?.action}
            </DialogTitle>
          </DialogHeader>
          {draft && (
            <form className="grid gap-4" onSubmit={submit}>
              {draft.type === "expense" ? (
                <ExpenseFields draft={draft} update={setDraft} categories={categories} />
              ) : (
                <RuleFields
                  draft={draft}
                  update={setDraft}
                  accounts={accounts}
                  products={catalog.data ?? []}
                />
              )}
              {(formError || save.error) && (
                <p role="alert" className="text-sm text-destructive">
                  {formError || save.error?.message}
                </p>
              )}
              <Button type="submit" disabled={save.isPending}>
                {save.isPending
                  ? "Salvando…"
                  : draft.type === "expense" && !draft.id
                    ? "Adicionar despesa"
                    : "Salvar"}
              </Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(confirming)}
        onOpenChange={(open) => {
          if (!open && !remove.isPending) setConfirming(undefined);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {confirming?.source === "unique"
                ? "Excluir gasto?"
                : "Desativar " + (confirming?.source === "rule" ? "regra?" : "gasto recorrente?")}
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {confirming?.source === "unique"
              ? "O valor será retirado do resultado do período."
              : "A alteração vale para os próximos lançamentos."}
          </p>
          {remove.error && (
            <p role="alert" className="text-sm text-destructive">
              {remove.error.message}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="outline"
              disabled={remove.isPending}
              onClick={() => setConfirming(undefined)}
            >
              Cancelar
            </Button>
            <Button
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => {
                if (confirming) remove.mutate(confirming);
              }}
            >
              {confirming?.source === "unique" ? "Excluir gasto" : "Desativar"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
