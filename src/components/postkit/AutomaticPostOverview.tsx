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
import { mousefyConnectAgendaKey } from "@/lib/mousefy-connect-extension";
import { upcomingInstagramStatus } from "@/lib/postkit-publication-status";
import { DashboardMetrics, type DashboardMetric } from "@/components/DashboardMetrics";
import { usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { canExecuteTools } from "@/lib/platform-access";
import {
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
  const queued = useQuery({
    queryKey: ["mousehot-postkit-queue", user?.id, workspace?.id],
    queryFn: () => (workspace ? readPostkitQueue(workspace.id, 5, "reel") : null),
    enabled: Boolean(workspace),
    refetchInterval: 30_000,
  });
  const storyQueue = useQuery({
    queryKey: ["mousehot-postkit-story-queue", user?.id, workspace?.id],
    queryFn: async () => {
      if (!workspace || !user) return null;
      const queue = await readPostkitQueue(workspace.id, 5, "story");
      if (status !== "admin") return queue;
      try {
        const cached = JSON.parse(
          localStorage.getItem(mousefyConnectAgendaKey(user.id, workspace.id)) ?? "null",
        ) as { accountId?: unknown; username?: unknown; stories?: unknown } | null;
        if (!cached || typeof cached.accountId !== "string" || !Array.isArray(cached.stories)) {
          return queue;
        }
        const { accountId } = cached;
        const username = typeof cached.username === "string" ? cached.username : undefined;
        const localStories = (cached.stories as Array<{ scheduledAt?: unknown; mediaName?: unknown } | null>)
          .flatMap<UpcomingPostkitPublication>((story) => {
            if (typeof story?.mediaName !== "string" || typeof story.scheduledAt !== "string" ||
                !(Date.parse(story.scheduledAt) > Date.now())) return [];
            return [{
              key: `connect:${accountId}:${story.scheduledAt}`,
              scheduledAt: story.scheduledAt,
              filename: story.mediaName,
              accountId,
              username,
              kind: "Story",
              processing: false,
            }];
          });
        return {
          ...queue,
          queued: queue.queued == null ? null : queue.queued + localStories.length,
          upcoming: [...queue.upcoming, ...localStories]
            .sort((a, b) => (a.scheduledAt ?? "\uffff").localeCompare(b.scheduledAt ?? "\uffff"))
            .slice(0, 5),
        };
      } catch {
        return queue;
      }
    },
    enabled: Boolean(workspace && user),
    refetchInterval: 30_000,
  });
  const performance = useQuery({
    queryKey: [
      "mousehot-postkit-performance",
      user?.id,
      workspace?.id,
      workspace?.timezone,
      period,
    ],
    queryFn: () =>
      workspace
        ? readPostkitPerformance(workspace.id, postkitOverviewPeriod(workspace.timezone, period))
        : null,
    enabled: Boolean(workspace),
    refetchInterval: 30_000,
  });
  const data = performance.data;
  const queue = queued.data;
  const noWorkspace = !canExecute || (workspaceQuery.isSuccess && !workspace);
  const waiting =
    canExecute && (workspaceQuery.isPending || (Boolean(workspace) && performance.isPending));
  const retry = () => {
    void workspaceQuery.refetch();
    if (workspace) {
      void performance.refetch();
      void queued.refetch();
      void storyQueue.refetch();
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
            : performance.isError || workspaceQuery.isError
              ? "Coleta indisponível"
              : "Sem visualizações coletadas no período"
          : `${displayNumber(data.measured)} de ${displayNumber(data.reels)} Reels com dados`,
      title: "Visualizações acumuladas até a última coleta dos Reels publicados no período.",
      icon: Eye,
    },
    {
      label: "Reels publicados",
      value: displayNumber(noWorkspace ? 0 : data?.published),
      hint: "Publicados pelo Automatic Post",
      icon: Check,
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
    },
    {
      label: "Posts na fila",
      value: displayNumber(noWorkspace ? 0 :
        queue?.queued != null && storyQueue.data?.queued != null
          ? queue.queued + storyQueue.data.queued : undefined),
      hint: "Fila atual · agendados ou em processamento",
      icon: Clock3,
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
      {(workspaceQuery.isError ||
        performance.isError ||
        queued.isError || storyQueue.isError || storyQueue.data?.scheduleUnavailable ||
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
      <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
        <PublicationQueue
          queue={queue}
          timezone={workspace?.timezone ?? "America/Sao_Paulo"}
          accounts={data?.accountNames}
          loading={
            canExecute && (workspaceQuery.isPending || Boolean(workspace && queued.isPending))
          }
          error={workspaceQuery.isError || queued.isError}
          noWorkspace={noWorkspace}
        />
        <PublicationQueue
          stories
          queue={storyQueue.data}
          timezone={workspace?.timezone ?? "America/Sao_Paulo"}
          accounts={data?.accountNames}
          loading={
            canExecute && (workspaceQuery.isPending || Boolean(workspace && storyQueue.isPending))
          }
          error={workspaceQuery.isError || storyQueue.isError}
          noWorkspace={noWorkspace}
        />
        <section
          className="min-w-0 rounded-xl border border-border bg-card"
          aria-labelledby="overview-postkit-rank"
        >
          <header className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 border-b border-border px-4">
            <h3
              id="overview-postkit-rank"
              className="flex items-center gap-2 text-sm font-bold sm:text-base"
            >
              <Trophy className="size-4 text-brand-red" aria-hidden /> Top contas
            </h3>
            <Link
              to="/automacao-instagram"
              search={{ tab: "analytics" }}
              className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-brand-red hover:underline"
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
                : workspaceQuery.isError || performance.isError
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
      className="flex min-w-0 flex-col rounded-2xl border border-border bg-card"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5">
        <h3 id={id} className="flex items-center gap-3 font-display text-xl font-semibold">
          <span
            className={
              stories
                ? "rounded-xl bg-orange-500/10 p-2.5 text-orange-700 dark:text-orange-400"
                : "rounded-xl bg-primary/10 p-2.5 text-brand-red"
            }
          >
            <Icon className="size-5" aria-hidden />
          </span>
          {stories ? "Stories" : "Reels"}
        </h3>
        {queue?.queued != null && !failed && (
          <p className="text-sm text-muted-foreground">
            <strong className="font-display text-lg tabular-nums text-foreground">
              {displayNumber(queue.queued)}
            </strong>{" "}
            na fila
          </p>
        )}
      </header>
      <div className="px-5 pt-5 pb-4">
        <h4 className="text-sm font-semibold">Próxima publicação</h4>
        {next ? (
          <>
            <ul>{row(next, true)}</ul>
            {rest.length > 0 && (
              <details className="group">
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-xs font-semibold text-muted-foreground hover:text-foreground focus-visible:outline-2 [&::-webkit-details-marker]:hidden">
                  <ChevronDown className="size-4 group-open:rotate-180" aria-hidden />
                  <span className="group-open:hidden">Ver mais {rest.length} na fila</span>
                  <span className="hidden group-open:inline">Recolher fila</span>
                </summary>
                <ul className="divide-y divide-border">{rest.map((entry) => row(entry))}</ul>
              </details>
            )}
          </>
        ) : (
          !failed && (
            <div className="flex min-h-24 flex-col items-start justify-center gap-2 text-sm text-muted-foreground">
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
      />
      <Link
        to="/automacao-instagram"
        search={{ tab: stories ? "stories" : "publicacoes" }}
        className="flex min-h-13 items-center justify-between rounded-b-2xl border-t border-border px-5 text-sm font-semibold transition-colors hover:bg-muted focus-visible:outline-2 motion-reduce:transition-none"
      >
        {stories ? "Ver fila de Stories" : "Ver fila de Reels"}
        <ArrowUpRight className="size-5 text-brand-red" aria-hidden />
      </Link>
    </section>
  );
}
