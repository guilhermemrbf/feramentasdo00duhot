import { useState } from "react";
import { PlayCircle, X } from "lucide-react";
import { previewSocialMedia } from "@/lib/api/social-queue.functions";
import type { loadSocialQueue } from "@/lib/social-queue.server";
import type { listSocialConnections } from "@/lib/api/social-oauth.functions";
import { pendingStates } from "./TikTokOverview";
import { Button } from "@/components/ui/button";

type Scope = { workspaceId: string; provider: "youtube" | "tiktok" };
type Jobs = Awaited<ReturnType<typeof loadSocialQueue>>["jobs"];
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
  const [filter, setFilter] = useState("");
  const [term, setTerm] = useState("");
  const [limit, setLimit] = useState(15);
  const active = accounts.filter((a) => a.status !== "reconnect_required");
  const names = new Map(media.map((m) => [m.id, m.name]));
  const profiles = new Map(accounts.map((a) => [a.id, a.displayName || a.username]));
  const title = (j: Jobs[number]) => j.title || names.get(j.mediaAssetId) || "Vídeo sem título";
  const pending = (j: Jobs[number]) => pendingStates.includes(j.state);
  const issue = (j: Jobs[number]) => ["blocked", "review"].includes(j.state);
  const queue = section === "queue";
  const items = jobs
    .filter(
      (j) =>
        (!filter || filter === j.accountId) &&
        (section === "alerts"
          ? issue(j)
          : section === "results"
            ? j.state === "published"
            : pending(j) === queue) &&
        title(j).toLowerCase().includes(term.trim().toLowerCase()),
    )
    .sort((a, b) => (queue ? 1 : -1) * (Date.parse(a.publishAt) - Date.parse(b.publishAt)));
  return (
    <div className="space-y-4 text-sm">
      {section === "results" && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {active.map((a) => {
            const list = jobs.filter((j) => j.accountId === a.id);
            return (
              <article
                key={a.id}
                className="rounded-2xl border border-border bg-card p-5 shadow-sm"
              >
                <h3 className="truncate text-base font-semibold">{profiles.get(a.id)}</h3>
                <dl className="mt-4 grid grid-cols-3 gap-2">
                  {[
                    ["Publicados", list.filter((j) => j.state === "published").length],
                    ["Na fila", list.filter(pending).length],
                    ["Atenção", list.filter(issue).length],
                  ].map(([k, v]) => (
                    <div key={k}>
                      <dt className="text-xs text-muted-foreground">{k}</dt>
                      <dd className="text-2xl font-semibold tabular-nums">{v}</dd>
                    </div>
                  ))}
                </dl>
              </article>
            );
          })}
        </div>
      )}
      <section className="rounded-2xl border border-border bg-card shadow-sm">
        <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
          <input
            className="min-h-11 w-full min-w-0 flex-1 rounded-xl border border-border bg-background px-3 sm:min-w-48"
            placeholder="Buscar vídeo"
            aria-label="Buscar vídeo"
            value={term}
            onChange={(e) => {
              setTerm(e.target.value);
              setLimit(15);
            }}
          />
          <select
            className="min-h-11 max-w-full rounded-xl border border-border bg-background px-3"
            aria-label="Filtrar por conta"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setLimit(15);
            }}
          >
            <option value="">Todas as contas</option>
            {active.map((a) => (
              <option key={a.id} value={a.id}>
                {profiles.get(a.id)}
              </option>
            ))}
          </select>
          <Button variant="outline" onClick={refresh} disabled={busy}>
            {queue ? "Atualizar fila" : "Atualizar"}
          </Button>
        </div>
        {!items.length ? (
          <p className="p-6 text-muted-foreground">
            {filter || term
              ? "Nenhum vídeo com esses filtros."
              : queue
                ? "Nenhum vídeo na fila."
                : section === "alerts"
                  ? "Nenhuma publicação precisa de atenção."
                  : "Nenhuma publicação para mostrar."}
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {items.slice(0, limit).map((j) => (
              <li key={j.id} className="flex flex-wrap items-center gap-3 p-4 hover:bg-muted/30">
                <div className="min-w-0 flex-auto basis-60">
                  <strong className="block break-words">{title(j)}</strong>
                  <p className="mt-1 text-muted-foreground">
                    {profiles.get(j.accountId) || "Conta indisponível"} ·{" "}
                    {new Date(j.publishAt).toLocaleString("pt-BR")}
                    {j.privateShort && " · Privado"}
                  </p>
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
                {j.state === "queued" && (
                  <Button
                    disabled={busy}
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
          <Button className="m-4" variant="outline" onClick={() => setLimit((n) => n + 15)}>
            Ver mais
          </Button>
        )}
      </section>
    </div>
  );
}
