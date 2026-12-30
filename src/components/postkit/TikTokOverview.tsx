import { useState } from "react";
import {
  ArrowRight,
  BarChart3,
  CalendarClock,
  CheckCircle2,
  Clock3,
  Eye,
  History,
  UserRound,
  Video,
} from "lucide-react";
import { calendarDateInZone } from "@/lib/scheduling";
import type { loadSocialQueue } from "@/lib/social-queue.server";

type Jobs = Awaited<ReturnType<typeof loadSocialQueue>>["jobs"];
type Section = "accounts" | "library" | "schedule" | "results" | "queue" | "history";

const periods = [
  { label: "Hoje", start: 0, end: 0 },
  { label: "Ontem", start: -1, end: -1 },
  { label: "7 dias", start: -6, end: 0 },
  { label: "30 dias", start: -29, end: 0 },
];
const actions = [
  { section: "accounts", label: "Gerenciar contas", icon: UserRound },
  { section: "library", label: "Abrir biblioteca", icon: Video },
  { section: "schedule", label: "Agendar vídeo", icon: CalendarClock },
  { section: "results", label: "Ver resultados", icon: BarChart3 },
  { section: "history", label: "Ver histórico", icon: History },
] as const;
const statuses: Record<Jobs[number]["state"], string> = {
  queued: "Agendado",
  sending: "Enviando",
  remote_scheduled: "Agendado no TikTok",
  processing: "Processando",
  published: "Publicado",
  blocked: "Bloqueado",
  review: "Verificar envio",
  cancelled: "Cancelado",
};
export const pendingStates = ["queued", "sending", "remote_scheduled", "processing"];
const numbers = new Intl.NumberFormat("pt-BR");
const card = "min-w-0 rounded-2xl border border-border bg-card shadow-sm";
const iconStyle = "grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-brand-red";
const buttonFocus =
  "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary";

export function TikTokOverview({
  connected,
  library,
  jobs,
  openSection,
}: {
  connected: number;
  library: number | undefined;
  jobs: Jobs | undefined;
  openSection: (id: Section) => void;
}) {
  const [period, setPeriod] = useState(periods[0]);
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const now = new Date();
  const start = calendarDateInZone(timezone, period.start, now);
  const end = calendarDateInZone(timezone, period.end, now);
  const published = jobs?.filter(({ state, publishAt }) => {
    if (state !== "published") return false;
    const day = calendarDateInZone(timezone, 0, new Date(publishAt));
    return day >= start && day <= end;
  }).length;
  const pending = jobs?.filter(({ state }) => pendingStates.includes(state));
  const recent = pending?.slice(0, 4);
  const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });
  const metrics = [
    { label: "Visualizações", value: undefined, note: "Dados indisponíveis no piloto", icon: Eye },
    {
      label: "Publicações no período",
      value: published,
      note: "Confirmadas, pela data agendada",
      icon: CheckCircle2,
    },
    { label: "Contas conectadas", value: connected, note: "Contas TikTok ativas", icon: UserRound },
    {
      label: "Publicações na fila",
      value: pending?.length,
      note: "Agendadas ou em andamento",
      icon: Clock3,
    },
    {
      label: "Vídeos na biblioteca",
      value: library,
      note: "Vídeos disponíveis para agendar",
      icon: Video,
    },
  ];

  return (
    <div className="space-y-5">
      <section aria-labelledby="tiktok-overview-summary" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2
            id="tiktok-overview-summary"
            className="font-display text-xl font-semibold tracking-tight sm:text-2xl"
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
                className={`filter-chip min-h-10 ${buttonFocus}`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-3">
          {metrics.map(({ label, value, note, icon: Icon }) => (
            <article key={label} className={`${card} p-4`}>
              <div className="flex items-center gap-2">
                <span className={iconStyle}>
                  <Icon className="size-4" aria-hidden />
                </span>
                <h3 className="text-xs font-semibold">{label}</h3>
              </div>
              <p className="mt-3 font-display text-2xl font-semibold tabular-nums">
                {value === undefined ? "—" : numbers.format(value)}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{note}</p>
            </article>
          ))}
        </div>
        {jobs?.length === 100 && (
          <p className="text-xs text-muted-foreground">
            O resumo considera até 100 publicações retornadas pela fila.
          </p>
        )}
      </section>
      <section aria-labelledby="tiktok-overview-queue" className={`${card} overflow-hidden`}>
        <header className="flex flex-wrap items-center gap-3 px-4 pt-4 sm:px-5 sm:pt-5">
          <span className={iconStyle}>
            <Video className="size-5" aria-hidden />
          </span>
          <h2 id="tiktok-overview-queue" className="flex-1 font-display text-lg font-semibold">
            Fila recente
          </h2>
          {pending && (
            <span className="rounded-full border border-border bg-muted/50 px-2.5 py-1 text-xs font-medium text-muted-foreground">
              {numbers.format(pending.length)} na fila
            </span>
          )}
        </header>
        {recent?.length ? (
          <ul className="divide-y divide-border px-4 py-2 sm:px-5">
            {recent.map(({ id, title, publishAt, state }) => (
              <li key={id} className="flex flex-wrap items-start justify-between gap-2 py-3">
                <div className="min-w-0">
                  <p className="break-words text-sm font-semibold">{title || "Vídeo sem título"}</p>
                  <time dateTime={publishAt} className="text-xs text-muted-foreground">
                    {dateTime.format(new Date(publishAt))}
                  </time>
                </div>
                <span className="rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground">
                  {statuses[state]}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-5 text-sm text-muted-foreground sm:px-5">
            {jobs ? "Nenhuma publicação na fila." : "Dados da fila indisponíveis."}
          </p>
        )}
        <button
          type="button"
          onClick={() => openSection("queue")}
          className={`flex min-h-12 w-full items-center justify-between gap-2 border-t border-border px-4 text-left text-sm font-semibold text-brand-red hover:bg-primary/5 sm:px-5 ${buttonFocus}`}
        >
          Ver fila de publicações
          <ArrowRight className="size-4 shrink-0" aria-hidden />
        </button>
      </section>
      <section aria-labelledby="tiktok-overview-actions" className="space-y-3">
        <h2 id="tiktok-overview-actions" className="font-display text-lg font-semibold">
          Ações rápidas
        </h2>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,10rem),1fr))] gap-3">
          {actions.map(({ section, label, icon: Icon }) => (
            <button
              key={section}
              type="button"
              onClick={() => openSection(section)}
              className={`${card} ${buttonFocus} flex min-h-12 items-center gap-2 p-3 text-left text-sm font-semibold hover:border-primary/25 hover:bg-primary/5`}
            >
              <span className={iconStyle}>
                <Icon className="size-4" aria-hidden />
              </span>
              {label}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
