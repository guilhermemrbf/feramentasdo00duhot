import { useMutation } from "@tanstack/react-query";
import { usePlanAccess, usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ArrowUpRight,
  BarChart3,
  Eye,
  Instagram,
  RefreshCw,
  SlidersHorizontal,
  TrendingUp,
  UserPlus,
  Users,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { PostkitDatabase } from "@/lib/postkit-database";
import { WorkspaceDate } from "@/components/ui/workspace-date";
import { WorkspaceSelect } from "@/components/ui/workspace-select";
import { calendarDateInZone, zonedDateTimeToIso } from "@/lib/scheduling";
import {
  instagramCdnImage,
  instagramHealthCopy,
  summarizeInstagramProfiles,
} from "@/lib/instagram-metrics-display";
import { InstagramViewsCoverage } from "./InstagramViewsCoverage";

const db = supabase as unknown as SupabaseClient<PostkitDatabase>;
const numbers = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const showNumber = (value: number | null | undefined) =>
  value == null ? "—" : numbers.format(value);
const rangeOptions = [
  ["today", "Hoje"],
  ["yesterday", "Ontem"],
  ["week", "7 dias"],
  ["30d", "30 dias"],
  ["90d", "90 dias"],
  ["month", "Este mês"],
  ["previousMonth", "Mês passado"],
  ["all", "Todo o histórico"],
  ["custom", "Personalizado"],
] as const;
type Range = (typeof rangeOptions)[number][0];
const types = [
  ["reel", "Reels"],
  ["post", "Posts"],
  ["story", "Stories"],
] as const;
type Kind = (typeof types)[number][0];
type Account = {
  id: string;
  username: string;
  workspace_id?: string;
  connection_status?: string;
  auth_mode: "instagram_login" | "facebook_login" | "instagram_unified_login";
};
type ViewSnapshot = { at: string; views: number };
type Profile = Account & {
  followers: number | null;
  following: number | null;
  issue: string | null;
  health?: string;
  last_catalog_at: string | null;
  last_measured_at: string | null;
  last_profile_at?: string | null;
  reel_views: number | null;
  reels: number;
  measured: number;
  instagram_user_id?: string;
  name?: string | null;
  profile_picture_url?: string | null;
  media_count?: number | null;
  account_metrics?: Record<string, number | null>;
  account_metrics_at?: string | null;
  account_metrics_start?: string | null;
  account_metrics_end?: string | null;
  followers_change?: number | null;
  followers_change_percent?: number | null;
};
type Totals = {
  kind: Kind;
  publications: number;
  measured: number;
  views: number | null;
  views_change?: number | null;
  prior_views_change?: number | null;
};
type Publication = {
  account_id: string;
  username: string;
  media_id: string;
  permalink?: string | null;
  published_at: string;
  views: number | null;
  caption?: string | null;
  thumbnail_url?: string | null;
  likes?: number | null;
  comments?: number | null;
  measured_at?: string | null;
  last_measured_at?: string | null;
  views_change?: number | null;
  origin?: string;
  insights?: Record<string, number | null>;
  view_history?: ViewSnapshot[];
};
type Alert = {
  account_id: string;
  username: string;
  workspace_id?: string;
  health: string;
  severity: string;
  detected_at: string;
  source: string;
  code?: number | string | null;
  subcode?: number | string | null;
  resolved_at?: string | null;
};
export type InstagramAnalyticsReport = {
  accounts: Account[];
  profiles: Profile[];
  totals: Totals[];
  reels: Publication[];
  stories?: Publication[];
  statuses: Array<{ status: string; total: number }>;
  workspaces?: Array<{ id: string; name: string }>;
  health_counts?: Array<{ health: string; total: number }>;
  alerts?: Alert[];
};
const statuses: Record<string, string> = {
  scheduled: "Agendadas",
  processing: "Em andamento",
  published: "Publicadas",
  failed: "Com falha",
  needs_review: "Para revisar",
  cancelled: "Canceladas",
  draft: "Rascunhos",
};

function rangeDays(range: Range, timezone: string, customStart: string, customEnd: string) {
  const now = new Date();
  const day = (offset: number) => calendarDateInZone(timezone, offset, now);
  const today = day(0);
  if (range === "all") return { from: null, to: null };
  if (range === "custom") return { from: customStart, to: customEnd };
  if (range === "yesterday") return { from: day(-1), to: day(-1) };
  if (range === "month") return { from: today.slice(0, 7) + "-01", to: today };
  if (range === "previousMonth") {
    const previous = new Date(today.slice(0, 7) + "-01T00:00:00Z");
    previous.setUTCDate(0);
    const last = previous.toISOString().slice(0, 10);
    return { from: last.slice(0, 7) + "-01", to: last };
  }
  const offsets = { today: 0, week: -6, "30d": -29, "90d": -89 };
  return { from: day(offsets[range]), to: today };
}

function datesInZone(from: string | null, to: string | null, timezone: string) {
  if (!from || !to) return { start: null, end: null };
  const next = new Date(to + "T00:00:00Z");
  next.setUTCDate(next.getUTCDate() + 1);
  return {
    start: zonedDateTimeToIso(from, "00:00", timezone),
    end: zonedDateTimeToIso(next.toISOString().slice(0, 10), "00:00", timezone),
  };
}

function totalKnown(values: Array<number | null | undefined>) {
  const known = values.filter((value): value is number => value != null);
  return known.length ? known.reduce((total, value) => total + value, 0) : null;
}

const surface = "min-w-0 rounded-xl border border-border/80 bg-card shadow-sm";
const focus =
  "rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const metricTones = {
  info: { Icon: Eye, color: "bg-info/10 text-info" },
  violet: { Icon: BarChart3, color: "bg-violet-500/10 text-violet-600 dark:text-violet-300" },
  success: { Icon: Users, color: "bg-success/10 text-success" },
  coral: { Icon: TrendingUp, color: "bg-primary/10 text-brand-red" },
};
const pill = "filter-chip";
const tableCell = "px-3 py-2.5";
const accountHealth = (profile: Profile) => {
  if (profile.connection_status === "disconnected") return "disconnected";
  if (profile.health) return profile.health;
  return (
    profile.issue || (profile.last_profile_at || profile.last_catalog_at ? "connected" : "pending")
  );
};

function MetricList({ values }: { values: Array<[string, number | null | undefined]> }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
      {values.map(([label, value]) => (
        <div key={label}>
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="font-medium tabular-nums">{showNumber(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

function PublicationTable({
  entries,
  story = false,
  dateFormat,
  timeFormat,
}: {
  entries: Publication[];
  story?: boolean;
  dateFormat: Intl.DateTimeFormat;
  timeFormat: Intl.DateTimeFormat;
}) {
  return (
    <div
      className="overflow-x-auto"
      role="region"
      aria-label={story ? "Métricas de Stories" : "Métricas de Reels"}
      tabIndex={entries.length ? 0 : undefined}
    >
      <table role="table" className="block w-full text-left text-sm md:table">
        <thead
          role="rowgroup"
          className="sr-only border-b border-border text-xs text-muted-foreground md:not-sr-only md:table-header-group"
        >
          <tr role="row">
            <th scope="col" role="columnheader" className={tableCell}>
              {story ? "Story" : "Reel"}
            </th>
            <th scope="col" role="columnheader" className={tableCell}>
              Publicado em
            </th>
            <th scope="col" role="columnheader" className={tableCell}>
              Visualizações acumuladas
            </th>
            <th scope="col" role="columnheader" className={tableCell}>
              Variação no período
            </th>
            <th scope="col" role="columnheader" className={tableCell}>
              Detalhes
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup" className="block divide-y divide-border md:table-row-group">
          {entries.map((item) => {
            const thumbnail = instagramCdnImage(item.thumbnail_url);
            const measuredAt = item.measured_at ?? item.last_measured_at;
            const insights = item.insights ?? {};
            return (
              <tr
                role="row"
                key={item.account_id + ":" + item.media_id}
                className="grid grid-cols-2 gap-x-2 px-1 py-2 md:table-row md:p-0"
              >
                <th
                  scope="row"
                  role="rowheader"
                  className={tableCell + " col-span-2 min-w-0 break-words font-medium"}
                >
                  <div className="flex items-center gap-2">
                    {thumbnail && (
                      <img
                        src={thumbnail}
                        alt=""
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="size-10 rounded-md object-cover"
                      />
                    )}
                    <div>
                      <p>@{item.username}</p>
                      <p className="text-xs text-muted-foreground">
                        {item.origin === "mousefy"
                          ? "Publicado pela Mousefy"
                          : "Origem não confirmada"}
                      </p>
                    </div>
                  </div>
                </th>
                <td role="cell" className={tableCell + " col-span-2"}>
                  <span className="mr-1 text-xs text-muted-foreground md:hidden">Publicado em</span>
                  {dateFormat.format(new Date(item.published_at))}
                </td>
                <td role="cell" className={tableCell + " tabular-nums"}>
                  <span className="block text-xs text-muted-foreground md:hidden">
                    Visualizações
                  </span>
                  {item.views == null ? "Indisponíveis" : showNumber(item.views)}
                </td>
                <td role="cell" className={tableCell + " tabular-nums"}>
                  <span className="block text-xs text-muted-foreground md:hidden">
                    Variação no período
                  </span>
                  {showNumber(item.views_change)}
                </td>
                <td role="cell" className={tableCell + " col-span-2"}>
                  <details>
                    <summary
                      className={`${focus} cursor-pointer font-medium text-info hover:underline`}
                    >
                      Ver métricas
                    </summary>
                    <div className="mt-3 min-w-0 space-y-3 md:min-w-52">
                      <MetricList
                        values={[
                          ["Alcance", insights.reach],
                          ["Interações", insights.total_interactions],
                          ...(story
                            ? [
                                ["Respostas", insights.replies] as [
                                  string,
                                  number | null | undefined,
                                ],
                              ]
                            : ([
                                ["Curtidas", item.likes ?? insights.likes],
                                ["Comentários", item.comments ?? insights.comments],
                                ["Compartilhamentos", insights.shares],
                                ["Salvamentos", insights.saved],
                                ["Tempo médio (ms)", insights.ig_reels_avg_watch_time],
                                ["Tempo total (ms)", insights.ig_reels_video_view_total_time],
                              ] as Array<[string, number | null | undefined]>)),
                        ]}
                      />
                      {item.caption && (
                        <p className="max-w-sm whitespace-pre-wrap break-words text-xs text-muted-foreground">
                          {item.caption}
                        </p>
                      )}
                      <p className="text-xs text-muted-foreground">
                        ID {item.media_id}
                        {measuredAt &&
                          " · Atualizado em " + timeFormat.format(new Date(measuredAt))}
                      </p>
                      {item.permalink &&
                        /^https:\/\/(?:www\.)?instagram\.com\//.test(item.permalink) && (
                          <a
                            href={item.permalink}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-info hover:underline"
                          >
                            Abrir no Instagram <ArrowUpRight className="size-3" aria-hidden />
                          </a>
                        )}
                      {Boolean(item.view_history?.length) && (
                        <>
                          <h3 className="text-xs font-semibold">Histórico de visualizações</h3>
                          <ul className="divide-y divide-border text-xs">
                            {item.view_history?.map(({ at, views }) => (
                              <li key={at} className="flex justify-between gap-2 py-1.5">
                                <time dateTime={at}>{timeFormat.format(new Date(at))}</time>
                                <span className="tabular-nums">{showNumber(views)}</span>
                              </li>
                            ))}
                          </ul>
                        </>
                      )}
                    </div>
                  </details>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Metric({
  label,
  value,
  detail,
  tone = "violet",
  icon,
}: {
  label: string;
  value: number | null | undefined;
  detail?: string;
  tone?: keyof typeof metricTones;
  icon?: typeof Eye;
}) {
  const { Icon: ToneIcon, color } = metricTones[tone];
  const Icon = icon ?? ToneIcon;
  return (
    <article className={`${surface} p-4 hover:border-foreground/25 motion-safe:transition-colors`}>
      <div className="flex items-center gap-3">
        <span className={`grid size-9 shrink-0 place-items-center rounded-lg ${color}`}>
          <Icon className="size-4" aria-hidden />
        </span>
        <h3 className="text-sm font-medium leading-snug text-muted-foreground">{label}</h3>
      </div>
      <p
        className={
          value == null ? "mt-2 text-sm font-semibold" : "mt-2 text-2xl font-semibold tabular-nums"
        }
      >
        {value == null ? "Indisponível" : showNumber(value)}
      </p>
      {detail && <p className="mt-1 text-xs text-muted-foreground">{detail}</p>}
    </article>
  );
}

export function InstagramAnalytics({
  workspaceId,
  timezone,
  connecting,
  initialAccountId = "",
  connectedAccounts,
  onAuthorize,
  onConnect,
}: {
  workspaceId: string;
  timezone: string;
  connecting: boolean;
  initialAccountId?: string;
  connectedAccounts: Array<{ id: string; username: string; scopes: string[] }>;
  onAuthorize: (mode: Account["auth_mode"]) => void;
  onConnect: () => void;
}) {
  const { canExecute, requirePlan } = usePlanAccess();
  const { status, user } = usePlatformAccess();
  const [adminView, setAdminView] = useState(false);
  const isAdminView = status === "admin" && adminView;
  const [adminWorkspace, setAdminWorkspace] = useState("");
  const [adminWorkspaces, setAdminWorkspaces] = useState<
    NonNullable<InstagramAnalyticsReport["workspaces"]>
  >([]);
  const [health, setHealth] = useState("");
  const [selection, setAccount] = useState(initialAccountId);
  const readyIds = JSON.stringify(connectedAccounts.map(({ id }) => id).sort());
  const hasAccounts = isAdminView || connectedAccounts.length > 0;
  const account =
    isAdminView || connectedAccounts.some(({ id }) => id === selection) ? selection : "";
  const [kind, setKind] = useState<Kind | "all">("all");
  const [range, setRange] = useState<Range>("30d");
  const [customStart, setCustomStart] = useState(() => calendarDateInZone(timezone, -29));
  const [customEnd, setCustomEnd] = useState(() => calendarDateInZone(timezone));
  const [requestedPage, setPage] = useState(0);
  const page = selection === account ? requestedPage : 0;
  useEffect(() => {
    if (selection === account) return;
    setAccount(account);
    setPage(0);
  }, [account, selection]);
  const [reload, setReload] = useState(0);
  const [adminAccounts, setAdminAccounts] = useState<Account[]>([]);
  const [report, setReport] = useState<{ key: string; data: InstagramAnalyticsReport }>();
  const [loadError, setLoadError] = useState<{ key: string; message: string }>();
  const clearError = () => setLoadError(undefined);
  const [syncNotice, setSyncNotice] = useState("");
  const requestSync = useMutation({
    mutationFn: async () => {
      const { data, error } = await db.rpc("request_instagram_analytics", {
        p_workspace: workspaceId,
        p_account: account || null,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: (count) => {
      setSyncNotice(
        count > 0
          ? "Atualização solicitada. O painel mostra as métricas quando a coleta terminar."
          : "Nenhuma conta disponível para uma nova coleta agora. Atualize novamente em alguns minutos.",
      );
    },
    onError: () =>
      setSyncNotice("Não foi possível solicitar a coleta. Tente novamente mais tarde."),
    onSettled: () => setReload((n) => n + 1),
  });
  const { from, to } = rangeDays(range, timezone, customStart, customEnd);
  const today = calendarDateInZone(timezone);
  const invalid = range === "custom" && (!from || !to || from > to);
  const key = JSON.stringify([
    user?.id,
    workspaceId,
    isAdminView,
    adminWorkspace,
    health,
    account,
    readyIds,
    from,
    to,
    page,
  ]);
  const data = canExecute && report?.key === key ? report.data : undefined;
  const error = loadError?.key === key ? loadError.message : "";
  const accounts = isAdminView ? adminAccounts : connectedAccounts;

  useEffect(() => {
    const canLoad = canExecute && !invalid && hasAccounts;
    setReport((current) => (canLoad && current?.key === key ? current : undefined));
    if (!canLoad) return;
    const allowed = new Set<string>(JSON.parse(readyIds));
    let active = true;
    let loading = false;
    const load = async () => {
      if (loading) return;
      loading = true;
      try {
        const { start, end } = datesInZone(from, to, timezone);
        const query = { p_account: account || null, p_start: start, p_end: end, p_page: page };
        const { data, error } = isAdminView
          ? await db.rpc("get_instagram_admin_analytics", {
              ...query,
              p_workspace: adminWorkspace || null,
              p_health: health || null,
            })
          : await db.rpc("get_instagram_analytics", { ...query, p_workspace: workspaceId });
        if (!active) return;
        if (error || !data) throw new Error("Não foi possível carregar as métricas do Instagram.");
        const result = data as unknown as InstagramAnalyticsReport;
        if (!isAdminView) {
          const selected = (id: string) => allowed.has(id) && (!account || id === account);
          // Aggregate fields cannot be filtered after the RPC has computed them.
          if (
            result.profiles.some(
              (profile) =>
                !selected(profile.id) ||
                (profile.connection_status && profile.connection_status !== "connected"),
            )
          ) {
            throw new Error("Analytics scope changed");
          }
          result.reels = result.reels.filter(({ account_id }) => selected(account_id));
          result.stories = result.stories?.filter(({ account_id }) => selected(account_id));
          result.alerts = result.alerts?.filter(({ account_id }) => selected(account_id));
        } else {
          if (account && !result.accounts.some((item) => item.id === account)) {
            setAccount("");
            setPage(0);
          }
          setAdminAccounts(result.accounts);
          if (result.workspaces) setAdminWorkspaces(result.workspaces);
        }
        setReport({ key, data: result });
        setLoadError(undefined);
      } catch {
        if (active) {
          setReport(undefined);
          setLoadError({
            key,
            message: "Não foi possível carregar as métricas. Tente atualizar o painel.",
          });
        }
      } finally {
        loading = false;
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 30_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [
    workspaceId,
    timezone,
    account,
    from,
    to,
    page,
    key,
    invalid,
    reload,
    canExecute,
    isAdminView,
    adminWorkspace,
    health,
    hasAccounts,
    readyIds,
  ]);

  const current = data?.totals.filter((item) => kind === "all" || item.kind === kind);
  const posts = current?.reduce((sum, item) => sum + item.publications, 0);
  const measured = current?.reduce((sum, item) => sum + item.measured, 0) ?? 0;
  const views = totalKnown(current?.map((item) => item.views) ?? []);
  const profiles = data?.profiles ?? [];
  const profileMetrics = summarizeInstagramProfiles(profiles);
  const connectedProfiles = profiles.filter((profile) => profile.connection_status === "connected");
  const coverage = (count: number) =>
    data
      ? `${count} de ${profileMetrics.connected} contas conectadas com dados`
      : "Aguardando leitura";
  const leaderDetail = (metric: "followers" | "reel_views") => {
    const summary = profileMetrics[metric];
    return summary.leader
      ? `@${summary.leader.username} · ${coverage(summary.measured)}`
      : coverage(0);
  };
  const reelCount = data?.totals.find((item) => item.kind === "reel")?.publications ?? 0;
  const dateFormat = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: timezone });
  const timeFormat = new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: timezone,
  });
  const latestMeasurement = profiles
    .flatMap((profile) =>
      [profile.last_measured_at, profile.last_profile_at].filter(
        (value): value is string => !!value,
      ),
    )
    .sort()
    .at(-1);
  const adminHealth = data?.health_counts ?? [];
  const operational = adminHealth.find(({ health }) => health === "connected")?.total ?? 0;
  const disconnected = adminHealth.find(({ health }) => health === "disconnected")?.total ?? 0;
  const shownHealth = Array.from(
    new Set([...adminHealth.map(({ health }) => health), ...(health ? [health] : [])]),
  );
  const rangeText =
    from && to
      ? `${from.split("-").reverse().join("/")} a ${to.split("-").reverse().join("/")}`
      : "Todo o histórico";
  const updateRange = (value: Range) => {
    setRange(value);
    setPage(0);
    clearError();
  };
  const unifiedMissingInsights = (profile: Profile) =>
    profile.auth_mode === "instagram_unified_login" &&
    connectedAccounts.some(
      (account) =>
        account.id === profile.id && !account.scopes.includes("instagram_manage_insights"),
    );
  const missingUnifiedInsights = connectedProfiles.some(unifiedMissingInsights);
  const authNeeded = connectedProfiles.some(
    (profile) =>
      unifiedMissingInsights(profile) || instagramHealthCopy(accountHealth(profile)).reconnect,
  );

  return (
    <section aria-label="Métricas do Instagram" className="mt-4 space-y-4">
      <div className={`${surface} space-y-4 p-4 sm:p-5`}>
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-info/10 text-info">
            <SlidersHorizontal className="size-5" aria-hidden />
          </span>
          <div>
            <h2 className="font-semibold">Filtros de resultados</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Selecione a conta e o período para acompanhar o desempenho.
            </p>
          </div>
        </div>
        {status === "admin" && (
          <div role="group" aria-label="Visão dos resultados" className="flex flex-wrap gap-2">
            {[
              [false, "Meu workspace"],
              [true, "Visão administrativa"],
            ].map(([admin, label]) => (
              <button
                key={String(admin)}
                type="button"
                className={pill}
                aria-pressed={isAdminView === admin}
                onClick={() => {
                  if (isAdminView === admin) return;
                  setAdminView(admin === true);
                  setAdminAccounts([]);
                  setAccount("");
                  setPage(0);
                  clearError();
                  setSyncNotice("");
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {isAdminView && (
          <div className="grid max-w-2xl gap-3 sm:grid-cols-2">
            <label className="block text-sm font-semibold">
              Workspace
              <WorkspaceSelect
                label="Workspace"
                className="mt-1"
                value={adminWorkspace}
                options={[
                  { value: "", label: "Todos os workspaces" },
                  ...adminWorkspaces.map(({ id, name }) => ({ value: id, label: name })),
                ]}
                onValueChange={(value) => {
                  setAdminWorkspace(value);
                  setAccount("");
                  setPage(0);
                  clearError();
                }}
              />
            </label>
            <label className="block text-sm font-semibold">
              Situação operacional
              <WorkspaceSelect
                label="Situação operacional"
                className="mt-1"
                value={health}
                options={[
                  { value: "", label: "Todas as situações" },
                  ...shownHealth.map((value) => ({
                    value,
                    label: instagramHealthCopy(value).label,
                  })),
                ]}
                onValueChange={(value) => {
                  setHealth(value);
                  setAccount("");
                  setPage(0);
                  clearError();
                }}
              />
            </label>
          </div>
        )}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <label className="block w-full max-w-xs text-sm font-semibold">
            Conta do Instagram
            <WorkspaceSelect
              label="Conta do Instagram"
              className="mt-1"
              value={account}
              options={[
                { value: "", label: "Todas as contas conectadas" },
                ...accounts.map(({ id, username }) => {
                  const workspaceId =
                    isAdminView && adminAccounts.find((item) => item.id === id)?.workspace_id;
                  const workspace =
                    workspaceId && adminWorkspaces.find((item) => item.id === workspaceId);
                  return {
                    value: id,
                    label: workspace ? `@${username} · ${workspace.name}` : `@${username}`,
                  };
                }),
              ]}
              onValueChange={(value) => {
                setAccount(value);
                setPage(0);
                clearError();
              }}
            />
          </label>
          <button
            type="button"
            disabled={requestSync.isPending || invalid || !hasAccounts}
            onClick={() => {
              if (!requirePlan()) return;
              clearError();
              setSyncNotice("");
              if (isAdminView || !accounts.length) setReload((n) => n + 1);
              else requestSync.mutate();
            }}
            className={`${focus} inline-flex min-h-10 items-center gap-2 border border-border px-3 py-2 text-sm font-semibold hover:bg-secondary disabled:opacity-50 motion-safe:transition-colors`}
          >
            <RefreshCw className="size-4" aria-hidden />
            {requestSync.isPending
              ? "Solicitando…"
              : isAdminView
                ? "Atualizar painel"
                : "Atualizar métricas"}
          </button>
        </div>
        <div role="group" aria-label="Período" className="flex flex-wrap gap-2">
          {rangeOptions.map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={pill}
              aria-pressed={range === value}
              onClick={() => updateRange(value)}
            >
              {label}
            </button>
          ))}
        </div>
        {range === "custom" && (
          <div className="grid max-w-lg gap-3 sm:grid-cols-2">
            <div className="text-sm">
              Data inicial
              <WorkspaceDate
                label="Data inicial"
                className="mt-1"
                value={customStart}
                max={today}
                onValueChange={(value) => {
                  setCustomStart(value);
                  if (value > customEnd) setCustomEnd(value);
                  setPage(0);
                }}
              />
            </div>
            <div className="text-sm">
              Data final
              <WorkspaceDate
                label="Data final"
                className="mt-1"
                value={customEnd}
                min={customStart}
                max={today}
                onValueChange={(value) => {
                  setCustomEnd(value);
                  setPage(0);
                }}
              />
            </div>
          </div>
        )}
        {syncNotice && !isAdminView && (
          <p role="status" className="text-sm text-muted-foreground">
            {syncNotice}
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          {latestMeasurement &&
            "Última coleta " + timeFormat.format(new Date(latestMeasurement)) + " · "}
          {invalid ? "Informe as datas inicial e final na ordem correta." : rangeText}
        </p>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/25 bg-destructive/10 p-3 text-sm text-destructive"
        >
          {error}
        </p>
      )}
      {!canExecute && (
        <p className="text-sm text-muted-foreground">
          Conecte uma conta para acompanhar as métricas.
        </p>
      )}
      {canExecute && hasAccounts && !data && !error && !invalid && (
        <p role="status" className="text-sm text-muted-foreground">
          Carregando métricas…
        </p>
      )}
      {canExecute && !hasAccounts && (
        <button type="button" onClick={onConnect} className="font-semibold text-brand-red">
          Conectar uma conta do Instagram
        </button>
      )}
      {missingUnifiedInsights && !isAdminView && (
        <p className="rounded-lg border border-border bg-card p-3 text-sm">
          Para liberar as visualizações, habilite a leitura de Insights na configuração do Login
          Unificado do seu app Meta. Se a opção estiver indisponível, confira a análise do app na
          Meta. Depois de salvar, clique em <strong>Autorizar métricas</strong> na conta afetada.
        </p>
      )}
      {authNeeded && !missingUnifiedInsights && !isAdminView && (!posts || measured >= posts) && (
        <p className="rounded-lg border border-destructive/25 bg-destructive/10 p-3 text-sm text-destructive">
          Algumas contas precisam de autorização para ler as métricas. Confira a seção Contas
          conectadas.
        </p>
      )}

      {data && (
        <InstagramViewsCoverage
          total={posts ?? 0}
          measured={measured}
          permissionNeeded={authNeeded && !isAdminView}
        />
      )}

      {isAdminView && data && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Metric
            label="Contas cadastradas"
            value={adminHealth.reduce((total, item) => total + item.total, 0)}
          />
          <Metric label="Contas operacionais" value={operational} tone="success" />
          <Metric label="Contas desconectadas" value={disconnected} />
          <Metric
            label="Contas com atenção"
            value={
              adminHealth.reduce((total, item) => total + item.total, 0) -
              operational -
              disconnected
            }
            tone="coral"
          />
        </div>
      )}
      <div className={surface}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
          <h2 className="flex items-center gap-2 font-semibold">
            <BarChart3 className="size-4 text-info" aria-hidden /> Desempenho das publicações
          </h2>
          <div role="group" aria-label="Tipo de publicação" className="flex flex-wrap gap-2">
            {([["all", "Todos"], ...types] as const).map(([value, label]) => (
              <button
                type="button"
                key={value}
                className={pill}
                aria-pressed={kind === value}
                onClick={() => setKind(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4">
          <Metric label="Publicações encontradas" value={posts} />
          <Metric
            label="Visualizações acumuladas das publicações"
            tone="info"
            value={views}
            detail={
              data
                ? `${showNumber(measured)} de ${showNumber(posts)} com visualizações`
                : "Dados da Meta"
            }
          />
          <Metric
            label="Média de visualizações"
            tone="violet"
            value={views !== null && measured ? views / measured : null}
            detail="Entre publicações com medição"
          />
          <Metric
            label="Variação de visualizações"
            value={totalKnown(current?.map((item) => item.views_change) ?? [])}
            detail={
              totalKnown(current?.map((item) => item.prior_views_change) ?? []) === null
                ? "Exige coletas que cubram o período"
                : "Período anterior · " +
                  showNumber(totalKnown(current?.map((item) => item.prior_views_change) ?? []))
            }
          />
        </div>
        <p className="px-4 pb-3 text-xs text-muted-foreground">
          O período filtra as publicações pela data em que saíram. O total soma as visualizações
          mais recentes dessas publicações. A variação compara duas coletas e pode ficar
          indisponível quando ainda falta uma delas.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[400px] text-left text-sm">
            <thead className="border-y border-border text-xs uppercase text-muted-foreground">
              <tr>
                <th className={tableCell}>Tipo</th>
                <th className={tableCell}>Publicações</th>
                <th className={tableCell}>Visualizações</th>
                <th className={tableCell}>Média por publicação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {types
                .filter(([value]) => kind === "all" || kind === value)
                .map(([value, label]) => {
                  const row = data?.totals.find((item) => item.kind === value);
                  return (
                    <tr key={value}>
                      <th className={tableCell} scope="row">
                        {label}
                      </th>
                      <td className={tableCell}>
                        {showNumber(data ? (row?.publications ?? 0) : null)}
                      </td>
                      <td className={tableCell}>{showNumber(row?.views)}</td>
                      <td className={tableCell}>
                        {showNumber(
                          row?.views != null && row.measured ? row.views / row.measured : null,
                        )}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </div>

      {hasAccounts && (
        <section aria-labelledby="instagram-audience-heading" className="space-y-3">
          <h2 id="instagram-audience-heading" className="text-base font-semibold">
            Público e desempenho histórico
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <Metric
              label="Visualizações de Reels no histórico"
              tone="info"
              value={profileMetrics.reel_views.total}
              detail={coverage(profileMetrics.reel_views.measured)}
            />
            <Metric
              label="Total de seguidores"
              tone="success"
              value={profileMetrics.followers.total}
              detail={coverage(profileMetrics.followers.measured)}
            />
            <Metric
              label="Conta com mais visualizações de Reels"
              tone="info"
              value={profileMetrics.reel_views.leader?.reel_views}
              detail={leaderDetail("reel_views")}
            />
            <Metric
              label="Conta com mais seguidores"
              tone="success"
              value={profileMetrics.followers.leader?.followers}
              detail={leaderDetail("followers")}
            />
            <Metric
              label="Total seguindo"
              icon={UserPlus}
              tone="violet"
              value={totalKnown(connectedProfiles.map((profile) => profile.following))}
              detail={coverage(
                connectedProfiles.filter((profile) => profile.following != null).length,
              )}
            />
            <Metric
              label="Variação de seguidores"
              value={totalKnown(connectedProfiles.map((profile) => profile.followers_change))}
              tone="coral"
              detail="Diferença entre coletas no período"
            />
          </div>
        </section>
      )}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <section id="instagram-results-accounts" className={`${surface} min-w-0 scroll-mt-24 p-4`}>
          <h2 className="flex items-center gap-2 font-semibold">
            <Users className="size-4 text-info" aria-hidden /> Contas do Instagram
          </h2>
          <ul className="mt-3 space-y-3">
            {profiles.map((profile) => {
              const health = instagramHealthCopy(accountHealth(profile));
              const image = instagramCdnImage(profile.profile_picture_url);
              const latest = profile.last_profile_at ?? profile.last_measured_at;
              const metrics = profile.account_metrics ?? {};
              const workspace =
                isAdminView && adminWorkspaces.find(({ id }) => id === profile.workspace_id);
              return (
                <li
                  key={profile.id}
                  className="min-w-0 space-y-3 rounded-xl border border-border/80 bg-card p-3 text-sm hover:border-foreground/25 motion-safe:transition-colors sm:p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      {image ? (
                        <img
                          src={image}
                          alt=""
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="size-10 shrink-0 rounded-xl border border-border object-cover"
                        />
                      ) : (
                        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-brand-red">
                          <Instagram className="size-5" aria-hidden />
                        </span>
                      )}
                      <div className="min-w-0 break-words">
                        <p className="font-semibold">@{profile.username}</p>
                        {profile.name && (
                          <p className="text-xs text-muted-foreground">{profile.name}</p>
                        )}
                        {workspace && (
                          <p className="text-xs text-muted-foreground">{workspace.name}</p>
                        )}
                        <p className="text-xs text-muted-foreground">
                          {health.label}
                          {latest && " · " + timeFormat.format(new Date(latest))}
                        </p>
                      </div>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      <p>
                        {showNumber(profile.followers)} seguidores · {showNumber(profile.following)}{" "}
                        seguindo
                      </p>
                      <p>
                        {profile.reel_views == null
                          ? "Visualizações de Reels indisponíveis"
                          : `${showNumber(profile.reel_views)} visualizações de Reels no histórico`}
                      </p>
                      {profile.measured < profile.reels && (
                        <p>
                          {profile.measured} de {profile.reels} Reels com medição
                        </p>
                      )}
                      {profile.reel_views !== null && profile.measured > 0 && (
                        <p>
                          {showNumber(profile.reel_views / profile.measured)} visualizações por Reel
                          medido
                        </p>
                      )}
                    </div>
                  </div>
                  {(health.action || unifiedMissingInsights(profile)) && (
                    <p className="text-xs text-muted-foreground">
                      {unifiedMissingInsights(profile)
                        ? "A permissão de Insights precisa estar disponível na configuração da Meta."
                        : health.action}
                    </p>
                  )}
                  {!isAdminView &&
                    connectedAccounts.some(({ id }) => id === profile.id) &&
                    (health.reconnect || unifiedMissingInsights(profile)) && (
                      <button
                        type="button"
                        disabled={connecting}
                        onClick={() => onAuthorize(profile.auth_mode)}
                        className="font-semibold text-info hover:underline disabled:opacity-50"
                      >
                        {accountHealth(profile) === "permission" ||
                        accountHealth(profile) === "missing_permissions" ||
                        unifiedMissingInsights(profile)
                          ? "Autorizar métricas"
                          : "Reconectar Instagram"}
                      </button>
                    )}
                  <details>
                    <summary
                      className={`${focus} cursor-pointer py-1 text-xs font-medium text-info hover:underline`}
                    >
                      Métricas da conta
                    </summary>
                    <div className="mt-3 space-y-2">
                      <MetricList
                        values={[
                          ["Publicações do perfil", profile.media_count],
                          ["Variação de seguidores", profile.followers_change],
                          ["Visualizações da conta", metrics.views],
                          ["Alcance da conta", metrics.reach],
                          ["Contas engajadas", metrics.accounts_engaged],
                          ["Interações", metrics.total_interactions],
                          ["Visitas ao perfil", metrics.profile_views],
                          ["Seguidores ganhos", metrics.follows],
                          ["Seguidores perdidos", metrics.unfollows],
                        ]}
                      />
                      {profile.instagram_user_id && (
                        <p className="text-xs text-muted-foreground">
                          ID {profile.instagram_user_id}
                        </p>
                      )}
                      {profile.account_metrics_at && (
                        <p className="text-xs text-muted-foreground">
                          Insights coletados em{" "}
                          {timeFormat.format(new Date(profile.account_metrics_at))}
                        </p>
                      )}
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
          {data && !profiles.length && (
            <p className="mt-3 text-sm text-muted-foreground">Sem contas para exibir.</p>
          )}
        </section>
        <section className={`${surface} p-4`}>
          <h2 className="font-semibold">Status das publicações do Mousefy</h2>
          {data && !data.statuses.length && (
            <p className="mt-3 text-sm text-muted-foreground">
              Nenhuma publicação do painel no período.
            </p>
          )}
          <dl className="mt-2 space-y-2 text-sm">
            {data?.statuses.map(({ status, total }) => (
              <div key={status} className="flex justify-between gap-2">
                <dt>{statuses[status] ?? status}</dt>
                <dd>{showNumber(total)}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>

      {data && (
        <section className={surface}>
          <div className="border-b border-border p-4">
            <h2 className="font-semibold">Alertas operacionais</h2>
          </div>
          {data.alerts?.length ? (
            <ul className="divide-y divide-border">
              {data.alerts.map((alert, index) => {
                const health = instagramHealthCopy(alert.health);
                return (
                  <li
                    key={alert.account_id + ":" + alert.detected_at + ":" + index}
                    className="space-y-1 p-4 text-sm"
                  >
                    <p className="font-semibold">
                      @{alert.username} · {health.label}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {timeFormat.format(new Date(alert.detected_at))} ·{" "}
                      {alert.resolved_at ? "Resolvido" : "Em aberto"}
                      {alert.severity === "critical"
                        ? " · Crítico"
                        : alert.severity === "warning"
                          ? " · Atenção"
                          : ""}
                    </p>
                    {health.action && <p>{health.action}</p>}
                    {alert.code != null && (
                      <p className="text-xs text-muted-foreground">
                        Código {alert.code}
                        {alert.subcode != null ? " / " + alert.subcode : ""}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="p-4 text-sm text-muted-foreground">Nenhum alerta no período.</p>
          )}
        </section>
      )}

      {(kind === "all" || kind === "reel") && (
        <section className={surface}>
          <div className="border-b border-border p-4">
            <h2 className="flex items-center gap-2 font-semibold">
              <Eye className="size-4 text-info" aria-hidden /> Desempenho por Reel
            </h2>
          </div>
          <PublicationTable
            entries={data?.reels ?? []}
            dateFormat={dateFormat}
            timeFormat={timeFormat}
          />
          {data && !reelCount && (
            <p className="p-4 text-sm text-muted-foreground">
              Nenhum Reel encontrado no período. A primeira coleta pode levar alguns minutos.
            </p>
          )}
          {reelCount > 25 && (
            <div className="flex flex-wrap items-center gap-2 border-t border-border p-3 text-sm">
              <button
                type="button"
                className="rounded-md border border-border px-3 py-1.5 disabled:opacity-40"
                disabled={page === 0}
                onClick={() => setPage(page - 1)}
              >
                Anterior
              </button>
              <span>
                Página {page + 1} de {Math.ceil(reelCount / 25)}
              </span>
              <button
                type="button"
                className="rounded-md border border-border px-3 py-1.5 disabled:opacity-40"
                disabled={(page + 1) * 25 >= reelCount}
                onClick={() => setPage(page + 1)}
              >
                Próxima
              </button>
            </div>
          )}
        </section>
      )}
      {(kind === "all" || kind === "story") && data && (
        <section className={surface}>
          <div className="border-b border-border p-4">
            <h2 className="font-semibold">Desempenho por Story</h2>
            <p className="text-xs text-muted-foreground">
              Até 25 Stories coletados mais recentes do período.
            </p>
          </div>
          {data.stories?.length ? (
            <PublicationTable
              entries={data.stories}
              story
              dateFormat={dateFormat}
              timeFormat={timeFormat}
            />
          ) : (
            <p className="p-4 text-sm text-muted-foreground">Nenhum Story coletado no período.</p>
          )}
        </section>
      )}
    </section>
  );
}
