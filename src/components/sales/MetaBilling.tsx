import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowUpRight } from "lucide-react";
import { WorkspaceSelect } from "@/components/ui/workspace-select";
import {
  getMetaAccountBilling,
  getMetaBillingMonitor,
  setMetaBillingMonitor,
} from "@/lib/api/tracking.functions";
import { forecastMetaBilling, type MetaBillingMode } from "@/lib/tracking/meta-billing";

type Account = { id: string; name: string };
const modes = [
  { value: "automatic", label: "Cobrança automática" },
  { value: "prepaid", label: "Saldo pré-pago" },
  { value: "monthly", label: "Faturamento mensal" },
];

function BillingDetails({ account }: { account: string }) {
  const read = useServerFn(getMetaAccountBilling);
  const query = useQuery({
    queryKey: ["scalehot-meta-billing", account],
    queryFn: () => read({ data: { account } }),
    staleTime: 60_000,
    retry: false,
  });
  const readMonitor = useServerFn(getMetaBillingMonitor);
  const saveMonitor = useServerFn(setMetaBillingMonitor);
  const monitor = useQuery({
    queryKey: ["scalehot-meta-billing-monitor", account],
    queryFn: () => readMonitor({ data: { account } }),
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: false,
  });
  const save = useMutation({
    mutationFn: (data: { mode: MetaBillingMode; manualMinor: number | null; enabled: boolean }) =>
      saveMonitor({ data: { account, ...data } }),
    onSuccess: () => void monitor.refetch(),
  });
  const saved = monitor.data?.settings;
  const data = query.data ?? saved?.latest;
  const [mode, setMode] = useState<MetaBillingMode>("automatic");
  const [manual, setManual] = useState("");
  const [enabled, setEnabled] = useState(false);
  const factor = 10 ** (data?.decimalPlaces ?? 2);
  const decimals = data?.decimalPlaces ?? 2;
  const savedMode = saved?.mode;
  const savedEnabled = saved?.enabled;
  const savedAmount = saved?.manual_minor;
  const savedCurrency = saved?.manual_currency;
  useEffect(() => {
    if (savedMode === undefined || savedEnabled === undefined) return;
    setMode(savedMode);
    setEnabled(savedEnabled);
    setManual(
      savedAmount == null || savedCurrency !== data?.currency
        ? ""
        : (savedAmount / factor).toFixed(decimals).replace(".", ","),
    );
  }, [savedMode, savedEnabled, savedAmount, savedCurrency, data?.currency, factor, decimals]);

  if (!data)
    return (
      <div className="space-y-2" role="status">
        <p>{query.isPending ? "Consultando a Meta…" : query.error?.message}</p>
        {query.isError && (
          <button
            type="button"
            className="sales-button sales-button-outline"
            onClick={() => void query.refetch()}
          >
            Tentar novamente
          </button>
        )}
      </div>
    );

  const amount = (value: number | null) =>
    value === null || !data.currency
      ? "Indisponível"
      : new Intl.NumberFormat("pt-BR", { style: "currency", currency: data.currency }).format(
          value / factor,
        );
  const decimal = manual.trim().replace(",", ".");
  const parsed = /^\d{1,12}(\.\d{1,3})?$/.test(decimal)
    ? Math.round(Number(decimal) * factor)
    : null;
  const forecast = forecastMetaBilling({
    mode,
    dueMinor: data.dueMinor,
    manualMinor: parsed,
    dailySpendMinor: data.dailySpendMinor,
  });
  const capReached =
    data.spendCapMinor !== null && data.spentMinor !== null
      ? Math.min(100, Math.round((data.spentMinor / data.spendCapMinor) * 100))
      : null;

  return (
    <div className="space-y-4">
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {(
          [
            ["Valor devido à Meta", amount(data.dueMinor)],
            ["Limite total de gastos", amount(data.spendCapMinor)],
            ["Gasto acumulado da conta", amount(data.spentMinor)],
            ["Média diária de 3 dias completos", amount(data.dailySpendMinor)],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="rounded-lg border border-border p-3">
            <dt className="text-sm text-muted-foreground">{label}</dt>
            <dd className="mt-1 font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted-foreground">
        Leitura da Meta em{" "}
        {new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(
          new Date(data.checkedAt),
        )}
        {data.business && ` · ${data.business}`}
        {capReached !== null && ` · ${capReached}% do limite total de gastos`}
      </p>
      <div className="rounded-lg border border-border p-4">
        <h3 className="font-semibold">Estimar cobrança ou autonomia</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Use o valor observado no Gerenciador de Anúncios. A estimativa depende do gasto recente e
          o valor informado vale para esta consulta.
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <span className="text-sm">Modalidade</span>
            <WorkspaceSelect
              label="Modalidade de faturamento"
              value={mode}
              options={modes}
              onValueChange={(value) => {
                if (value === "automatic" || value === "prepaid" || value === "monthly") {
                  setMode(value);
                  setManual("");
                }
              }}
            />
          </div>
          {mode !== "monthly" && (
            <label className="space-y-1 text-sm">
              <span>
                {mode === "prepaid" ? "Saldo pré-pago observado" : "Limite de cobrança observado"} (
                {data.currency ?? "moeda da conta"})
              </span>
              <input
                className="field w-full"
                inputMode="decimal"
                placeholder="0,00"
                value={manual}
                onChange={(event) => setManual(event.target.value)}
              />
            </label>
          )}
        </div>
        {manual && parsed === null && (
          <p className="mt-2 text-sm text-destructive">Informe um valor válido.</p>
        )}
        <div className="mt-3 text-sm" role="status">
          {mode === "monthly" ? (
            <p>Consulte a data da próxima fatura no Gerenciador de Anúncios.</p>
          ) : (
            parsed !== null && (
              <>
                {forecast.percent !== null && (
                  <p>
                    {forecast.percent.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}% do
                    limite informado · Restam {amount(forecast.remainingMinor)}.
                  </p>
                )}
                <p>
                  {forecast.hours === null
                    ? "Sem dados suficientes para estimar o tempo."
                    : forecast.hours === 0
                      ? mode === "automatic"
                        ? "Limite informado atingido. Confira a cobrança na Meta."
                        : "O saldo informado está zerado."
                      : `Estimativa de ${forecast.hours.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} h com o gasto recente.`}
                </p>
              </>
            )
          )}
        </div>
      </div>
      <section className="space-y-3 rounded-lg border border-border p-4">
        <div>
          <h3 className="font-semibold">Alertas preventivos no painel</h3>
          <p className="text-sm text-muted-foreground">
            Quando ativo, o servidor verifica o limite informado, a autonomia pré-paga e o limite
            total de gastos de forma periódica. Um alerta de limite indica risco de cobrança ou
            interrupção e precisa ser conferido na Meta.
          </p>
        </div>
        {saved?.manual_at && saved.manual_minor !== null && (
          <p className="text-xs text-muted-foreground">
            Valor manual confirmado em {new Date(saved.manual_at).toLocaleString("pt-BR")}.
          </p>
        )}
        {saved && saved.failures > 0 && (
          <p role="status" className="text-sm text-destructive">
            A última leitura automática falhou. O histórico anterior continua disponível.
          </p>
        )}
        {saved?.enabled && !saved.latest && !saved.failures && (
          <p className="text-sm text-muted-foreground">Aguardando a primeira leitura automática.</p>
        )}
        {saved?.latest && (
          <p className="text-xs text-muted-foreground">
            Última leitura automática em {new Date(saved.latest.checkedAt).toLocaleString("pt-BR")}.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(event) => setEnabled(event.target.checked)}
            />
            Ativar monitoramento automático
          </label>
          <button
            type="button"
            className="sales-button sales-button-outline"
            disabled={
              save.isPending ||
              monitor.isPending ||
              monitor.isError ||
              Boolean(manual && parsed === null)
            }
            onClick={() => save.mutate({ mode, manualMinor: parsed, enabled })}
          >
            {save.isPending ? "Salvando…" : "Salvar monitoramento"}
          </button>
        </div>
        {(monitor.isError || save.isError) && (
          <p role="alert" className="text-sm text-destructive">
            {save.error?.message ?? monitor.error?.message}
          </p>
        )}
        {save.isSuccess && (
          <p role="status" className="text-sm text-success">
            Monitoramento salvo.
          </p>
        )}
        {monitor.data?.alerts.length ? (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {monitor.data.alerts.map((alert) => (
              <li key={alert.id} className="space-y-1 p-3 text-sm">
                <p className="font-medium">
                  {alert.mode === "prepaid"
                    ? `Autonomia estimada de até ${alert.level} h`
                    : alert.mode === "spend_cap"
                      ? `Limite total de gastos · faixa de ${alert.level}%`
                      : `Cobrança automática · faixa de ${alert.level}% do limite informado`}
                </p>
                <p className="text-muted-foreground">
                  {new Date(alert.occurred_at).toLocaleString("pt-BR")} ·{" "}
                  {alert.resolved_at ? "Faixa superada ou normalizada" : "Em acompanhamento"}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          monitor.isSuccess && (
            <p className="text-sm text-muted-foreground">
              Nenhum alerta registrado para esta conta.
            </p>
          )
        )}
      </section>
      {query.isRefetchError && (
        <p role="status" className="text-sm text-destructive">
          A atualização falhou. Confira o horário da leitura exibida.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          className="sales-button sales-button-outline"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          {query.isFetching ? "Atualizando…" : "Atualizar leitura"}
        </button>
        <a
          className="inline-flex items-center gap-1 text-sm font-semibold text-info hover:underline"
          href={`https://adsmanager.facebook.com/adsmanager/manage/billing?act=${account.slice(4)}`}
          target="_blank"
          rel="noreferrer"
        >
          Conferir cobrança na Meta <ArrowUpRight size={14} aria-hidden />
        </a>
      </div>
    </div>
  );
}

export function MetaBilling({ accounts }: { accounts: Account[] }) {
  const [account, setAccount] = useState("");
  const selected = accounts.some(({ id }) => id === account) ? account : "";
  return (
    <section className="sales-panel space-y-4 p-5" aria-labelledby="meta-billing-title">
      <header className="space-y-1">
        <h2 className="text-lg font-semibold" id="meta-billing-title">
          Cobrança das contas Meta
        </h2>
        <p className="text-sm text-muted-foreground">
          Consulte o valor devido e o limite total de gastos. Para estimar a próxima cobrança,
          informe o limite de cobrança separado.
        </p>
      </header>
      <div className="max-w-sm">
        <WorkspaceSelect
          label="Conta para consultar cobrança"
          value={selected}
          onValueChange={setAccount}
          options={[
            { value: "", label: "Selecione a conta de anúncios" },
            ...accounts.map(({ id, name }) => ({ value: id, label: name })),
          ]}
        />
      </div>
      {selected && <BillingDetails key={selected} account={selected} />}
    </section>
  );
}
