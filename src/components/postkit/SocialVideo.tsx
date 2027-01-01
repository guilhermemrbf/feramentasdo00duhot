import { useState } from "react";
import { ArrowUpRight, PlayCircle, X } from "lucide-react";
import { cancelSocialAccountQueue, previewSocialMedia } from "@/lib/api/social-queue.functions";
import type { listSocialConnections } from "@/lib/api/social-oauth.functions";
import { pendingStates, sumSocialMetric, type SocialActivityJob } from "./TikTokOverview";
import { calendarDateInZone } from "@/lib/scheduling";
import { WorkspaceSelect } from "@/components/ui/workspace-select";
import { Button } from "@/components/ui/button";

type Scope = { workspaceId: string; provider: "youtube" | "tiktok" };
type Jobs = SocialActivityJob[];
type Accounts = Awaited<ReturnType<typeof listSocialConnections>>["accounts"];
export function SocialVideo({
  workspaceId,
  accountId,
  jobId,
  provider,
  mediaAssetId,
  title,
}: Scope & { jobId?: string; accountId: string; mediaAssetId: string; title: string }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  async function open() {
    setLoading(true);
    setError("");
    try {
      const result = await previewSocialMedia({
        data: { workspaceId, accountId, provider, mediaAssetId, jobId },
      });
      if ("url" in result && result.url) setUrl(result.url);
      else setError("Confira se o arquivo continua disponível na pasta do Drive.");
    } catch {
      setError("Não foi possível carregar o vídeo. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }
  return (
    <div className="min-w-0 py-1">
      {url ? (
        <div className="relative mx-auto max-w-sm overflow-hidden rounded-xl bg-black">
          <video
            controls
            autoPlay
            playsInline
            src={url}
            aria-label={title}
            className="max-h-[55vh] w-full object-contain"
            onError={() => {
              setUrl("");
              setError("A prévia expirou ou o formato não é compatível. Tente novamente.");
            }}
          />
          <button
            type="button"
            aria-label="Fechar vídeo"
            className="absolute top-2 right-2 rounded-full bg-black/80 p-2 text-white"
            onClick={() => setUrl("")}
          >
            <X size={18} />
          </button>
        </div>
      ) : (
        <Button
          type="button"
          variant="outline"
          disabled={loading}
          onClick={open}
          aria-label={"Assistir ao vídeo original · " + title}
        >
          <PlayCircle />
          {loading ? "Carregando…" : "Assistir ao vídeo"}
        </Button>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm">
          {error}
        </p>
      )}
    </div>
  );
}

const status: Record<Jobs[number]["state"], string> = {
  queued: "Agendado",
  processing: "Processando",
  sending: "Enviando",
  published: "Publicado",
  remote_scheduled: "Programado na rede",
  review: "Conferir envio",
  blocked: "Bloqueado",
  cancelled: "Cancelado",
};
const periods = [
  { value: "", label: "Qualquer data" },
  { value: "today", label: "Hoje" },
  { value: "7", label: "Últimos 7 dias" },
  { value: "30", label: "Últimos 30 dias" },
  { value: "custom", label: "Escolher datas" },
];
const queuePeriods = [
  periods[0],
  periods[1],
  { value: "7", label: "Próximos 7 dias" },
  { value: "30", label: "Próximos 30 dias" },
  periods[4],
];
const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR");
const metricLabels = {
  views: "Visualizações",
  likes: "Curtidas",
  comments: "Comentários",
} as const;
const metrics = Object.entries(metricLabels) as [keyof typeof metricLabels, string][];
const number = new Intl.NumberFormat("pt-BR");
const dateField = "block min-h-11 w-full rounded-lg border border-border bg-background px-2";
const pageSize = 15;

export function SocialActivity({
  section,
  jobs,
  accounts,
  media,
  refresh,
  cancel,
  busy,
  reasons = {},
  ...scope
}: Scope & {
  section: "results" | "queue" | "history" | "alerts";
  jobs: Jobs;
  accounts: Accounts;
  media: { id: string; name: string }[];
  refresh: () => void;
  cancel: (id: string) => void;
  busy: boolean;
  reasons?: Record<string, string>;
}) {
  const [clearing, setClearing] = useState(false);
  const [notice, setNotice] = useState("");
  const [filter, setFilter] = useState("");
  const [term, setTerm] = useState("");
  const [stateFilter, setStateFilter] = useState("");
  const [period, setPeriod] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const active = accounts.filter((a) => a.status !== "reconnect_required");
  const names = new Map(media.map((m) => [m.id, m.name]));
  const profiles = new Map(accounts.map((a) => [a.id, a.displayName || a.username]));
  const title = (j: Jobs[number]) => j.title || names.get(j.mediaAssetId) || "Vídeo sem título";
  const pending = (j: Jobs[number]) => pendingStates.includes(j.state);
  const issue = (j: Jobs[number]) => ["blocked", "review"].includes(j.state);
  const queue = section === "queue";
  const network = scope.provider === "youtube" ? "YouTube" : "TikTok";
  const selectedName = profiles.get(filter);
  const queuedCount = jobs.filter((job) => job.accountId === filter && job.state === "queued").length;
  async function cancelAccount() {
    if (!queue || !selectedName || !queuedCount || busy || clearing) return;
    if (!window.confirm(
      "Cancelar todos os agendamentos pendentes de " + selectedName + " no " + network +
      "? A fila mostra " + queuedCount + " pendente(s). Isso inclui todas as datas e vídeos, mesmo fora dos filtros. Envios iniciados serão mantidos."
    )) return;
    setClearing(true);
    setNotice("");
    try {
      const result = await cancelSocialAccountQueue({data: { ...scope, accountId: filter }});
      setNotice("error" in result ? result.error ?? "Confira a fila atualizada." :
        selectedName + " · " + result.cancelledCount + " agendamento(s) cancelado(s).");
    } catch {
      setNotice("Não foi possível confirmar o cancelamento. Confira a fila antes de tentar de novo.");
    } finally {
      setClearing(false);
      refresh();
    }
  }
  const heading = {
    queue: "O que vai sair a seguir",
    history: "Acompanhe suas publicações",
    alerts: "Publicações que precisam de atenção",
    results: "Desempenho por conta",
  }[section];
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const today = calendarDateInZone(timezone);
  const offset = period === "7" ? 6 : period === "30" ? 29 : 0;
  const minDate =
    period === "custom"
      ? from
      : period
        ? queue
          ? today
          : calendarDateInZone(timezone, -offset)
        : "";
  const maxDate =
    period === "custom" ? to : period ? (queue ? calendarDateInZone(timezone, offset) : today) : "";
  const invalidDates = !!(minDate && maxDate && minDate > maxDate);
  const normalizedTerm = normalize(term.trim());
  const visibleByFilters = (job: Jobs[number]) => {
    if (filter && filter !== job.accountId) return false;
    if (
      normalizedTerm &&
      !normalize(
        [title(job), names.get(job.mediaAssetId), profiles.get(job.accountId)]
          .filter(Boolean)
          .join(" "),
      ).includes(normalizedTerm)
    )
      return false;
    if (invalidDates) return false;
    if (!minDate && !maxDate) return true;
    const time = new Date(job.publishAt);
    if (!Number.isFinite(time.getTime())) return false;
    const date = calendarDateInZone(timezone, 0, time);
    return (!minDate || date >= minDate) && (!maxDate || date <= maxDate);
  };
  const sectionStatuses = Object.entries(status).filter(([value]) =>
    section === "alerts"
      ? ["blocked", "review"].includes(value)
      : section === "results"
        ? value === "published"
        : pendingStates.includes(value) === queue,
  );
  const resetLimit = () => setLimit(pageSize);
  const hasFilters = Boolean(filter || term.trim() || stateFilter || period);
  const resetFilters = () => {
    setFilter("");
    setTerm("");
    setStateFilter("");
    setPeriod("");
    setFrom("");
    setTo("");
    resetLimit();
  };
  const items = jobs
    .filter(
      (j) =>
        visibleByFilters(j) &&
        (!stateFilter || j.state === stateFilter) &&
        (section === "alerts"
          ? issue(j)
          : section === "results"
            ? j.state === "published"
            : pending(j) === queue),
    )
    .sort((a, b) => (queue ? 1 : -1) * (Date.parse(a.publishAt) - Date.parse(b.publishAt)));
  return (
    <div className="space-y-4 text-sm">
      <section aria-label={heading} className="rounded-2xl border border-border bg-card shadow-sm">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
          <div>
            <h2 className="text-base font-semibold">{heading}</h2>
            <p className="text-xs text-muted-foreground">
              Horários em {timezone}
            </p>
          </div>
          <Button variant="outline" onClick={refresh} disabled={busy}>
            {queue ? "Atualizar fila" : "Atualizar"}
          </Button>
        </header>
        <div className="space-y-3 border-b border-border p-4">
          <div className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <label className="space-y-1.5 font-medium">
              <span>Buscar vídeo</span>
              <input
                type="search"
                className="field min-h-11 w-full"
                placeholder="Título ou arquivo"
                aria-label="Buscar vídeo"
                value={term}
                onChange={(event) => {
                  setTerm(event.target.value);
                  resetLimit();
                }}
              />
            </label>
            <label className="space-y-1.5 font-medium">
              <span>Conta</span>
              <WorkspaceSelect
                label="Filtrar por conta"
                value={filter}
                options={[
                  { value: "", label: "Todas as contas" },
                  ...accounts.map((account) => ({
                    value: account.id,
                    label: profiles.get(account.id) || "Conta sem nome",
                  })),
                ]}
                onValueChange={(value) => {
                  setFilter(value);
                  resetLimit();
                }}
              />
            </label>
            {sectionStatuses.length > 1 && (
              <label className="space-y-1.5 font-medium">
                <span>Estado</span>
                <WorkspaceSelect
                  label="Filtrar por estado"
                  value={stateFilter}
                  options={[
                    { value: "", label: "Todos os estados" },
                    ...sectionStatuses.map(([value, label]) => ({ value, label })),
                  ]}
                  onValueChange={(value) => {
                    setStateFilter(value);
                    resetLimit();
                  }}
                />
              </label>
            )}
            <label className="space-y-1.5 font-medium">
              <span>Período</span>
              <WorkspaceSelect
                label="Filtrar por período"
                value={period}
                options={queue ? queuePeriods : periods}
                onValueChange={(value) => {
                  setPeriod(value);
                  resetLimit();
                }}
              />
            </label>
          </div>
          {period === "custom" && (
            <div className="grid gap-3 sm:max-w-xl sm:grid-cols-2">
              <label className="space-y-1">
                <span>De</span>
                <input
                  type="date"
                  aria-label="Data inicial"
                  value={from}
                  className={dateField}
                  onChange={(event) => {
                    setFrom(event.target.value);
                    resetLimit();
                  }}
                />
              </label>
              <label className="space-y-1">
                <span>Até</span>
                <input
                  type="date"
                  aria-label="Data final"
                  value={to}
                  className={dateField}
                  onChange={(event) => {
                    setTo(event.target.value);
                    resetLimit();
                  }}
                />
              </label>
            </div>
          )}
          {invalidDates && <p role="alert">A data inicial precisa vir antes da final.</p>}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p role="status" className="text-muted-foreground">
              {number.format(items.length)} {items.length === 1 ? "publicação" : "publicações"}
            </p>
            {hasFilters && (
              <Button type="button" variant="ghost" onClick={resetFilters}>
                Limpar filtros
              </Button>
            )}
          </div>
        </div>
        {queue && (
          <div className="space-y-2 border-b border-border p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm">{selectedName ? selectedName + " · " + queuedCount + " pendente(s) em todas as datas" : "Selecione uma conta acima para cancelar a fila dela."}</p>
              <Button type="button" variant="outline" disabled={busy || clearing || !selectedName || !queuedCount}
                onClick={cancelAccount}>{clearing ? "Cancelando…" : "Cancelar fila da conta"}</Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Só os agendamentos que ainda aguardam envio serão cancelados.
              {scope.provider === "youtube" && " Se aparecer “Programado na rede”, altere ou cancele no YouTube Studio."}
            </p>
            {notice && <p role="status">{notice}</p>}
          </div>
        )}
        {section === "results" && (
          <div className="grid gap-3 border-b border-border p-4 md:grid-cols-2 xl:grid-cols-3">
            {active
              .filter((account) => !filter || account.id === filter)
              .map((account) => {
                const list = items.filter((job) => job.accountId === account.id);
                return (
                  <article
                    key={account.id}
                    className="rounded-xl border border-border bg-background p-4"
                  >
                    <h3 className="truncate text-base font-semibold">
                      {profiles.get(account.id) || network}
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      {number.format(list.length)} publicados no período
                    </p>
                    <dl className="mt-4 grid grid-cols-3 gap-2">
                      {metrics.map(([key, label]) => {
                        const total = sumSocialMetric(list.map((job) => job[key]));
                        return (
                          <div key={key} className="min-w-0">
                            <dt className="break-words text-xs text-muted-foreground">{label}</dt>
                            <dd className="text-xl font-semibold tabular-nums">
                              {total === null ? "—" : number.format(total)}
                            </dd>
                          </div>
                        );
                      })}
                    </dl>
                  </article>
                );
              })}
            {active.length > 0 && (
              <p className="col-span-full text-xs text-muted-foreground">
                Totais acumulados dos vídeos selecionados. O traço indica que faltam dados.
              </p>
            )}
          </div>
        )}
        {!items.length ? (
          <p className="p-6 text-muted-foreground">
            {hasFilters
              ? "Nenhum vídeo com esses filtros."
              : queue
                ? "Nenhum vídeo na fila."
                : section === "alerts"
                  ? "Nenhuma publicação precisa de atenção."
                  : "Nenhuma publicação para mostrar."}
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {items.slice(0, limit).map((j, index) => (
              <li key={j.id} className="flex flex-wrap items-center gap-3 p-4 hover:bg-muted/30">
                <div className="min-w-0 flex-auto basis-60">
                  <strong className="block break-words">{title(j)}</strong>
                  <p className="mt-1 text-muted-foreground">
                    {profiles.get(j.accountId) || "Conta indisponível"} ·{" "}
                    {new Date(j.publishAt).toLocaleString("pt-BR")}
                    {j.privateShort && " · Privado"}
                  </p>
                  {queue && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Posição na fila exibida · {index + 1}
                    </p>
                  )}
                  {j.state === "published" &&
                    metrics.some(([key]) => typeof j[key] === "number") && (
                      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        {metrics.flatMap(([key, label]) => {
                          const value = j[key];
                          return typeof value === "number"
                            ? [
                                <li key={key}>
                                  {label} · {number.format(value)}
                                </li>,
                              ]
                            : [];
                        })}
                      </ul>
                    )}
                  {j.reason && (
                    <p className="mt-2 text-sm">
                      {reasons[j.reason] ?? "Confira o envio na rede antes de tentar novamente."}
                    </p>
                  )}
                </div>
                <span
                  className={
                    "rounded-full px-3 py-1 text-xs font-medium " +
                    (issue(j)
                      ? "bg-amber-500/10 text-amber-600"
                      : j.state === "published"
                        ? "bg-emerald-500/10 text-emerald-600"
                        : "bg-muted")
                  }
                >
                  {status[j.state]}
                </span>
                <SocialVideo
                  {...scope}
                  jobId={j.id}
                  accountId={j.accountId}
                  mediaAssetId={j.mediaAssetId}
                  title={title(j)}
                />
                {j.videoUrl && j.state === "published" && (
                  <Button asChild variant="outline">
                    <a href={j.videoUrl} target="_blank" rel="noopener noreferrer">
                      Abrir no {network} <ArrowUpRight size={16} aria-hidden />
                    </a>
                  </Button>
                )}
                {j.state === "queued" && (
                  <Button
                    disabled={busy || clearing}
                    variant="outline"
                    onClick={() => {
                      if (window.confirm("Cancelar somente este agendamento?")) cancel(j.id);
                    }}
                  >
                    Cancelar
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {limit < items.length && (
          <Button className="m-4" variant="outline" onClick={() => setLimit((n) => n + pageSize)}>
            Ver mais
          </Button>
        )}
      </section>
    </div>
  );
}
