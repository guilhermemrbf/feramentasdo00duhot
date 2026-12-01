import { useState, type FormEvent } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import {
  type MetaHubContext,
  type MetaHubKind,
  type MetaHubPeriod,
} from "@/lib/tracking/meta-hub-navigation";
import { RefreshCw, Search } from "lucide-react";
import { usePlanAccess } from "@/components/access/PlatformAccessProvider";
import { getMetaHubRows } from "@/lib/api/tracking.functions";

type Period = MetaHubPeriod;
type Filters = {
  name: string;
  status: string;
  days: Period;
  account: string;
  campaign: string;
  adset: string;
};

const periodOptions = [
  { value: 1, label: "Hoje" },
  { value: 7, label: "Últimos 7 dias" },
  { value: 30, label: "Últimos 30 dias" },
  { value: 90, label: "Últimos 90 dias" },
] as const;

const sections = {
  campaigns: { title: "Campanhas", name: "Campanha", plural: "campanhas" },
  adsets: { title: "Conjuntos de anúncios", name: "Conjunto", plural: "conjuntos de anúncios" },
  ads: { title: "Anúncios", name: "Anúncio", plural: "anúncios" },
};

const statusLabels: Record<string, string> = {
  ACTIVE: "Ativo",
  PAUSED: "Pausado",
  ARCHIVED: "Arquivado",
  DELETED: "Excluído",
  CAMPAIGN_PAUSED: "Campanha pausada",
  ADSET_PAUSED: "Conjunto pausado",
  PENDING_REVIEW: "Em análise",
  IN_PROCESS: "Em processamento",
  WITH_ISSUES: "Com problemas",
  DISAPPROVED: "Reprovado",
};

const fieldClass =
  "min-h-11 w-full min-w-0 rounded-lg border border-border bg-background px-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50";
const labelClass = "grid min-w-0 content-start gap-1.5 text-sm text-muted-foreground";
const number = new Intl.NumberFormat("pt-BR");

function normalizeName(value: string) {
  return value.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/\p{M}/gu, "");
}

function labelForStatus(status: string) {
  return status ? (statusLabels[status] ?? status) : "—";
}

function useMetaRows(
  userId: string,
  kind: MetaHubKind,
  account: string,
  days: Period,
  campaign: string,
  enabled: boolean,
  adset = "",
) {
  const load = useServerFn(getMetaHubRows);
  return useInfiniteQuery({
    queryKey: ["scalehot-meta-hub", userId, kind, account, days, campaign, adset],
    queryFn: ({ pageParam }) =>
      load({
        data: {
          kind,
          account,
          days,
          after: pageParam,
          campaignId: campaign || undefined,
          adSetId: adset || undefined,
        },
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.next ?? undefined,
    enabled: enabled && Boolean(account),
    retry: false,
    refetchOnWindowFocus: false,
  });
}

type Account = { id: string; name: string; currency: string };

export function MetaHubTable({
  kind,
  userId,
  accounts,
  context,
  onApply,
}: {
  kind: MetaHubKind;
  userId: string;
  accounts: Account[];
  context: MetaHubContext;
  onApply: (context: MetaHubContext) => void;
}) {
  const { requirePlan } = usePlanAccess();
  const section = sections[kind];
  const hasCampaignFilter = kind !== "campaigns";
  const [initial] = useState<Filters>(() => ({
    name: context.name ?? "",
    status: context.status ?? "",
    days: context.days ?? 1,
    account: accounts.find(({ id }) => id === context.account)?.id ?? accounts[0]?.id ?? "",
    campaign: accounts.some(({ id }) => id === context.account) ? (context.campaign ?? "") : "",
    adset: accounts.some(({ id }) => id === context.account) ? (context.adset ?? "") : "",
  }));
  const [draft, setDraft] = useState(initial);
  const [applied, setApplied] = useState(initial);
  const account = accounts.find(({ id }) => id === applied.account) ?? accounts[0];
  const draftAccount = accounts.find(({ id }) => id === draft.account) ?? account;
  const campaign = account?.id === applied.account ? applied.campaign : "";
  const draftCampaign = draftAccount?.id === draft.account ? draft.campaign : "";
  const query = useMetaRows(
    userId,
    kind,
    account?.id ?? "",
    applied.days,
    campaign,
    true,
    applied.adset,
  );
  const campaigns = useMetaRows(
    userId,
    "campaigns",
    draftAccount?.id ?? "",
    1,
    "",
    hasCampaignFilter,
  );
  const availableCampaigns = new Map(
    campaigns.data?.pages.flatMap(({ rows }) => rows.map(({ id, name }) => [id, name] as const)),
  );
  const allRows = [
    ...new Map(
      (query.data?.pages.flatMap(({ rows }) => rows) ?? []).map((row) => [row.id, row]),
    ).values(),
  ];
  const statusOptions = new Set([
    "ACTIVE",
    "PAUSED",
    "ARCHIVED",
    applied.status,
    ...allRows.map(({ status }) => status),
  ]);
  const search = normalizeName(applied.name.trim());
  const rows = allRows.filter(
    (row) =>
      (!search || normalizeName(row.name).includes(search)) &&
      (!applied.status || row.status === applied.status),
  );
  const currency = query.data?.pages[0]?.currency ?? account?.currency;
  const amount =
    currency && /^[A-Z]{3}$/.test(currency)
      ? new Intl.NumberFormat("pt-BR", { style: "currency", currency })
      : number;

  type Metric = "spend" | "clicks" | "impressions" | "purchases" | "purchaseValue" | "checkouts";
  function total(field: Metric) {
    if (rows.some((row) => row[field] === null)) return null;
    return rows.reduce((sum, row) => sum + (row[field] ?? 0), 0);
  }
  const display = (value: number | null, format = number) =>
    value === null ? "—" : format.format(value);
  const rate = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 });
  const decimal = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
  function performance(
    spend: number | null,
    purchases: number | null,
    revenue: number | null,
    clicks: number | null,
    impressions: number | null,
  ) {
    const cpa = spend !== null && purchases !== null && purchases > 0 ? spend / purchases : null;
    const result = spend !== null && revenue !== null ? revenue - spend : null;
    const roi = result !== null && spend !== null && spend > 0 ? result / spend : null;
    const roas = revenue !== null && spend !== null && spend > 0 ? revenue / spend : null;
    const cpc = spend !== null && clicks !== null && clicks > 0 ? spend / clicks : null;
    const cpm =
      spend !== null && impressions !== null && impressions > 0
        ? (spend * 1000) / impressions
        : null;
    const ctr =
      clicks !== null && impressions !== null && impressions > 0 ? clicks / impressions : null;
    return { cpa, result, roi, roas, cpc, cpm, ctr };
  }
  const summary = performance(
    total("spend"),
    total("purchases"),
    total("purchaseValue"),
    total("clicks"),
    total("impressions"),
  );

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (requirePlan(event) && draftAccount) {
      setApplied({ ...draft, account: draftAccount.id, campaign: draftCampaign });
      if (
        context.account !== draftAccount.id ||
        (context.days ?? 1) !== draft.days ||
        (context.campaign ?? "") !== draftCampaign ||
        (context.adset ?? "") !== draft.adset ||
        (context.name ?? "") !== draft.name ||
        (context.status ?? "") !== draft.status
      ) {
        onApply({
          account: draftAccount.id,
          days: draft.days,
          campaign: draftCampaign || undefined,
          adset: draft.adset || undefined,
          name: draft.name || undefined,
          status: draft.status || undefined,
        });
      }
    }
  }

  function refresh() {
    if (!requirePlan()) return;
    void query.refetch();
    if (hasCampaignFilter) void campaigns.refetch();
  }

  return (
    <section className="sales-panel min-w-0 overflow-hidden" aria-labelledby="meta-hub-table">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div>
          <h2 className="text-lg font-semibold" id="meta-hub-table">
            {section.title}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Nomes e métricas vêm da conta de anúncios selecionada.
          </p>
          {campaign && (
            <p className="mt-1 text-sm text-muted-foreground">
              Campanha · {availableCampaigns.get(campaign) ?? campaign}
              {applied.adset && ` / Conjunto · ${applied.adset}`}
            </p>
          )}
        </div>
        <button
          type="button"
          className="sales-button sales-button-outline"
          disabled={!account || query.isFetching}
          onClick={refresh}
        >
          <RefreshCw aria-hidden="true" size={16} />
          {query.isFetching && !query.isFetchingNextPage ? "Atualizando…" : "Atualizar"}
        </button>
      </div>
      <form
        onSubmit={apply}
        className="grid grid-cols-1 items-end gap-3 border-y border-border bg-background/35 px-5 py-4 sm:grid-cols-2 xl:grid-cols-[minmax(10rem,1.2fr)_minmax(8rem,.8fr)_minmax(8rem,.8fr)_minmax(11rem,1.3fr)_minmax(11rem,1.3fr)_auto]"
      >
        <label className={labelClass}>
          {kind === "campaigns"
            ? "Buscar campanha"
            : kind === "adsets"
              ? "Buscar conjunto"
              : "Buscar anúncio"}
          <span className="relative">
            <Search
              size={16}
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              className={fieldClass + " pl-9"}
              type="search"
              placeholder="Filtrar por nome"
              maxLength={160}
              value={draft.name}
              onChange={({ target }) => {
                setDraft({ ...draft, name: target.value });
                setApplied({ ...applied, name: target.value });
              }}
            />
          </span>
        </label>
        <label className={labelClass}>
          Status
          <select
            className={fieldClass}
            value={draft.status}
            onChange={({ target }) => setDraft({ ...draft, status: target.value })}
          >
            <option value="">Todos</option>
            {[...statusOptions].filter(Boolean).map((status) => (
              <option key={status} value={status}>
                {labelForStatus(status)}
              </option>
            ))}
          </select>
        </label>
        <label className={labelClass}>
          Período
          <select
            className={fieldClass}
            value={draft.days}
            onChange={({ target }) => {
              const chosen = periodOptions.find(({ value }) => String(value) === target.value);
              if (chosen) setDraft({ ...draft, days: chosen.value });
            }}
          >
            {periodOptions.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className={labelClass}>
          Conta de anúncios
          <select
            className={fieldClass}
            value={draftAccount?.id ?? ""}
            onChange={({ target }) =>
              setDraft({ ...draft, account: target.value, campaign: "", adset: "" })
            }
          >
            {accounts.map(({ id, name, currency }) => (
              <option key={id} value={id}>
                {name} · {currency}
              </option>
            ))}
          </select>
        </label>
        {hasCampaignFilter && (
          <label className={labelClass}>
            Campanha
            <select
              className={fieldClass}
              value={draftCampaign}
              onChange={({ target }) => setDraft({ ...draft, campaign: target.value, adset: "" })}
              disabled={campaigns.isPending}
            >
              <option value="">{campaigns.isPending ? "Carregando…" : "Todas as campanhas"}</option>
              {draftCampaign && !availableCampaigns.has(draftCampaign) && (
                <option value={draftCampaign}>Campanha {draftCampaign}</option>
              )}
              {[...availableCampaigns].map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        {draft.adset && (
          <button
            type="button"
            className="sales-button sales-button-outline"
            onClick={() => {
              setDraft({ ...draft, adset: "" });
              setApplied({ ...applied, adset: "" });
              onApply({
                account: account?.id,
                days: applied.days,
                campaign: campaign || undefined,
              });
            }}
          >
            Ver todos os anúncios da campanha
          </button>
        )}
        <button type="submit" className="sales-button xl:col-start-6" disabled={!draftAccount}>
          Aplicar
        </button>
        {hasCampaignFilter && (campaigns.hasNextPage || campaigns.isError) && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm sm:col-span-full">
            {campaigns.isError && (
              <p role="alert" className="text-destructive">
                Não foi possível carregar as opções de campanha.
              </p>
            )}
            {campaigns.hasNextPage && (
              <button
                type="button"
                className="min-h-10 text-muted-foreground underline underline-offset-4 hover:text-foreground"
                disabled={campaigns.isFetching}
                onClick={() => {
                  if (requirePlan()) void campaigns.fetchNextPage();
                }}
              >
                {campaigns.isFetchingNextPage ? "Carregando campanhas…" : "Carregar mais campanhas"}
              </button>
            )}
          </div>
        )}
      </form>
      <div aria-busy={query.isFetching}>
        {query.isPending ? (
          <p className="scalehot-empty" role="status">
            Carregando {section.plural}…
          </p>
        ) : query.isError && !query.data ? (
          <p className="scalehot-empty text-destructive" role="alert">
            Não foi possível consultar {section.plural} na Meta. Tente atualizar.
          </p>
        ) : rows.length ? (
          <div
            className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-ring"
            role="region"
            aria-label={section.title}
            tabIndex={0}
          >
            <table className="scalehot-table tabular-nums">
              <thead>
                <tr>
                  <th scope="col">Status</th>
                  <th scope="col">{section.name}</th>
                  {hasCampaignFilter && <th scope="col">Campanha</th>}
                  {kind === "ads" && <th scope="col">Conjunto</th>}
                  <th scope="col" title="Compras atribuídas pela Meta">
                    Compras
                  </th>
                  <th scope="col" title="Gasto dividido pelas compras atribuídas">
                    CPA
                  </th>
                  <th scope="col">Gasto</th>
                  <th scope="col" title="Valor de compras atribuído pela Meta">
                    Receita Meta
                  </th>
                  <th scope="col" title="Receita Meta menos gasto em anúncios">
                    Resultado sobre mídia
                  </th>
                  <th scope="col" title="Resultado sobre mídia dividido pelo gasto">
                    ROI de mídia
                  </th>
                  <th scope="col" title="Receita Meta dividida pelo gasto">
                    ROAS Meta
                  </th>
                  <th scope="col">Checkouts iniciados</th>
                  <th scope="col">Cliques</th>
                  <th scope="col">Impressões</th>
                  <th scope="col" title="Custo por clique">
                    CPC
                  </th>
                  <th scope="col" title="Custo por mil impressões">
                    CPM
                  </th>
                  <th scope="col" title="Cliques divididos pelas impressões">
                    CTR
                  </th>
                  {kind !== "ads" && <th scope="col">Explorar</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const metrics = performance(
                    row.spend,
                    row.purchases,
                    row.purchaseValue,
                    row.clicks,
                    row.impressions,
                  );
                  return (
                    <tr key={row.id} className="hover:bg-secondary/40">
                      <td className="whitespace-nowrap">
                        <span
                          className={
                            row.status === "ACTIVE"
                              ? "rounded-full bg-emerald-500/15 px-2 py-1 text-xs text-emerald-300"
                              : "rounded-full border border-border bg-secondary px-2 py-1 text-xs"
                          }
                        >
                          {labelForStatus(row.status)}
                        </span>
                      </td>
                      <td className="min-w-44">
                        <strong className="font-medium wrap-anywhere">{row.name}</strong>
                        <span className="mt-1 block text-xs text-muted-foreground">
                          ID {row.id}
                        </span>
                      </td>
                      {hasCampaignFilter && (
                        <td className="min-w-32 wrap-anywhere">
                          {row.campaignId
                            ? (draftAccount?.id === account?.id &&
                                availableCampaigns.get(row.campaignId)) ||
                              row.campaignId
                            : "—"}
                        </td>
                      )}
                      {kind === "ads" && <td className="min-w-24">{row.adsetId ?? "—"}</td>}
                      <td>{display(row.purchases)}</td>
                      <td className="whitespace-nowrap">{display(metrics.cpa, amount)}</td>
                      <td className="whitespace-nowrap">
                        {row.spend === null ? "—" : amount.format(row.spend)}
                      </td>
                      <td className="whitespace-nowrap">{display(row.purchaseValue, amount)}</td>
                      <td className="whitespace-nowrap">{display(metrics.result, amount)}</td>
                      <td className="whitespace-nowrap">{display(metrics.roi, rate)}</td>
                      <td className="whitespace-nowrap">
                        {display(row.purchaseRoas ?? metrics.roas, decimal)}
                      </td>
                      <td>{display(row.checkouts)}</td>
                      <td className="whitespace-nowrap">
                        {row.clicks === null ? "—" : number.format(row.clicks)}
                      </td>
                      <td className="whitespace-nowrap">
                        {row.impressions === null ? "—" : number.format(row.impressions)}
                      </td>
                      <td className="whitespace-nowrap">
                        {display(row.cpc ?? metrics.cpc, amount)}
                      </td>
                      <td className="whitespace-nowrap">
                        {display(row.cpm ?? metrics.cpm, amount)}
                      </td>
                      <td className="whitespace-nowrap">
                        {display(row.ctr === null ? metrics.ctr : row.ctr / 100, rate)}
                      </td>
                      {kind !== "ads" && account && (
                        <td>
                          <div className="flex flex-wrap items-center gap-3 whitespace-nowrap">
                            {kind === "campaigns" && (
                              <Link
                                to="/vendas/meta"
                                search={{
                                  tab: "adsets",
                                  account: account.id,
                                  days: applied.days,
                                  campaign: row.id,
                                }}
                                className="inline-flex min-h-10 items-center text-sm text-primary hover:underline"
                              >
                                Ver conjuntos<span className="sr-only"> de {row.name}</span>
                              </Link>
                            )}
                            <Link
                              to="/vendas/meta"
                              search={{
                                tab: "ads",
                                account: account.id,
                                days: applied.days,
                                campaign: kind === "campaigns" ? row.id : row.campaignId,
                                adset: kind === "adsets" ? row.id : undefined,
                              }}
                              className="inline-flex min-h-10 items-center text-sm text-primary hover:underline"
                            >
                              {kind === "campaigns"
                                ? "Ver todos os anúncios"
                                : "Ver anúncios do conjunto"}
                              <span className="sr-only"> de {row.name}</span>
                            </Link>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t border-border bg-secondary/45 font-semibold">
                <tr>
                  <th scope="row" colSpan={2 + Number(hasCampaignFilter) + Number(kind === "ads")}>
                    {rows.length} {section.plural}
                    {query.hasNextPage ? " nesta seleção carregada" : ""}
                  </th>
                  <td>{display(total("purchases"))}</td>
                  <td>{display(summary.cpa, amount)}</td>
                  <td>{display(total("spend"), amount)}</td>
                  <td>{display(total("purchaseValue"), amount)}</td>
                  <td>{display(summary.result, amount)}</td>
                  <td>{display(summary.roi, rate)}</td>
                  <td>{display(summary.roas, decimal)}</td>
                  <td>{display(total("checkouts"))}</td>
                  <td>{display(total("clicks"))}</td>
                  <td>{display(total("impressions"))}</td>
                  <td>{display(summary.cpc, amount)}</td>
                  <td>{display(summary.cpm, amount)}</td>
                  <td>{display(summary.ctr, rate)}</td>
                  {kind !== "ads" && <td />}
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <p className="scalehot-empty" role="status">
            {search || applied.status || campaign
              ? `Nenhum resultado para os filtros aplicados${query.hasNextPage ? " nos dados carregados" : ""}.`
              : `A Meta não retornou ${section.plural} para esta conta.`}
          </p>
        )}
        {query.data && query.isError && (
          <p role="alert" className="px-5 py-3 text-sm text-destructive">
            {query.isFetchNextPageError
              ? "Não foi possível carregar mais resultados. Tente novamente."
              : "Não foi possível atualizar os resultados. Os dados anteriores continuam na tabela."}
          </p>
        )}
        {query.hasNextPage && (
          <div className="flex justify-center px-5 py-4">
            <button
              type="button"
              className="sales-button sales-button-outline"
              disabled={query.isFetching}
              onClick={() => {
                if (requirePlan()) void query.fetchNextPage();
              }}
            >
              {query.isFetchingNextPage ? "Carregando…" : "Carregar mais"}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
