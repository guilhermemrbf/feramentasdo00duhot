import { useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Clapperboard,
  Clock3,
  Eye,
  Music2,
  Trophy,
  Youtube,
} from "lucide-react";
import { Library } from "lucide-react";
import { PublicationRow } from "@/components/postkit/RecentInstagramPublications";
import { calendarDateInZone } from "@/lib/scheduling";
import type { loadSocialQueue } from "@/lib/social-queue.server";

export type SocialActivityJob = Awaited<ReturnType<typeof loadSocialQueue>>["jobs"][number] & {
  views?: number | null;
  likes?: number | null;
  comments?: number | null;
  videoUrl?: string | null;
};
type Jobs = SocialActivityJob[];
type Section = "accounts" | "library" | "schedule" | "results" | "queue" | "history";

const periods = [
  { label: "Hoje", start: 0, end: 0 },
  { label: "Ontem", start: -1, end: -1 },
  { label: "7 dias", start: -6, end: 0 },
  { label: "30 dias", start: -29, end: 0 },
];
export function sumSocialMetric(values: readonly (number | null | undefined)[]) {
  if (!values.length) return null;
  let total = 0;
  for (const value of values) {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
    total += value;
  }
  return total;
}

export const pendingStates = ["queued", "sending", "remote_scheduled", "processing"];
const numbers = new Intl.NumberFormat("pt-BR");
const displayNumber = (value: number | null | undefined) =>
  value == null ? "—" : numbers.format(value);
const card = "min-w-0 rounded-2xl border border-border bg-card shadow-sm";
const action =
  "inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-brand-red hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary motion-safe:transition-colors";

export function TikTokOverview({
  connected,
  library,
  profiles,
  activeAccountIds,
  jobs,
  openSection,
  renderVideo,
  provider = "tiktok",
}: {
  connected: number;
  profiles?: { id: string; displayName: string | null; username: string | null }[];
  activeAccountIds?: string[];
  library?: number;
  jobs: Jobs | undefined;
  openSection: (id: Section) => void;
  provider?: "tiktok" | "youtube";
  renderVideo?: (job: Jobs[number]) => ReactNode;
}) {
  const network = provider === "youtube" ? "YouTube" : "TikTok";
  const [period, setPeriod] = useState(periods[0]);
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const now = new Date();
  const start = calendarDateInZone(timezone, period.start, now);
  const end = calendarDateInZone(timezone, period.end, now);
  const confirmed = jobs?.filter((job) => job.state === "published");
  const published = confirmed?.filter(({ publishAt }) => {
    const day = calendarDateInZone(timezone, 0, new Date(publishAt));
    return day >= start && day <= end;
  });
  const views = sumSocialMetric(published?.map((job) => job.views) ?? []);
  const active =
    published && activeAccountIds
      ? new Set(
          published.map(({ accountId }) => accountId).filter((id) => activeAccountIds.includes(id)),
        ).size
      : undefined;
  const latest = confirmed?.sort((a, b) => Date.parse(b.publishAt) - Date.parse(a.publishAt))[0];
  const pending = jobs?.filter(({ state }) => pendingStates.includes(state));
  const [next, ...rest] = (pending ?? [])
    .sort((a, b) => Date.parse(a.publishAt) - Date.parse(b.publishAt))
    .slice(0, 5);
  const metrics = [
    {
      label: "Visualizações de vídeos",
      value: displayNumber(views),
      hint:
        views === null
          ? "Sem dados completos de visualizações no período"
          : "Total acumulado dos vídeos publicados no período",
      icon: Eye,
      iconColor: "text-brand-red",
    },
    {
      label: "Publicações no período",
      value: displayNumber(published?.length),
      hint: "Confirmados, pela data agendada",
      icon: Check,
      iconColor: "text-emerald-700 dark:text-emerald-400",
    },
    {
      label: "Contas conectadas",
      value: displayNumber(connected),
      hint: `${displayNumber(active)} com publicações no período`,
      icon: provider === "youtube" ? Youtube : Music2,
      iconColor: "text-violet-700 dark:text-violet-400",
    },
    {
      label: "Publicações na fila",
      value: displayNumber(pending?.length),
      hint: "Fila atual · agendados ou em processamento",
      icon: Clock3,
      iconColor: "text-sky-700 dark:text-sky-400",
    },
    {
      label: "Vídeos na biblioteca",
      value: displayNumber(library),
      hint: "Vídeos disponíveis para agendar",
      icon: Library,
      iconColor: "text-brand-red",
    },
  ];
  const queueRow = (job: Jobs[number], featured = false) => (
    <PublicationRow
      key={job.id}
      filename={job.title}
      kind="Vídeo sem título"
      timestamp={job.publishAt}
      timezone={timezone}
      featured={featured}
      status={
        job.state === "queued" || job.state === "remote_scheduled" ? "Agendado" : "Em processamento"
      }
    />
  );

  return (
    <section className="space-y-4" aria-labelledby={provider + "-overview-summary"}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2
          id={provider + "-overview-summary"}
          className="font-display text-xl font-bold tracking-tight sm:text-2xl"
        >
          Resumo da operação
        </h2>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Período do resumo">
          {periods.map((item) => (
            <button
              key={item.label}
              type="button"
              aria-pressed={period === item}
              onClick={() => setPeriod(item)}
              className="filter-chip min-h-11 focus-visible:outline-2 focus-visible:outline-primary"
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-3">
        {metrics.map(({ label, value, hint, icon: Icon }) => (
          <article
            key={label}
            data-tone={
              (
                {
                  "Publicações no período": "success",
                  "Contas conectadas": "violet",
                  "Publicações na fila": "info",
                } as Record<string, string>
              )[label]
            }
            className="group min-w-0 rounded-2xl border border-border bg-card p-4 shadow-sm hover:border-primary/25 hover:shadow-md motion-safe:transition-[border-color,box-shadow]"
          >
            <div className="flex items-center gap-2">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-brand-red group-data-[tone=success]:bg-emerald-500/10 group-data-[tone=success]:text-emerald-700 dark:group-data-[tone=success]:text-emerald-400 group-data-[tone=violet]:bg-violet-500/10 group-data-[tone=violet]:text-violet-700 dark:group-data-[tone=violet]:text-violet-300 group-data-[tone=info]:bg-sky-500/10 group-data-[tone=info]:text-sky-700 dark:group-data-[tone=info]:text-sky-300">
                <Icon className="size-4" aria-hidden />
              </span>
              <h3 className="text-xs font-semibold">{label}</h3>
            </div>
            <p className="mt-3 font-display text-2xl font-semibold tabular-nums">{value}</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{hint}</p>
          </article>
        ))}
      </div>

      <div className="flex flex-wrap gap-2 text-sm">
        <button type="button" className={action} onClick={() => openSection("accounts")}>
          Gerenciar contas <ArrowUpRight size={16} />
        </button>
        <button type="button" className={action} onClick={() => openSection("library")}>
          Abrir biblioteca <ArrowUpRight size={16} />
        </button>
        <button
          type="button"
          className="saas-button saas-button-primary sm:ml-auto"
          onClick={() => openSection("schedule")}
        >
          {provider === "youtube" ? "Agendar Short" : "Agendar vídeo"}
        </button>
      </div>
      {jobs?.length === 100 && (
        <p className="text-xs text-muted-foreground">
          O resumo considera as publicações registradas pela Mousefy.
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <section
          aria-labelledby={provider + "-overview-queue"}
          className={`${card} flex flex-col overflow-hidden lg:col-span-1 xl:col-span-2`}
        >
          <header className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 sm:px-5 sm:pt-5">
            <h3
              id={provider + "-overview-queue"}
              className="flex items-center gap-3 font-display text-xl font-semibold"
            >
              <span className="rounded-xl bg-primary/10 p-2.5 text-brand-red">
                <Clapperboard className="size-5" aria-hidden />
              </span>
              Vídeos
            </h3>
            {pending && (
              <p className="rounded-full border border-border bg-muted/50 px-2.5 py-1 text-xs font-medium tabular-nums text-muted-foreground">
                <strong className="font-semibold text-foreground">
                  {displayNumber(pending.length)}
                </strong>{" "}
                na fila
              </p>
            )}
          </header>
          <div className="px-4 pt-5 pb-4 sm:px-5">
            <h4 className="text-sm font-semibold">Próxima publicação</h4>
            {next ? (
              <>
                <ul className="mt-2">{queueRow(next, true)}</ul>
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
                    <ul className="divide-y divide-border">{rest.map((job) => queueRow(job))}</ul>
                  </details>
                )}
              </>
            ) : (
              <div className="mt-2 flex min-h-20 flex-col items-start justify-center rounded-xl border border-dashed border-border px-3 py-4 text-sm text-muted-foreground">
                <p role="status">
                  {jobs ? "Nenhum vídeo agendado." : "Dados da fila indisponíveis."}
                </p>
                {jobs && (
                  <button
                    type="button"
                    onClick={() => openSection(connected ? "schedule" : "accounts")}
                    className={action}
                  >
                    {connected ? "Nova publicação" : "Gerenciar contas"}
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="flex-1 border-t border-border bg-muted/20 px-4 py-3 sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
              <h4 className="text-sm font-semibold">Último vídeo publicado no {network}</h4>
              <button type="button" onClick={() => openSection("history")} className={action}>
                Ver histórico <ArrowUpRight className="size-3.5 shrink-0" aria-hidden />
              </button>
            </div>
            {latest ? (
              <>
                <p className="text-xs text-muted-foreground">Horário agendado da publicação</p>
                <ul className="mt-1">
                  <PublicationRow
                    filename={latest.title}
                    kind="Vídeo sem título"
                    timestamp={latest.publishAt}
                    timezone={timezone}
                  />
                </ul>
                {renderVideo?.(latest)}
                {latest.videoUrl && (
                  <a
                    className={action}
                    href={latest.videoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Abrir no {network} <ArrowUpRight size={14} aria-hidden />
                  </a>
                )}
              </>
            ) : (
              <p role="status" className="py-3 text-sm text-muted-foreground">
                {jobs ? "Nenhuma publicação confirmada." : "Dados das publicações indisponíveis."}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => openSection("queue")}
            className="group flex min-h-12 items-center justify-between gap-2 border-t border-border px-4 text-left text-sm font-semibold text-brand-red hover:bg-primary/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary motion-safe:transition-colors sm:px-5"
          >
            Ver fila de vídeos
            <ArrowUpRight
              className="size-4 shrink-0 motion-safe:transition-transform motion-safe:group-hover:-translate-y-0.5 motion-safe:group-hover:translate-x-0.5"
              aria-hidden
            />
          </button>
        </section>
        <section aria-labelledby={provider + "-overview-rank"} className={card}>
          <header className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 border-b border-border px-4">
            <h3
              id={provider + "-overview-rank"}
              className="flex items-center gap-2 text-sm font-bold sm:text-base"
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-amber-500/10 text-amber-800 dark:text-amber-300">
                <Trophy className="size-4" aria-hidden />
              </span>
              Contas conectadas
            </h3>
            <button type="button" onClick={() => openSection("results")} className={action}>
              Ver métricas <ArrowUpRight className="size-3.5" aria-hidden />
            </button>
          </header>
          <div className="px-4 py-4 text-sm text-muted-foreground">
            {profiles?.length
              ? profiles.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => openSection("accounts")}
                    className="mb-2 flex w-full items-center gap-3 rounded-xl border border-border p-3 text-left hover:bg-muted"
                  >
                    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary/10 text-brand-red">
                      {provider === "youtube" ? <Youtube size={18} /> : <Music2 size={18} />}
                    </span>
                    <span className="min-w-0">
                      <strong className="block truncate text-foreground">
                        {a.username || a.displayName || network}
                      </strong>
                      {published?.filter((j) => j.accountId === a.id).length ?? "—"} no período ·{" "}
                      {pending?.filter((j) => j.accountId === a.id).length ?? "—"} na fila
                    </span>
                  </button>
                ))
              : "Nenhuma conta conectada."}
          </div>
        </section>
      </div>
    </section>
  );
}
