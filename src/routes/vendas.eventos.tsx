import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { usePlanAccess, usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { Activity } from "lucide-react";
import { SalesPageHeader } from "@/components/sales/SalesLayout";
import { salesOverview } from "@/lib/api/sales.functions";
import {
  readScaleHotEventQuality,
  type ScaleHotEventQuality,
} from "@/lib/api/scalehot-event-quality.functions";
import { getMetaAdsStatus } from "@/lib/api/tracking.functions";
import { META_QUALITY_PARAMETERS, metaQualityScore } from "@/lib/meta-ads/event-quality";
import { SCALEHOT_PERIODS, scaleHotDateRange } from "@/lib/scalehot-period";
import { SALES_PROVIDERS, salesMoney, type SaleKind, type SalesPeriod } from "@/lib/sales-events";

type Period = Exclude<SalesPeriod, "all">;
type EventType = "" | "Purchase" | SaleKind;

const kinds: Record<SaleKind, string> = {
  approved: "Venda aprovada",
  reversed: "Estorno",
  disputed: "Contestação",
};
const states: Record<ScaleHotEventQuality["events"][number]["state"], string> = {
  sent: "Recebido pela Meta",
  test_sent: "Teste recebido",
  failed: "Falha no envio",
  pending: "Aguardando envio",
  refunded: "Estornado antes do envio",
  unavailable: "Sem dados para envio",
};
const date = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Sao_Paulo",
});
const integer = new Intl.NumberFormat("pt-BR");
const parameters = Object.entries(META_QUALITY_PARAMETERS) as [
  keyof typeof META_QUALITY_PARAMETERS,
  string,
][];

export const Route = createFileRoute("/vendas/eventos")({
  head: () => ({ meta: [{ title: "Eventos e qualidade · Traqueamento avançado | Mousefy" }] }),
  component: Events,
});

function Events() {
  const { canExecute } = usePlanAccess();
  const { user, offsetMs } = usePlatformAccess();
  const [period, setPeriod] = useState<Period>("today");
  const [kind, setKind] = useState<EventType>("");
  const [account, setAccount] = useState("");
  const [pixel, setPixel] = useState("");
  const enabled = canExecute && Boolean(user);
  const range = scaleHotDateRange(period, new Date(Date.now() + offsetMs));
  const readReport = useServerFn(readScaleHotEventQuality);
  const readAccounts = useServerFn(getMetaAdsStatus);
  const metaAccounts = useQuery({
    queryKey: ["scalehot-event-accounts", user?.id],
    queryFn: () => readAccounts(),
    enabled,
    retry: false,
  });
  const all = useQuery({
    queryKey: ["scalehot-event-quality", user?.id, range, "", ""],
    queryFn: () => readReport({ data: { range } }),
    enabled,
    retry: false,
  });
  const filtered = useQuery({
    queryKey: ["scalehot-event-quality", user?.id, range, account, pixel],
    queryFn: () =>
      readReport({ data: { range, account: account || undefined, pixel: pixel || undefined } }),
    enabled: enabled && Boolean(account || pixel) && (!kind || kind === "Purchase"),
    retry: false,
  });
  const report = account || pixel ? filtered : all;
  const showMeta = !kind || kind === "Purchase";

  return (
    <div className="scalehot-dashboard">
      <SalesPageHeader
        icon={Activity}
        iconName="/vendas/eventos"
        title="Eventos & qualidade"
        subtitle="Acompanhe os eventos enviados à Meta, a cobertura dos parâmetros e os recebimentos dos gateways."
      />
      <div className="scalehot-filters grid-cols-1! sm:grid-cols-2! xl:grid-cols-4!">
        <label>
          Conta de anúncios Meta
          <select
            className="field"
            value={account}
            disabled={!showMeta}
            onChange={(event) => setAccount(event.target.value)}
          >
            <option value="">Todas as contas</option>
            <option value="without-campaign">Sem campanha identificada</option>
            {metaAccounts.data?.accounts.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Pixel
          <select
            className="field"
            value={pixel}
            disabled={!showMeta}
            onChange={(event) => setPixel(event.target.value)}
          >
            <option value="">Todos os pixels</option>
            {all.data?.pixels.map(({ id, label, dataset_id }) => (
              <option key={id} value={id}>
                {label} · {dataset_id}
              </option>
            ))}
          </select>
        </label>
        <label>
          Tipo de evento
          <select
            className="field"
            value={kind}
            onChange={(event) => setKind(event.target.value as EventType)}
          >
            <option value="">Todos os tipos</option>
            <option value="Purchase">Purchase (Meta)</option>
            {Object.entries(kinds).map(([id, label]) => (
              <option key={id} value={id}>
                {label} (gateway)
              </option>
            ))}
          </select>
        </label>
        <label>
          Período
          <select
            className="field"
            value={period}
            onChange={(event) => setPeriod(event.target.value as Period)}
          >
            {SCALEHOT_PERIODS.map(({ key, label }) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {metaAccounts.isError && showMeta && (
        <p className="text-sm text-muted-foreground" role="status">
          Não foi possível carregar as contas de anúncios conectadas.
        </p>
      )}
      {showMeta && (
        <>
          <QualityPanel
            data={report.data}
            pending={enabled && report.isPending}
            error={report.isError ? report.error.message : undefined}
          />
          <section className="sales-panel min-w-0 p-5">
            <h2 className="font-semibold">Eventos do Pixel e da API de Conversões</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Até 20 eventos mais recentes no período.
            </p>
            {report.data?.events.length ? (
              <div className="mt-3 overflow-x-auto">
                <table className="scalehot-table">
                  <thead>
                    <tr>
                      <th scope="col">Evento</th>
                      <th scope="col">Pixel</th>
                      <th scope="col">Data</th>
                      <th scope="col">Status</th>
                      <th scope="col">Valor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.data.events.map((event) => (
                      <tr key={event.id}>
                        <td>
                          Purchase{" "}
                          <small className="block text-muted-foreground">API de Conversões</small>
                        </td>
                        <td>
                          {event.pixel}{" "}
                          <small className="block text-muted-foreground">{event.dataset_id}</small>
                        </td>
                        <td className="whitespace-nowrap">
                          {date.format(new Date(event.occurred_at))}
                        </td>
                        <td>
                          {states[event.state]}
                          {event.state === "sent" && (
                            <small className="block text-muted-foreground">
                              {event.covered === null
                                ? "Cobertura sem medição"
                                : `${event.covered} de ${parameters.length} parâmetros`}
                            </small>
                          )}
                        </td>
                        <td className="whitespace-nowrap tabular-nums">
                          {salesMoney(Math.round(event.amount * 100))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="scalehot-empty" role="status">
                {report.isError
                  ? "Eventos indisponíveis."
                  : enabled && report.isPending
                    ? "Carregando eventos…"
                    : "Nenhum evento da Meta no período."}
              </p>
            )}
          </section>
        </>
      )}
      {kind !== "Purchase" && <GatewayEvents period={period} kind={kind} />}
    </div>
  );
}

function QualityPanel({
  data,
  pending,
  error,
}: {
  data: ScaleHotEventQuality | undefined;
  pending: boolean;
  error: string | undefined;
}) {
  const score = data ? metaQualityScore(data.sample, data.coverage) : null;
  const weakest =
    data && data.sample
      ? parameters.find(([field]) => (data.coverage[field] ?? 0) < data.sample)
      : undefined;
  return (
    <section className="sales-panel p-5">
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3">
        <div>
          <h2 className="font-semibold">Qualidade dos eventos</h2>
          <p className="mt-1 max-w-prose text-sm text-muted-foreground">
            Índice do Mousefy baseado na presença de {parameters.length} parâmetros nos envios de
            produção recebidos pela Meta.
          </p>
        </div>
        {score !== null && (
          <p className="whitespace-nowrap text-3xl font-semibold tabular-nums">
            {score} <span className="text-sm font-normal text-muted-foreground">/ 100</span>
          </p>
        )}
      </div>
      {error ? (
        <p className="mt-4 text-sm text-muted-foreground" role="alert">
          {error}
        </p>
      ) : pending ? (
        <p className="mt-4 text-sm text-muted-foreground" role="status">
          Carregando qualidade…
        </p>
      ) : score !== null && data ? (
        <>
          <p className="mt-4 text-sm tabular-nums">
            {data.sample === 1
              ? "1 evento na amostra"
              : integer.format(data.sample) + " eventos na amostra"}
          </p>
          {weakest && (
            <p className="mt-2 text-sm text-muted-foreground">
              Vale conferir a cobertura do parâmetro <strong>{weakest[1]}</strong> na integração do
              checkout.
            </p>
          )}
          <details className="mt-4 border-t border-border pt-3 text-sm">
            <summary className="cursor-pointer font-medium">Cobertura por parâmetro</summary>
            <dl className="mt-3 grid gap-x-8 gap-y-2 sm:grid-cols-2">
              {parameters.map(([field, label]) => (
                <div key={field} className="flex items-baseline justify-between gap-3">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="tabular-nums">
                    {Math.round((100 * (data.coverage[field] ?? 0)) / data.sample)}%
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        </>
      ) : (
        <div className="mt-4 space-y-2 text-sm text-muted-foreground">
          <p>Aguardando envios de produção com parâmetros mensurados.</p>
          <Link
            to="/vendas/conexoes"
            search={{ aba: "pixels" }}
            className="font-medium text-foreground underline underline-offset-4"
          >
            Ver configuração dos pixels
          </Link>
        </div>
      )}
    </section>
  );
}

function GatewayEvents({ period, kind }: { period: Period; kind: "" | SaleKind }) {
  const { canExecute } = usePlanAccess();
  const { user } = usePlatformAccess();
  const read = useServerFn(salesOverview);
  const enabled = canExecute && Boolean(user);
  const sales = useQuery({
    queryKey: ["scalehot-operation-sales", user?.id, period],
    queryFn: () => read({ data: { days: 30, period, provider: null } }),
    enabled,
  });
  const entries = sales.data?.recent.filter((event) => !kind || event.kind === kind);
  return (
    <section className="sales-panel min-w-0 p-5">
      <h2 className="font-semibold">Histórico de gateways</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Últimos 20 registros de pagamento no período.
      </p>
      {entries?.length ? (
        <div className="mt-3 overflow-x-auto">
          <table className="scalehot-table">
            <thead>
              <tr>
                <th scope="col">Evento</th>
                <th scope="col">Gateway</th>
                <th scope="col">Data</th>
                <th scope="col">Valor</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((event) => (
                <tr key={event.id}>
                  <td>{kinds[event.kind]}</td>
                  <td>{SALES_PROVIDERS[event.provider]}</td>
                  <td className="whitespace-nowrap">{date.format(new Date(event.occurred_at))}</td>
                  <td className="whitespace-nowrap tabular-nums">
                    {salesMoney(event.amount_cents)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="scalehot-empty" role={sales.isError ? "alert" : "status"}>
          {sales.isError
            ? "Não foi possível carregar o histórico de gateways."
            : enabled && sales.isPending
              ? "Carregando histórico…"
              : "Nenhum registro de gateway no período."}
        </p>
      )}
    </section>
  );
}
