import { createFileRoute, Link } from "@tanstack/react-router";
import { MetaAdsConnection } from "@/components/sales/MetaAdsConnection";
import { NavIcon } from "@/components/NavIcon";
import { SalesPageHeader } from "@/components/sales/SalesLayout";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { usePlanAccess, usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { getMetaAdsStatus, getMetaHubPages } from "@/lib/api/tracking.functions";
import { MetaBilling } from "@/components/sales/MetaBilling";
import { MetaHubTable } from "@/components/sales/MetaHubTable";
import {
  metaHubContext,
  type MetaHubContext,
  type MetaHubKind,
} from "@/lib/tracking/meta-hub-navigation";
import {
  BriefcaseBusiness,
  Facebook,
  Wallet,
  Folder,
  Layers,
  Megaphone,
  RefreshCw,
  PanelsTopLeft,
} from "lucide-react";

const tabs = [
  { id: "accounts", label: "Contas", icon: BriefcaseBusiness },
  { id: "campaigns", label: "Campanhas", icon: Folder },
  { id: "adsets", label: "Conjuntos", icon: Layers },
  { id: "ads", label: "Anúncios", icon: Megaphone },
  { id: "pages", label: "Páginas", icon: PanelsTopLeft },
  { id: "billing", label: "Cobrança", icon: Wallet },
] as const;
type MetaSearch = MetaHubContext & {
  tab: (typeof tabs)[number]["id"];
  meta?: string;
  metaLink?: string;
};
const pageEngagement = new Intl.NumberFormat("pt-BR");

export const Route = createFileRoute("/vendas/meta")({
  head: () => ({ meta: [{ title: "Meta · Traqueamento avançado | Mousefy" }] }),
  validateSearch: (search: Record<string, unknown>): MetaSearch => ({
    tab: tabs.find((item) => item.id === search.tab)?.id ?? "accounts",
    ...metaHubContext(tabs.find((item) => item.id === search.tab)?.id ?? "accounts", search),
    meta: typeof search.meta === "string" && search.meta.length <= 64 ? search.meta : undefined,
    metaLink:
      typeof search.metaLink === "string" && /^[0-9]{10}\.[A-Za-z0-9_-]{43}$/.test(search.metaLink)
        ? search.metaLink
        : undefined,
  }),
  component: MetaPage,
});

function MetaPage() {
  const { tab, meta, metaLink, ...context } = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <div className="scalehot-dashboard">
      <SalesPageHeader
        icon={Facebook}
        iconName="/vendas/meta"
        title="Meta"
        subtitle="Acompanhe suas contas, campanhas, conjuntos, anúncios e Páginas da Meta."
      />
      <nav
        className="flex min-w-0 overflow-x-auto border-b border-border"
        aria-label="Seções de anúncios Meta"
      >
        {tabs.map(({ id, label, icon: Icon }) => (
          <Link
            to="/vendas/meta"
            search={{
              tab: id,
              ...metaHubContext(id, { ...context, name: undefined, status: undefined }),
            }}
            className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 whitespace-nowrap border-b-2 border-transparent px-4 text-sm font-semibold text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring aria-[current=page]:border-primary aria-[current=page]:text-foreground"
            key={id}
            aria-current={id === tab ? "page" : undefined}
          >
            <NavIcon name="/vendas/meta" icon={Icon} size="small" /> {label}
          </Link>
        ))}
      </nav>
      {tab === "accounts" ? (
        <MetaAdsConnection hub result={meta} handoff={metaLink} />
      ) : (
        <MetaHubSection
          key={tab}
          tab={tab}
          context={context}
          onApply={(next) => void navigate({ search: { tab, ...metaHubContext(tab, next) } })}
        />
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

function MetaHubSection({
  tab,
  context,
  onApply,
}: {
  tab: MetaHubKind | "pages" | "billing";
  context: MetaHubContext;
  onApply: (context: MetaHubContext) => void;
}) {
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
    if (tab === "billing" && data.accounts.length) {
      return <MetaBilling key={user.id} accounts={data.accounts} />;
    }
    if (tab === "pages") return <MetaPages key={user.id} userId={user.id} />;
    if (tab !== "billing" && data.accounts.length) {
      return (
        <MetaHubTable
          key={user.id + JSON.stringify(context)}
          kind={tab}
          userId={user.id}
          accounts={data.accounts}
          context={context}
          onApply={onApply}
        />
      );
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
