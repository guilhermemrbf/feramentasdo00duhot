import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowUpRight,
  ChevronDown,
  CircleDashed,
  Clapperboard,
  Check,
  Clock3,
  Eye,
  Instagram,
  Trophy,
} from "lucide-react";
import {
  PublicationRow,
  RecentInstagramPublications,
} from "@/components/postkit/RecentInstagramPublications";
import { readConnectAgendaCache } from "@/lib/connect-agenda-cache";
import { upcomingInstagramStatus } from "@/lib/postkit-publication-status";
import { DashboardMetrics, type DashboardMetric } from "@/components/DashboardMetrics";
import { usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { canExecuteTools } from "@/lib/platform-access";
import {
  readPostkitConnectedAccounts,
  readPostkitDashboardWorkspace,
  readPostkitPerformance,
  readPostkitQueue,
  type UpcomingPostkitPublication,
} from "@/lib/postkit-dashboard-data";
import { postkitOverviewPeriod } from "@/lib/postkit-overview-period";
import type { SalesPeriod } from "@/lib/sales-events";

const numbers = new Intl.NumberFormat("pt-BR");
const displayNumber = (value: number | null | undefined) =>
  value == null ? "—" : numbers.format(value);

export function AutomaticPostOverview({
  period,
  salesMetrics,
}: {
  period: SalesPeriod;
  salesMetrics: DashboardMetric[];
}) {
  const { user, status } = usePlatformAccess();
  const canExecute = canExecuteTools(status);
  const workspaceQuery = useQuery({
    queryKey: ["mousehot-postkit-workspace", user?.id],
    queryFn: readPostkitDashboardWorkspace,
    enabled: Boolean(user) && canExecute,
  });
  const workspace = canExecute ? workspaceQuery.data : undefined;
  const connected = useQuery({
    queryKey: ["mousehot-postkit-accounts", user?.id, workspace?.id],
    queryFn: () => (workspace ? readPostkitConnectedAccounts(workspace.id) : null),
    enabled: Boolean(workspace),
    refetchInterval: 30_000,
  });
  const accountIds = (connected.data ?? []).map(({ id }) => id);
  const accounts = Object.fromEntries(
    (connected.data ?? []).map(({ id, username }) => [id, username]),
  );
  const queueEnabled = Boolean(workspace) && connected.isSuccess;
  const queued = useQuery({
    queryKey: ["mousehot-postkit-queue", user?.id, workspace?.id, accountIds],
    queryFn: () => (workspace ? readPostkitQueue(workspace.id, accountIds, 5, "reel") : null),
    enabled: queueEnabled,
    refetchInterval: 30_000,
  });
  const storyQueue = useQuery({
    queryKey: ["mousehot-postkit-story-queue", user?.id, workspace?.id, accountIds],
    queryFn: async () => {
      if (!workspace || !user) return null;
      const queue = await readPostkitQueue(workspace.id, accountIds, 5, "story");
      const localStories = (connected.data ?? []).flatMap(
        (account) => readConnectAgendaCache(user.id, workspace.id, account) ?? [],
      );
      return {
        ...queue,
        queued: queue.queued == null ? null : queue.queued + localStories.length,
        upcoming: [...queue.upcoming, ...localStories]
          .sort((a, b) => (a.scheduledAt ?? "\uffff").localeCompare(b.scheduledAt ?? "\uffff"))
          .slice(0, 5),
      };
    },
    enabled: queueEnabled && Boolean(user),
    refetchInterval: 30_000,
  });
  const performance = useQuery({
    queryKey: [
      "mousehot-postkit-performance",
      user?.id,
      workspace?.id,
      workspace?.timezone,
      period,
      accountIds,
    ],
    queryFn: () =>
      workspace
        ? readPostkitPerformance(
            workspace.id,
            postkitOverviewPeriod(workspace.timezone, period),
            accountIds,
          )
        : null,
    enabled: queueEnabled,
    refetchInterval: 30_000,
  });
  const data = performance.data;
  const queue = queued.data;
  const noWorkspace = !canExecute || (workspaceQuery.isSuccess && !workspace);
  const accountsPending =
    canExecute && (workspaceQuery.isPending || Boolean(workspace && connected.isPending));
  const accountsError = workspaceQuery.isError || connected.isError;
  const waiting = accountsPending || (queueEnabled && performance.isPending);
  const retry = () => {
    void workspaceQuery.refetch();
    if (workspace) {
      void connected.refetch();
      if (queueEnabled) {
        void performance.refetch();
        void queued.refetch();
        void storyQueue.refetch();
      }
    }
  };
  const metrics = [
    {
      label: "Visualizações de Reels",
      value: displayNumber(data?.views),
      hint:
        data?.views == null
          ? waiting
            ? "Carregando métricas…"
            : performance.isError || accountsError
              ? "Coleta indisponível"
              : "Sem visualizações coletadas no período"
          : `${displayNumber(data.measured)} de ${displayNumber(data.reels)} Reels com dados`,
      title: "Visualizações acumuladas até a última coleta dos Reels publicados no período.",
      icon: Eye,
      iconColor: "text-brand-red",
    },
    {
      label: "Reels publicados",
      value: displayNumber(noWorkspace ? 0 : data?.published),
      hint: "Publicados pelo Automatic Post",
      icon: Check,
      iconColor: "text-emerald-700 dark:text-emerald-400",
    },
    {
      label: period === "today" ? "Contas ativas hoje" : "Contas ativas",
      value: displayNumber(noWorkspace ? 0 : data?.active),
      hint:
        data?.connected == null && !noWorkspace
          ? "Contas com publicações no período"
          : `De ${displayNumber(noWorkspace ? 0 : data?.connected)} conectadas`,
      title: "Contas atualmente conectadas que publicaram pelo Automatic Post no período.",
      icon: Instagram,
      iconColor: "text-violet-700 dark:text-violet-400",
    },
    {
      label: "Posts na fila",
      value: displayNumber(
        noWorkspace
          ? 0
          : queue?.queued != null && storyQueue.data?.queued != null
            ? queue.queued + storyQueue.data.queued
            : undefined,
      ),
      hint: "Fila atual · agendados ou em processamento",
      icon: Clock3,
      iconColor: "text-sky-700 dark:text-sky-400",
    },
  ];

  return (
    <section className="space-y-4" aria-labelledby="overview-postkit">
      <header>
        <h2
          id="overview-postkit"
          className="font-display text-xl font-bold tracking-tight sm:text-2xl"
        >
          Indicadores da operação
        </h2>
        {workspace && <p className="mt-1 text-sm text-muted-foreground">{workspace.name}</p>}
      </header>
      <DashboardMetrics metrics={[...salesMetrics, ...metrics]} />
      {waiting && (
        <p className="sr-only" role="status">
          Atualizando métricas do Automatic Post…
        </p>
      )}
      {(accountsError ||
        performance.isError ||
        queued.isError ||
        storyQueue.isError ||
        storyQueue.data?.scheduleUnavailable ||
        queue?.scheduleUnavailable) && (
        <p
          role="status"
          className="rounded-lg border border-border bg-card p-3 text-sm text-muted-foreground"
        >
          Não foi possível atualizar todos os dados.{" "}
          <button
            type="button"
            onClick={retry}
            className="min-h-10 font-semibold text-brand-red underline underline-offset-4"
          >
            Tentar novamente
          </button>
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <PublicationQueue
          queue={queue}
          timezone={workspace?.timezone ?? "America/Sao_Paulo"}
          accounts={accounts}
          loading={accountsPending || (queueEnabled && queued.isPending)}
          error={accountsError || queued.isError}
          noWorkspace={noWorkspace}
        />
        <PublicationQueue
          stories
          queue={storyQueue.data}
          timezone={workspace?.timezone ?? "America/Sao_Paulo"}
          accounts={accounts}
          loading={accountsPending || (queueEnabled && storyQueue.isPending)}
          error={accountsError || storyQueue.isError}
          noWorkspace={noWorkspace}
        />
        <section
          className="min-w-0 rounded-2xl border border-border bg-card shadow-sm lg:col-span-2 xl:col-span-1"
          aria-labelledby="overview-postkit-rank"
        >
          <header className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 border-b border-border px-4">
            <h3
              id="overview-postkit-rank"
              className="flex items-center gap-2 text-sm font-bold sm:text-base"
            >
              <span className="grid size-9 place-items-center rounded-xl bg-amber-500/10 text-amber-800 dark:text-amber-300">
                <Trophy className="size-4" aria-hidden />
              </span>
              Contas com mais visualizações
            </h3>
            <Link
              to="/automacao-instagram"
              search={{ tab: "analytics" }}
              className="inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-brand-red hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary motion-safe:transition-colors"
            >
              Ver métricas <ArrowUpRight className="size-3.5" aria-hidden />
            </Link>
          </header>
          {data?.ranking.length ? (
            <>
              <p className="px-4 pt-3 text-xs text-muted-foreground">
                Visualizações acumuladas dos Reels publicados no período
              </p>
              <ol className="max-h-72 divide-y divide-border overflow-y-auto px-4">
                {data.ranking.map(({ id, username, views }, index) => (
                  <li
                    key={id}
                    className="grid min-h-11 grid-cols-[2ch_minmax(0,1fr)_auto] items-center gap-2 py-2 text-sm"
                  >
                    <span className="text-xs text-muted-foreground">{index + 1}</span>
                    <span className="truncate font-semibold" title={"@" + username}>
                      @{username}
                    </span>
                    <span className="font-semibold tabular-nums">{displayNumber(views)}</span>
                  </li>
                ))}
              </ol>
            </>
          ) : (
            <p className="grid min-h-36 place-items-center px-4 py-6 text-center text-sm text-muted-foreground">
              {waiting
                ? "Carregando métricas…"
                : accountsError || performance.isError
                  ? "Métricas indisponíveis agora."
                  : "Nenhuma conta com visualizações coletadas no período."}
            </p>
          )}
        </section>
      </div>
    </section>
  );
}

function PublicationQueue({
  stories = false,
  queue,
  timezone,
  accounts,
  loading,
  error,
  noWorkspace,
}: {
  stories?: boolean;
  queue: Awaited<ReturnType<typeof readPostkitQueue>> | null | undefined;
  timezone: string;
  accounts?: Record<string, string>;
  loading: boolean;
  error: boolean;
  noWorkspace: boolean;
}) {
  const id = stories ? "overview-story-queue" : "overview-postkit-queue";
  const Icon = stories ? CircleDashed : Clapperboard;
  const [next, ...rest] = queue?.upcoming ?? [];
  const failed = error || queue?.scheduleUnavailable;
  const row = (entry: UpcomingPostkitPublication, featured = false) => (
    <PublicationRow
      key={entry.key}
      featured={featured}
      username={entry.username ?? accounts?.[entry.accountId]}
      filename={entry.filename}
      kind={entry.kind}
      timezone={timezone}
      timestamp={entry.scheduledAt}
      status={upcomingInstagramStatus(entry.scheduledAt, entry.processing)}
    />
  );
  return (
    <section
      aria-labelledby={id}
      className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm motion-safe:transition-shadow hover:shadow-md"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-5 sm:pt-5">
        <h3 id={id} className="flex items-center gap-3 font-display text-xl font-semibold">
          <span
            className={
              stories
                ? "rounded-xl bg-violet-500/10 p-2.5 text-violet-700 dark:text-violet-300"
                : "rounded-xl bg-primary/10 p-2.5 text-brand-red"
            }
          >
            <Icon className="size-5" aria-hidden />
          </span>
          {stories ? "Stories" : "Reels"}
        </h3>
        {queue?.queued != null && !failed && (
          <p className="rounded-full border border-border bg-muted/50 px-2.5 py-1 text-xs font-medium tabular-nums text-muted-foreground">
            <strong className="font-semibold text-foreground">{displayNumber(queue.queued)}</strong>{" "}
            na fila
          </p>
        )}
      </header>
      <div className="px-4 pb-4 pt-5 sm:px-5">
        <h4 className="text-sm font-semibold">Próxima publicação</h4>
        {next ? (
          <>
            <ul className="mt-2">{row(next, true)}</ul>
            {rest.length > 0 && (
              <details className="group">
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md text-xs font-semibold text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
                  <ChevronDown
                    className="size-4 group-open:rotate-180 motion-safe:transition-transform"
                    aria-hidden
                  />
                  <span className="group-open:hidden">Ver mais {rest.length} na fila</span>
                  <span className="hidden group-open:inline">Recolher fila</span>
                </summary>
                <ul className="divide-y divide-border">{rest.map((entry) => row(entry))}</ul>
              </details>
            )}
          </>
        ) : (
          !failed && (
            <div className="mt-2 flex min-h-20 flex-col items-start justify-center gap-2 rounded-xl border border-dashed border-border px-3 py-4 text-sm text-muted-foreground">
              <p role="status">
                {loading
                  ? "Carregando a fila…"
                  : stories
                    ? "Nenhum Story agendado."
                    : "Nenhum Reel agendado."}
              </p>
              {!loading && !stories && (
                <Link
                  to="/automacao-instagram"
                  search={{ tab: noWorkspace ? "contas" : "fila" }}
                  className="inline-flex min-h-11 items-center font-semibold text-brand-red hover:underline focus-visible:outline-2"
                >
                  {noWorkspace ? "Abrir Automatic Post" : "Nova publicação"}
                </Link>
              )}
            </div>
          )
        )}
        {failed && (
          <p role="status" className="py-3 text-sm text-muted-foreground">
            Não foi possível carregar toda a fila.
          </p>
        )}
      </div>
      <RecentInstagramPublications
        entries={queue?.recentlyPublished ?? []}
        timezone={timezone}
        unavailable={!!(error || queue?.confirmationUnavailable)}
        loading={loading}
        heading="h4"
      />
      <Link
        to="/automacao-instagram"
        search={{ tab: stories ? "stories" : "publicacoes" }}
        className="group flex min-h-12 items-center justify-between gap-2 border-t border-border px-4 text-sm font-semibold text-brand-red hover:bg-primary/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary motion-safe:transition-colors sm:px-5"
      >
        {stories ? "Ver fila de Stories" : "Ver fila de Reels"}
        <ArrowUpRight
          className="size-4 shrink-0 motion-safe:transition-transform motion-safe:group-hover:-translate-y-0.5 motion-safe:group-hover:translate-x-0.5"
          aria-hidden
        />
      </Link>
    </section>
  );
}
