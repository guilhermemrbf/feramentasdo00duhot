import { createFileRoute, Link } from "@tanstack/react-router";
import { MetaAdsConnection } from "@/components/sales/MetaAdsConnection";
import { SalesPageHeader } from "@/components/sales/SalesLayout";
import { TrackingReport } from "@/components/sales/TrackingReport";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { usePlanAccess, usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { getMetaAdsStatus, getMetaHubPages, trackingOverview } from "@/lib/api/tracking.functions";
import { MetaHubTable, type MetaHubKind } from "@/components/sales/MetaHubTable";
import { ChevronDown, RefreshCw } from "lucide-react";
import { useState } from "react";
import "@/components/sales/tracking-report.css";

const tabs = [
  { id: "accounts", label: "Contas" },
  { id: "campaigns", label: "Campanhas" },
  { id: "adsets", label: "Conjuntos" },
  { id: "ads", label: "Anúncios" },
  { id: "pages", label: "Páginas" },
] as const;
type MetaSearch = { tab: (typeof tabs)[number]["id"]; meta?: string; metaLink?: string };
const pageEngagement = new Intl.NumberFormat("pt-BR");

export const Route = createFileRoute("/vendas/meta")({
  head: () => ({ meta: [{ title: "Meta · Traqueamento avançado | Mousefy" }] }),
  validateSearch: (search: Record<string, unknown>): MetaSearch => ({
    tab: tabs.find((item) => item.id === search.tab)?.id ?? "accounts",
    meta: typeof search.meta === "string" && search.meta.length <= 64 ? search.meta : undefined,
    metaLink:
      typeof search.metaLink === "string" && /^[0-9]{10}\.[A-Za-z0-9_-]{43}$/.test(search.metaLink)
        ? search.metaLink
        : undefined,
  }),
  component: MetaPage,
});

function MetaPage() {
  const { tab, meta, metaLink } = Route.useSearch();
  return (
    <div className="scalehot-dashboard">
      <SalesPageHeader
        title="Meta"
        subtitle="Acompanhe suas contas, campanhas, conjuntos, anúncios e Páginas da Meta."
      />
      <nav className="scalehot-tabs" aria-label="Seções de anúncios Meta">
        {tabs.map(({ id, label }) => (
          <Link
            to="/vendas/meta"
            search={{ tab: id }}
            key={id}
            aria-current={id === tab ? "page" : undefined}
          >
            {label}
          </Link>
        ))}
      </nav>
      {tab === "accounts" ? (
        <MetaAdsConnection hub result={meta} handoff={metaLink} />
      ) : (
        <MetaHubSection key={tab} tab={tab} />
      )}
      {(tab === "campaigns" || tab === "ads") && (
        <AttributionSection key={tab} breakdown={tab === "ads" ? "ad" : "campaign"} />
      )}
    </div>
  );
}

function AccountsLink({ children, pages }: { children: string; pages?: boolean }) {
  return (
    <Link
      to="/vendas/meta"
      search={{ tab: "accounts", meta: pages ? "pages" : undefined }}
      className="sales-button sales-button-outline"
    >
      {children}
    </Link>
  );
}

function MetaHubSection({ tab }: { tab: MetaHubKind | "pages" }) {
  const { user, isLoading, isSessionLoading } = usePlatformAccess();
  const { canExecute, requirePlan } = usePlanAccess();
  const getStatus = useServerFn(getMetaAdsStatus);
  const connection = useQuery({
    queryKey: ["scalehot-meta-ads", user?.id],
    queryFn: () => getStatus(),
    enabled: canExecute && Boolean(user),
  });
  const title = tabs.find(({ id }) => id === tab)?.label;
  const data = connection.data;
  if (user && canExecute && data?.status === "connected") {
    if (tab === "pages") return <MetaPages key={user.id} userId={user.id} />;
    if (data.accounts.length) {
      return <MetaHubTable key={user.id} kind={tab} userId={user.id} accounts={data.accounts} />;
    }
  }
  return (
    <section className="sales-panel space-y-3 p-5" aria-labelledby="meta-hub-section">
      <h2 className="text-lg font-semibold" id="meta-hub-section">
        {title}
      </h2>
      {isSessionLoading || isLoading || (canExecute && user && connection.isPending) ? (
        <p role="status" className="text-sm text-muted-foreground">
          Verificando conexão…
        </p>
      ) : !canExecute ? (
        <>
          <p className="text-sm text-muted-foreground">
            Ative seu acesso para consultar dados da Meta.
          </p>
          <button type="button" className="sales-button" onClick={requirePlan}>
            Consultar dados
          </button>
        </>
      ) : connection.isError ? (
        <>
          <p role="alert" className="text-sm text-destructive">
            Não foi possível verificar a conexão com a Meta.
          </p>
          <button
            type="button"
            className="sales-button sales-button-outline"
            onClick={() => {
              if (requirePlan()) void connection.refetch();
            }}
          >
            Tentar novamente
          </button>
        </>
      ) : data?.status === "unconfigured" ? (
        <p className="text-sm text-muted-foreground">
          A conexão com a Meta aguarda a configuração do app neste ambiente.
        </p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {data?.status === "expired"
              ? "A autorização expirou. Reconecte sua conta para continuar."
              : data?.status === "connected"
                ? "Ative uma conta de anúncios na aba Contas para consultar esta seção."
                : "Conecte uma conta da Meta para consultar esta seção."}
          </p>
          <AccountsLink>Ir para Contas</AccountsLink>
        </>
      )}
    </section>
  );
}

function MetaPages({ userId }: { userId: string }) {
  const { requirePlan } = usePlanAccess();
  const load = useServerFn(getMetaHubPages);
  const query = useQuery({
    queryKey: ["scalehot-meta-hub", userId, "pages"],
    queryFn: () => load(),
    retry: false,
  });
  return (
    <section className="sales-panel overflow-hidden" aria-labelledby="meta-hub-pages">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <h2 className="text-lg font-semibold" id="meta-hub-pages">
          Páginas
        </h2>
        <button
          type="button"
          className="sales-button sales-button-outline"
          disabled={query.isFetching}
          onClick={() => {
            if (requirePlan()) void query.refetch();
          }}
        >
          <RefreshCw aria-hidden="true" size={16} />
          {query.isFetching ? "Atualizando…" : "Atualizar"}
        </button>
      </div>
      <div className="border-t border-border">
        {query.isPending ? (
          <p className="scalehot-empty" role="status">
            Carregando Páginas…
          </p>
        ) : query.isError ? (
          <p className="scalehot-empty text-destructive" role="alert">
            Não foi possível consultar as Páginas. Tente atualizar.
          </p>
        ) : (
          <div className="divide-y divide-border">
            {query.data.pages.length > 0 && (
              <div
                className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-ring"
                role="region"
                aria-label="Páginas autorizadas"
                tabIndex={0}
              >
                <table className="scalehot-table tabular-nums">
                  <thead>
                    <tr>
                      <th scope="col">Página</th>
                      <th scope="col">Engajamento · 7 dias</th>
                    </tr>
                  </thead>
                  <tbody>
                    {query.data.pages.map(({ id, name, engagement7d }) => (
                      <tr key={id}>
                        <td>
                          <strong className="font-medium wrap-anywhere">{name}</strong>
                          <span className="mt-1 block text-xs text-muted-foreground">ID {id}</span>
                        </td>
                        <td>
                          {typeof engagement7d === "number"
                            ? pageEngagement.format(engagement7d)
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {query.data.needsPermission && (
              <div className="space-y-3 p-5">
                <p className="text-sm text-muted-foreground">
                  Autorize o acesso às suas Páginas do Facebook pela aba Contas.
                </p>
                <AccountsLink pages>Autorizar Páginas</AccountsLink>
              </div>
            )}
            {!query.data.pages.length && !query.data.needsPermission && (
              <p className="scalehot-empty" role="status">
                Nenhuma Página foi autorizada nesta conexão.
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function AttributionSection({ breakdown }: { breakdown: "campaign" | "ad" }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="sales-panel group" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-[inherit] px-5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        Atribuição de vendas no Mousefy
        <ChevronDown
          size={16}
          aria-hidden="true"
          className="text-muted-foreground group-open:rotate-180"
        />
      </summary>
      {open && (
        <div className="border-t border-border p-3 sm:p-5">
          <MetaAttribution breakdown={breakdown} />
        </div>
      )}
    </details>
  );
}

function MetaAttribution({ breakdown }: { breakdown: "campaign" | "ad" }) {
  const { user } = usePlatformAccess();
  const { canExecute, requirePlan } = usePlanAccess();
  const navigate = Route.useNavigate();
  const [days, setDays] = useState<7 | 14 | 30>(30);
  const load = useServerFn(trackingOverview);
  const query = useQuery({
    queryKey: ["sales-tracking", user?.id, days, breakdown],
    enabled: canExecute && Boolean(user),
    queryFn: () => load({ data: { days, breakdown } }),
  });
  const data = query.data;
  const rows = data?.campaigns.filter(({ source }) =>
    /^(meta|fb|ig|facebook|instagram)$/i.test(source ?? ""),
  );
  return (
    <div className="tracking-workspace">
      <TrackingReport
        data={data && rows && { ...data, campaigns: rows }}
        pending={canExecute && query.isPending}
        error={query.isError}
        refresh={() => {
          if (requirePlan()) void query.refetch();
        }}
        refreshing={query.isFetching}
        days={days}
        changeDays={setDays}
        breakdown={breakdown}
        changeBreakdown={(next) =>
          void navigate({ search: { tab: next === "ad" ? "ads" : "campaigns" } })
        }
      />
      <p className="mt-3 text-sm text-muted-foreground">
        A tabela filtra campanhas atribuídas à Meta. Os totais e o gráfico abrangem todas as
        origens.
      </p>
    </div>
  );
}
