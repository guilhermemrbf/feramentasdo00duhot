import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  Clock3,
  Eye,
  Instagram,
  Images,
  Video,
  Activity,
  Trophy,
} from "lucide-react";
import { InstagramAccountCards } from "./InstagramAccountCards";
import type { InstagramAnalyticsReport } from "./InstagramAnalytics";
import { getInstagramWorkspaceApp } from "@/lib/api/instagram-workspace-app.functions";
import type { InstagramConnectionDetailsAccount } from "./InstagramConnectionDetails";
import { supabase } from "@/integrations/supabase/client";
import { calendarDateInZone, zonedDateTimeToIso } from "@/lib/scheduling";
import type { PostkitDatabase } from "@/lib/postkit-database";
import {
  readPostkitConnectedAccounts,
  readPostkitPerformance,
  readPostkitQueue,
  type UpcomingPostkitPublication,
} from "@/lib/postkit-dashboard-data";
import { usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { requestMousefyConnect } from "@/lib/mousefy-connect-extension";
import { connectAgendaPublications, readConnectAgendaCache } from "@/lib/connect-agenda-cache";
import { PublicationRow, RecentInstagramPublications } from "./RecentInstagramPublications";
import { upcomingInstagramStatus } from "@/lib/postkit-publication-status";

const database = supabase as unknown as SupabaseClient<PostkitDatabase>;

type WorkspaceAppStatus = Awaited<ReturnType<typeof getInstagramWorkspaceApp>>;
const instagramOnboardingSteps = [
  "Conecte uma conta profissional do Instagram",
  "Adicione seu primeiro vídeo",
  "Agende uma publicação",
  "Confira a primeira publicação no ar",
] as const;

function InstagramFirstSteps({
  steps,
  onHide,
}: {
  steps: Array<{
    title: string;
    done: boolean;
    description?: string;
    action?: string;
    run?: () => void;
    onGuide?: () => void;
  }>;
  onHide: () => void;
}) {
  const completed = steps.filter((step) => step.done).length;

  return (
    <section
      aria-labelledby="instagram-first-steps"
      className="rounded-2xl border border-border bg-card p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="instagram-first-steps" className="font-display text-lg font-semibold">
            Primeiros passos
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Conecte sua conta, publique o primeiro conteúdo e acompanhe a operação no Mousefy.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs font-medium">
          <progress
            value={completed}
            max={steps.length}
            aria-label="Progresso dos primeiros passos"
            className="h-2 w-24 accent-primary sm:w-36"
          />
          {completed} de {steps.length}
          <button
            type="button"
            onClick={onHide}
            className="min-h-10 rounded-md px-2 text-xs text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            Ocultar primeiros passos
          </button>
        </div>
      </div>
      <ol className="mt-3 divide-y divide-border">
        {steps.map(({ title, done, description, action, run, onGuide }, index) => (
          <li
            key={title}
            className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 py-3 sm:grid-cols-[auto_minmax(0,1fr)_auto]"
          >
            <span
              className={
                done
                  ? "grid size-7 place-items-center rounded-full bg-emerald-500/10 text-emerald-300"
                  : "grid size-7 place-items-center rounded-full border border-border text-xs text-muted-foreground"
              }
            >
              {done ? <Check className="size-4" role="img" aria-label="Concluído" /> : index + 1}
            </span>
            <div>
              <p className="text-sm font-medium">{title}</p>
              {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
            </div>
            {((!done && action) || onGuide) && (
              <div className="col-start-2 flex flex-wrap items-center gap-2 sm:col-start-auto sm:justify-end">
                {onGuide && (
                  <button
                    type="button"
                    onClick={onGuide}
                    className="min-h-10 rounded-md px-2 text-sm font-medium text-brand-red hover:bg-primary/10"
                  >
                    Ver guia
                  </button>
                )}
                {!done && action && (
                  <button
                    type="button"
                    onClick={run}
                    disabled={!run}
                    className="min-h-10 rounded-lg border border-primary/40 bg-primary/10 px-3 text-sm font-semibold text-brand-red hover:bg-primary/20 disabled:cursor-not-allowed disabled:border-border disabled:bg-transparent disabled:text-muted-foreground"
                  >
                    {action}
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
const numbers = new Intl.NumberFormat("pt-BR");
const showNumber = (value: number | null | undefined) =>
  value == null ? "—" : numbers.format(value);

const periods = [
  { id: "today", label: "Hoje", days: 0 },
  { id: "yesterday", label: "Ontem", days: 1 },
  { id: "week", label: "7 dias", days: 6 },
  { id: "month", label: "30 dias", days: 29 },
] as const;
type Period = (typeof periods)[number] | { id: "custom"; start: string; end: string };

function periodBounds(timezone: string, period: Period) {
  if (period.id === "custom") {
    const tomorrow = new Date(period.end + "T00:00:00Z");
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    return {
      start: zonedDateTimeToIso(period.start, "00:00", timezone),
      end: zonedDateTimeToIso(tomorrow.toISOString().slice(0, 10), "00:00", timezone),
    };
  }
  const now = new Date();
  const boundary = (offset: number) =>
    zonedDateTimeToIso(calendarDateInZone(timezone, offset, now), "00:00", timezone);
  return { start: boundary(-period.days), end: boundary(period.id === "yesterday" ? 0 : 1) };
}

function PublicationCard({
  id,
  title,
  icon: Icon,
  action,
  onOpen,
  isStory = false,
  pending,
  scheduled,
  published,
}: {
  id: string;
  title: string;
  icon: typeof Video;
  action: string;
  onOpen?: () => void;
  isStory?: boolean;
  pending?: number | null;
  scheduled: ReactNode;
  published: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-sm motion-safe:transition-shadow hover:shadow-md"
    >
      <header className="flex flex-wrap items-center gap-3 px-4 pt-4 sm:px-5 sm:pt-5">
        <span
          className={`grid size-10 shrink-0 place-items-center rounded-xl ${
            isStory
              ? "bg-violet-500/10 text-violet-700 dark:text-violet-300"
              : "bg-primary/10 text-brand-red"
          }`}
        >
          <Icon className="size-5" aria-hidden />
        </span>
        <h2 id={id} className="min-w-0 flex-1 font-display text-lg font-semibold">
          {title}
        </h2>
        {pending != null && (
          <span className="rounded-full border border-border bg-muted/50 px-2.5 py-1 text-xs font-medium tabular-nums text-muted-foreground">
            {showNumber(pending)} na fila
          </span>
        )}
      </header>
      <div className="px-4 pb-4 pt-5 sm:px-5">
        <h3 className="text-sm font-semibold">Próxima publicação</h3>
        {scheduled}
      </div>
      {published}
      {onOpen && (
        <button
          type="button"
          onClick={onOpen}
          className="group flex min-h-12 items-center justify-between gap-2 border-t border-border px-4 text-left text-sm font-semibold text-brand-red hover:bg-primary/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary motion-safe:transition-colors sm:px-5"
        >
          {action}
          <ArrowRight
            className="size-4 shrink-0 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5"
            aria-hidden
          />
        </button>
      )}
    </section>
  );
}

export function InstagramDashboard({
  workspaceId,
  timezone,
  accounts,
  videoCounts,
  onOpenAccount,
  refreshKey,
  onAccounts,
  onAccountGuide,
  onLibrary,
  onSchedule,
  onQueue,
  onStories,
  onHistory,
  onAnalytics,
  appMode,
  platformAppConfigured,
  onAppSetup,
  visiting = false,
  quickActions,
}: {
  workspaceId: string;
  timezone: string;
  accounts: InstagramConnectionDetailsAccount[];
  videoCounts?: ReadonlyMap<string, number>;
  onOpenAccount?: (id: string) => void;
  refreshKey: number;
  onAccounts?: () => void;
  onAccountGuide?: () => void;
  onLibrary?: () => void;
  onSchedule?: () => void;
  onQueue?: () => void;
  onStories?: () => void;
  onHistory?: () => void;
  onAnalytics?: () => void;
  appMode: WorkspaceAppStatus["mode"];
  platformAppConfigured?: boolean;
  onAppSetup?: (guideStep?: number) => void;
  visiting?: boolean;
  quickActions?: ReactNode;
}) {
  const { user } = usePlatformAccess();
  const [period, setPeriod] = useState<Period>(periods[0]);
  const [choosingDates, setChoosingDates] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const preferenceKey = "mousehot.instagram.first-steps:" + workspaceId;
  const periodKey = period.id === "custom" ? period.start + "/" + period.end : period.id;
  const today = calendarDateInZone(timezone);

  useEffect(() => {
    try {
      setDismissed(window.localStorage.getItem(preferenceKey) === "hidden");
    } catch {
      setDismissed(false);
    }
  }, [preferenceKey]);

  const toggleFirstSteps = () => {
    const next = !dismissed;
    setDismissed(next);
    try {
      window.localStorage.setItem(preferenceKey, next ? "hidden" : "shown");
    } catch {
      // This preference still applies until the page closes.
    }
  };

  const connected = useQuery({
    enabled: !visiting,
    queryKey: ["mousehot-instagram-dashboard-accounts", user?.id, workspaceId, refreshKey],
    queryFn: () => readPostkitConnectedAccounts(workspaceId),
    refetchInterval: 30_000,
    refetchIntervalInBackground: true,
    retry: false,
  });
  const accountIds = (connected.data ?? []).map(({ id }) => id);
  const connectedAccountIds = new Set(accountIds);
  const report = useQuery({
    enabled: !visiting && connected.isSuccess,
    queryKey: [
      "mousehot-instagram-dashboard",
      user?.id,
      workspaceId,
      timezone,
      periodKey,
      accountIds,
      refreshKey,
    ],
    refetchInterval: 30_000,
    refetchIntervalInBackground: true,
    retry: false,
    queryFn: async () => {
      const { start, end } = periodBounds(timezone, period);
      const emptyCount = () => Promise.resolve({ count: 0, error: null });
      const posts = () =>
        supabase
          .from("posts")
          .select("id", { count: "exact", head: true })
          .eq("workspace_id", workspaceId)
          .in("instagram_account_id", accountIds);
      const publishedInPeriod = () =>
        posts().eq("status", "published").gte("published_at", start).lt("published_at", end);
      const [
        reels,
        stories,
        published,
        allPublished,
        attention,
        reelInventory,
        analytics,
        performance,
      ] = await Promise.all([
        readPostkitQueue(workspaceId, accountIds, 4, "reel"),
        readPostkitQueue(workspaceId, accountIds, 4, "story"),
        accountIds.length ? publishedInPeriod() : emptyCount(),
        accountIds.length ? posts().eq("status", "published") : emptyCount(),
        accountIds.length
          ? posts()
              .in("status", ["failed", "needs_review"])
              .gte("updated_at", start)
              .lt("updated_at", end)
          : emptyCount(),
        accountIds.length
          ? database
              .from("media_assets")
              .select("id", { count: "exact", head: true })
              .eq("workspace_id", workspaceId)
              .in("reel_account_id", accountIds)
              .is("archived_at", null)
              .in("mime_type", ["video/mp4", "video/quicktime"])
              .in("status", ["uploaded", "ready"])
          : emptyCount(),
        accountIds.length
          ? database.rpc("get_instagram_analytics", {
              p_workspace: workspaceId,
              p_account: null,
              p_start: start,
              p_end: end,
              p_page: 0,
            })
          : Promise.resolve({ data: null, error: null }),
        readPostkitPerformance(workspaceId, { start, end }, accountIds).catch(() => null),
      ]);
      const incomplete =
        [published, allPublished, attention, reelInventory, analytics].some(({ error }) =>
          Boolean(error),
        ) ||
        !performance ||
        reels.scheduleUnavailable ||
        stories.scheduleUnavailable ||
        reels.confirmationUnavailable ||
        stories.confirmationUnavailable;
      return {
        period: periodKey,
        reels,
        stories,
        queued:
          reels.queued == null || stories.queued == null ? null : reels.queued + stories.queued,
        published: published.count,
        allPublished: allPublished.count,
        reelsPublished: performance?.published,
        needsAttention: attention.count,
        videoCount: reelInventory.count,
        analytics: analytics.data
          ? (analytics.data as unknown as InstagramAnalyticsReport)
          : undefined,
        performance,
        analyticsUnavailable: Boolean(analytics.error) || !performance,
        incomplete,
      };
    },
  });
  const connectAccounts =
    visiting || !user
      ? []
      : (connected.data ?? []).filter(
          (account) => readConnectAgendaCache(user.id, workspaceId, account) !== null,
        );
  const connectAgenda = useQuery({
    queryKey: [
      "mousehot-instagram-connect-agenda",
      user?.id,
      workspaceId,
      connectAccounts.map((account) => account.id).sort(),
      refreshKey,
    ],
    enabled: Boolean(user && connectAccounts.length),
    retry: false,
    refetchInterval: 30_000,
    queryFn: async (): Promise<UpcomingPostkitPublication[]> => {
      if (!user) return [];
      const groups = await Promise.all(
        connectAccounts.map(async (account) => {
          try {
            const scheduled = await requestMousefyConnect<
              Array<{ mediaName: string; scheduledAt: string }>
            >({
              kind: "meta-pilot-scheduled",
              actorId: user.id,
              workspaceId,
              accountId: account.id,
            });
            return connectAgendaPublications(account, scheduled);
          } catch {
            return readConnectAgendaCache(user.id, workspaceId, account) ?? [];
          }
        }),
      );
      return groups.flat();
    },
  });
  const data = report.data;
  const periodData = data?.period === periodKey ? data : undefined;
  const error = connected.isError || report.isError || Boolean(periodData?.incomplete);
  const accountCount = visiting ? 0 : connected.data?.length;
  const videoCount = visiting ? 0 : data?.videoCount;
  const visibleAccounts = accounts.filter(({ id }) => connectedAccountIds.has(id));

  const steps = [
    ...(appMode === "missing" || appMode === "own"
      ? [
          {
            title: "Cadastre seu aplicativo da Meta",
            done: appMode === "own",
            description: "Siga o tutorial com capturas para vincular o app da sua operação.",
            action: visiting ? "Ver passo a passo" : "Cadastrar app Meta",
            run: onAppSetup,
            onGuide: appMode === "own" ? onAppSetup : undefined,
          },
        ]
      : []),
    {
      title: instagramOnboardingSteps[0],
      done: !!accountCount,
      description:
        accountCount === 0
          ? "Siga o passo a passo para escolher o perfil e confirmar a conexão."
          : undefined,
      action: "Conectar Instagram",
      run: onAccounts,
      onGuide: onAccountGuide,
    },
    {
      title: instagramOnboardingSteps[1],
      done: !!videoCount,
      description: videoCount === 0 ? "Envie seus Reels para a biblioteca do Mousefy." : undefined,
      action: "Adicionar vídeo",
      run: accountCount ? onLibrary : undefined,
    },
    {
      title: instagramOnboardingSteps[2],
      done: (data?.queued ?? 0) > 0 || (data?.allPublished ?? 0) > 0,
      description:
        (data?.queued ?? 0) === 0 && (data?.allPublished ?? 0) === 0
          ? "Escolha os vídeos e defina quando o Mousefy deve publicar."
          : undefined,
      action: "Agendar Reel",
      run: accountCount && videoCount ? onSchedule : undefined,
    },
    {
      title: instagramOnboardingSteps[3],
      done: !!data?.allPublished,
      description: !data?.allPublished
        ? "Acompanhe o resultado da publicação pela fila e pelo histórico."
        : undefined,
      action: "Ver fila",
      run: onQueue,
    },
  ];
  const reelMetrics = periodData?.performance;
  const analyticsProfiles = (data?.analytics?.profiles ?? []).filter(({ id }) =>
    connectedAccountIds.has(id),
  );
  const reelStatsByAccount = new Map(
    analyticsProfiles.map(({ id, reel_views, reels }) => [
      id,
      { views: reel_views, published: reels },
    ]),
  );
  const rankedAccounts = analyticsProfiles
    .flatMap(({ id, username, reel_views, measured, reels }) =>
      reel_views == null ? [] : [{ id, username, views: reel_views, measured, reels }],
    )
    .sort((a, b) => b.views - a.views || a.username.localeCompare(b.username, "pt-BR"))
    .slice(0, 4);
  const storyQueue = [...(data?.stories.upcoming ?? []), ...(connectAgenda.data ?? [])]
    .sort((a, b) => (a.scheduledAt ?? "\uffff").localeCompare(b.scheduledAt ?? "\uffff"))
    .slice(0, 4);
  const metrics = [
    {
      label: "Visualizações de Reels",
      value: reelMetrics?.views,
      note:
        reelMetrics?.views != null
          ? `${reelMetrics.measured} de ${reelMetrics.reels} Reels publicados no período com dados`
          : periodData?.analyticsUnavailable
            ? "Falha ao ler as métricas"
            : "Sem visualizações coletadas para este período",
      icon: Eye,
      tone: "coral",
    },
    {
      label: "Publicações no período",
      value: periodData?.published,
      note:
        data?.allPublished != null
          ? `${showNumber(data.allPublished)} publicadas pelo Mousefy no total`
          : "Publicações pelo Mousefy",
      detail: `${showNumber(periodData?.reelsPublished)} Reels publicados no período`,
      icon: CheckCircle2,
      tone: "success",
    },
    {
      label: "Contas conectadas",
      value: accountCount,
      note: "Disponíveis para publicar",
      icon: Instagram,
      tone: "violet",
    },
    {
      label: "Publicações na fila",
      value: data?.queued == null ? null : data.queued + (connectAgenda.data?.length ?? 0),
      note: "Agendadas ou em processamento",
      icon: Clock3,
      tone: "info",
    },
    {
      label: "Vídeos na biblioteca",
      value: videoCount,
      note: "Vídeos de Reels disponíveis",
      icon: Video,
      tone: "coral",
    },
  ];
  function renderUpcoming(
    entries: UpcomingPostkitPublication[],
    empty: string,
    unavailable?: boolean,
    loading = false,
  ) {
    const [next, ...rest] = entries;
    const renderRow = (entry: UpcomingPostkitPublication, featured = false) => (
      <PublicationRow
        key={entry.key}
        username={
          entry.username ?? connected.data?.find(({ id }) => id === entry.accountId)?.username
        }
        filename={entry.filename}
        kind={entry.kind}
        timezone={timezone}
        timestamp={entry.scheduledAt}
        status={upcomingInstagramStatus(entry.scheduledAt, entry.processing)}
        featured={featured}
      />
    );
    return (
      <>
        {next && <ul className="mt-2">{renderRow(next, true)}</ul>}
        {rest.length > 0 && (
          <details className="group mt-1">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-md text-xs font-semibold text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden">
              <ChevronDown
                className="size-4 group-open:rotate-180 motion-safe:transition-transform"
                aria-hidden
              />
              <span className="group-open:hidden">Ver mais {rest.length} na fila</span>
              <span className="hidden group-open:inline">Recolher fila</span>
            </summary>
            <ul className="divide-y divide-border">{rest.map((entry) => renderRow(entry))}</ul>
          </details>
        )}
        {(!next || unavailable) && (
          <p
            className="mt-2 rounded-xl border border-dashed border-border px-3 py-4 text-sm text-muted-foreground"
            role="status"
          >
            {unavailable || connected.isError || report.isError
              ? "Não foi possível carregar toda a programação."
              : (!data && !visiting) || loading
                ? "Carregando a programação…"
                : empty}
          </p>
        )}
      </>
    );
  }

  const publicationsLoading =
    !visiting && (connected.isPending || (connected.isSuccess && report.isPending));

  return (
    <div className="space-y-5 sm:space-y-6">
      {appMode === "legacy" && (
        <div className="flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-3 text-sm">
          <Instagram className="size-4 shrink-0 text-brand-red" aria-hidden />
          {platformAppConfigured
            ? "Conexão Instagram usando a integração oficial do Mousefy."
            : "A configuração da conexão do Instagram está incompleta no servidor."}
        </div>
      )}
      {(appMode === "missing" ||
        accountCount === 0 ||
        (data && !steps.every(({ done }) => done))) &&
        (dismissed ? (
          <button
            type="button"
            onClick={toggleFirstSteps}
            className="min-h-10 rounded-lg border border-border px-3 text-sm font-semibold hover:bg-secondary"
          >
            Mostrar primeiros passos
          </button>
        ) : (
          <InstagramFirstSteps steps={steps} onHide={toggleFirstSteps} />
        ))}
      <section aria-labelledby="instagram-overview-summary" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2
              id="instagram-overview-summary"
              className="font-display text-xl font-semibold tracking-tight sm:text-2xl"
            >
              Resumo da operação
            </h2>
            {data && !error && (
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <Activity className="size-3.5 text-emerald-400" aria-hidden /> Atualiza a cada 30 s
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Período do resumo">
            {periods.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={period.id === item.id}
                onClick={() => {
                  setChoosingDates(false);
                  if (period.id !== item.id) {
                    setPeriod(item);
                  }
                }}
                className="filter-chip"
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              aria-expanded={choosingDates}
              aria-controls="instagram-custom-period"
              aria-pressed={period.id === "custom"}
              onClick={() => setChoosingDates((value) => !value)}
              className="filter-chip"
            >
              Personalizado
            </button>
          </div>
        </div>
        {choosingDates && (
          <form
            id="instagram-custom-period"
            className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-card p-3"
            onSubmit={(event) => {
              event.preventDefault();
              const values = new FormData(event.currentTarget);
              const start = String(values.get("start"));
              const end = String(values.get("end"));
              if (start > end) {
                const input = event.currentTarget.elements.namedItem("end") as HTMLInputElement;
                input.setCustomValidity("Informe uma data final igual ou posterior à inicial.");
                input.reportValidity();
                return;
              }
              setPeriod({ id: "custom", start, end });
              setChoosingDates(false);
            }}
            onInput={(event) => {
              const input = event.currentTarget.elements.namedItem("end") as HTMLInputElement;
              input.setCustomValidity("");
            }}
          >
            <label className="grid gap-1 text-sm">
              Data inicial
              <input
                type="date"
                name="start"
                required
                max={today}
                defaultValue={period.id === "custom" ? period.start : today}
                className="min-h-10 rounded-md border border-border bg-background px-2"
              />
            </label>
            <label className="grid gap-1 text-sm">
              Data final
              <input
                type="date"
                name="end"
                required
                max={today}
                defaultValue={period.id === "custom" ? period.end : today}
                className="min-h-10 rounded-md border border-border bg-background px-2"
              />
            </label>
            <button
              type="submit"
              className="min-h-10 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground"
            >
              Aplicar período
            </button>
          </form>
        )}
        {period.id === "custom" && (
          <p className="text-xs text-muted-foreground">
            {period.start.split("-").reverse().join("/")} a{" "}
            {period.end.split("-").reverse().join("/")}
          </p>
        )}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-3">
          {metrics.map(({ label, value, note, detail, icon: Icon, tone }) => (
            <article
              key={label}
              data-tone={tone}
              className="group min-w-0 rounded-2xl border border-border bg-card p-4 shadow-sm hover:border-primary/25 hover:shadow-md motion-safe:transition-[border-color,box-shadow]"
            >
              <div className="flex items-center gap-2">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-brand-red group-data-[tone=success]:bg-emerald-500/10 group-data-[tone=success]:text-emerald-700 dark:group-data-[tone=success]:text-emerald-400 group-data-[tone=violet]:bg-violet-500/10 group-data-[tone=violet]:text-violet-700 dark:group-data-[tone=violet]:text-violet-300 group-data-[tone=info]:bg-sky-500/10 group-data-[tone=info]:text-sky-700 dark:group-data-[tone=info]:text-sky-300">
                  <Icon className="size-4" aria-hidden />
                </span>
                <h3 className="text-xs font-semibold">{label}</h3>
              </div>
              <p className="mt-3 font-display text-2xl font-semibold tabular-nums">
                {showNumber(value)}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{note}</p>
              {detail && (
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{detail}</p>
              )}
            </article>
          ))}
        </div>
      </section>

      {error && (
        <p
          role="status"
          className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200"
        >
          O painel não conseguiu atualizar os dados.{" "}
          <button
            type="button"
            className="rounded-md font-semibold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-primary"
            onClick={() => {
              void connected.refetch();
              if (connected.isSuccess) void report.refetch();
              if (connectAccounts.length) void connectAgenda.refetch();
            }}
          >
            Tentar novamente
          </button>
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <PublicationCard
          id="dashboard-upcoming"
          title="Reels"
          pending={data?.reels.queued}
          icon={Video}
          action={onQueue ? "Ver fila de Reels" : "Agendar Reel"}
          onOpen={onQueue ?? onSchedule}
          scheduled={renderUpcoming(
            data?.reels.upcoming ?? [],
            "Nenhum Reel na fila.",
            data?.reels.scheduleUnavailable,
          )}
          published={
            <RecentInstagramPublications
              entries={data?.reels.recentlyPublished ?? []}
              timezone={timezone}
              unavailable={Boolean(
                connected.isError || report.isError || data?.reels.confirmationUnavailable,
              )}
              loading={publicationsLoading}
            />
          }
        />
        <PublicationCard
          id="dashboard-upcoming-stories"
          title="Stories"
          isStory
          pending={
            data?.stories.queued == null
              ? null
              : data.stories.queued + (connectAgenda.data?.length ?? 0)
          }
          icon={Images}
          action="Ver fila de Stories"
          onOpen={onStories}
          scheduled={renderUpcoming(
            storyQueue,
            "Nenhum Story na fila.",
            data?.stories.scheduleUnavailable || connectAgenda.isError,
            Boolean(connectAccounts.length && connectAgenda.isPending),
          )}
          published={
            <RecentInstagramPublications
              entries={data?.stories.recentlyPublished ?? []}
              timezone={timezone}
              unavailable={Boolean(
                connected.isError || report.isError || data?.stories.confirmationUnavailable,
              )}
              loading={publicationsLoading}
            />
          }
        />
      </div>
      {quickActions}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <section className="flex min-w-0 flex-col items-start gap-3 rounded-2xl border border-border bg-card p-5 shadow-sm hover:border-amber-500/30 motion-safe:transition-colors">
          <span className="grid size-10 place-items-center rounded-xl bg-amber-500/10 text-amber-800 dark:text-amber-300">
            <CircleAlert className="size-5" aria-hidden />
          </span>
          <div>
            <h2 className="text-sm font-semibold">Precisa de atenção</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {periodData?.needsAttention != null
                ? periodData.needsAttention === 0
                  ? "Nenhuma falha ou revisão no período selecionado."
                  : `${periodData.needsAttention} ${periodData.needsAttention === 1 ? "publicação precisa" : "publicações precisam"} de atenção neste período.`
                : "Confira o histórico para acompanhar o resultado de cada publicação."}
            </p>
          </div>
          {onHistory && (
            <button
              type="button"
              onClick={onHistory}
              className="min-h-10 rounded-lg border border-border px-3 text-sm font-semibold text-brand-red hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary motion-safe:transition-colors"
            >
              Abrir histórico
            </button>
          )}
        </section>
        <section
          aria-labelledby="dashboard-top-accounts"
          className="min-w-0 rounded-2xl border border-border bg-card shadow-sm hover:border-primary/20 motion-safe:transition-colors"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
            <h2 id="dashboard-top-accounts" className="flex items-center gap-2 font-semibold">
              <span className="grid size-9 place-items-center rounded-xl bg-amber-500/10 text-amber-800 dark:text-amber-300">
                <Trophy className="size-4" aria-hidden />
              </span>
              Contas com mais visualizações
            </h2>
            {onAnalytics && (
              <button
                type="button"
                onClick={onAnalytics}
                className="min-h-11 rounded-md px-2 text-sm font-semibold text-brand-red hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary motion-safe:transition-colors"
              >
                Ver métricas
              </button>
            )}
          </div>
          {rankedAccounts.length > 0 ? (
            <>
              <p className="px-4 pt-3 text-xs text-muted-foreground">
                Visualizações de Reels no histórico coletado
              </p>
              <ol className="divide-y divide-border px-4">
                {rankedAccounts.map(({ id, username, views, measured, reels }, index) => (
                  <li key={id}>
                    <button
                      type="button"
                      onClick={() => onOpenAccount?.(id)}
                      className="grid min-h-12 w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary motion-safe:transition-colors"
                    >
                      <span className="grid size-6 place-items-center rounded-md bg-primary/10 text-xs font-semibold text-brand-red">
                        {index + 1}
                      </span>
                      <span className="truncate text-sm font-medium" title={`@${username}`}>
                        @{username}
                      </span>
                      <span className="text-right text-sm font-semibold tabular-nums">
                        {showNumber(views)}
                        <span className="block text-[11px] font-normal text-muted-foreground">
                          {measured}/{reels} Reels medidos
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ol>
            </>
          ) : (
            <p className="px-4 py-7 text-center text-sm text-muted-foreground">
              {connected.isError || report.isError || periodData?.analyticsUnavailable
                ? "As métricas estão indisponíveis agora."
                : !periodData && !visiting
                  ? "Carregando métricas…"
                  : "Nenhuma conta com visualizações coletadas."}
            </p>
          )}
        </section>
      </div>
      {onOpenAccount && visibleAccounts.length > 0 && (
        <section
          className="rounded-2xl border border-border bg-card shadow-sm"
          aria-labelledby="dashboard-instagram-accounts"
        >
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2 sm:px-4">
            <div>
              <h2 id="dashboard-instagram-accounts" className="text-sm font-semibold">
                Contas conectadas
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Visualizações e Reels publicados no histórico coletado do Instagram.
              </p>
            </div>
            {onAccounts && (
              <button
                type="button"
                onClick={onAccounts}
                className="min-h-11 rounded-md px-2 text-xs font-semibold text-brand-red hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary motion-safe:transition-colors"
              >
                Conectar conta
              </button>
            )}
          </header>
          <InstagramAccountCards
            compact
            accounts={visibleAccounts}
            videoCounts={videoCounts}
            reelStatsByAccount={reelStatsByAccount}
            onSelect={onOpenAccount}
          />
        </section>
      )}
    </div>
  );
}
