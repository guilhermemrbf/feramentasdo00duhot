import { useQuery } from "@tanstack/react-query";
import { CalendarClock, LayoutDashboard, Library, ListOrdered, Users } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { TikTokCreatorInfo } from "@/lib/automatic-post-tiktok.server";
import { listSocialConnections } from "@/lib/api/social-oauth.functions";
import {
  cancelSocialPost,
  getTikTokOptions,
  listSocialQueue,
  previewSocialMedia,
  scheduleSocialPost,
} from "@/lib/api/social-queue.functions";

const sections = [
  { id: "overview", label: "Visão geral", icon: LayoutDashboard },
  { id: "library", label: "Biblioteca", icon: Library },
  { id: "schedule", label: "Agendar", icon: CalendarClock },
  { id: "queue", label: "Fila", icon: ListOrdered },
  { id: "accounts", label: "Contas", icon: Users },
] as const;

type Section = (typeof sections)[number]["id"];

const libraryPageSize = 24;
const normalizeName = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR");

const panel = "min-w-0 space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-6";
const field =
  "mt-1 block min-h-11 w-full min-w-0 rounded-md border border-border bg-background px-3 py-2 focus-visible:outline-2 focus-visible:outline-primary";
const states: Record<string, string> = {
  queued: "Agendado",
  processing: "Processando",
  sending: "Enviando",
  published: "Publicado",
  review: "Verifique o resultado no TikTok",
  blocked: "Bloqueado",
  cancelled: "Cancelado",
};

export function TikTokPilotSchedule({
  userId,
  workspaceId,
  connect,
  connectionError,
}: {
  userId: string;
  workspaceId: string;
  connect: ReactNode;
  connectionError?: string;
}) {
  const scope = { workspaceId, provider: "tiktok" as const };
  const key = ["tiktok-pilot", userId, workspaceId];
  const connections = useQuery({
    queryKey: [...key, "accounts"],
    queryFn: () => listSocialConnections({ data: { workspaceId } }),
    retry: false,
  });
  const enabled = connections.data?.configured.tiktok === true;
  const queue = useQuery({
    queryKey: [...key, "queue"],
    queryFn: () => listSocialQueue({ data: scope }),
    enabled,
    retry: false,
  });
  const [section, setSection] = useState<Section>(connectionError ? "accounts" : "overview");
  const [accountId, setAccountId] = useState("");
  const [assetId, setAssetId] = useState("");
  const [librarySearch, setLibrarySearch] = useState("");
  const [libraryPage, setLibraryPage] = useState(1);
  const [receipt, setReceipt] = useState("");
  const [cancelling, setCancelling] = useState("");
  const [saving, setSaving] = useState(false);
  const accounts =
    connections.data?.accounts.filter((account) => account.provider === "tiktok") ?? [];
  const active = accounts.filter((account) => account.status !== "reconnect_required");
  const account = active.find((item) => item.id === accountId);
  const asset = queue.data?.media.find((item) => item.id === assetId);

  if (connections.isPending) return <p role="status">Consultando o acesso ao piloto…</p>;
  if (connections.isError)
    return (
      <div className="space-y-2">
        <p role="alert">Não foi possível consultar o acesso ao piloto.</p>
        <Button variant="outline" onClick={() => void connections.refetch()}>
          Tentar novamente
        </Button>
      </div>
    );
  if (!enabled)
    return (
      <p role="status">Acesso autorizado. A configuração do login do TikTok está incompleta.</p>
    );

  const data = queue.data && !("error" in queue.data && queue.data.error) ? queue.data : undefined;
  const search = normalizeName(librarySearch.trim());
  const matchingMedia =
    data?.media.filter((item) => !search || normalizeName(item.name).includes(search)) ?? [];
  const pageCount = Math.max(1, Math.ceil(matchingMedia.length / libraryPageSize));
  const page = Math.min(libraryPage, pageCount);
  const pageMedia = matchingMedia.slice((page - 1) * libraryPageSize, page * libraryPageSize);
  const sectionHeading = (id: Section) => "tiktok-pilot-heading-" + id;

  function openSection(next: Section) {
    setSection(next);
    requestAnimationFrame(() => document.getElementById(sectionHeading(next))?.focus());
  }

  return (
    <div className="space-y-4 text-sm">
      <nav
        aria-label="Seções do Automatic Post TikTok"
        className="grid grid-cols-3 gap-2 sm:grid-cols-5"
      >
        {sections.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-current={section === id ? "page" : undefined}
            onClick={() => openSection(id)}
            className="flex min-h-12 min-w-0 items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-2 py-2 text-xs font-semibold hover:border-red-500 focus-visible:outline-2 focus-visible:outline-red-500 aria-[current=page]:border-red-500 aria-[current=page]:bg-red-500/10 sm:text-sm"
          >
            <Icon size={17} className="shrink-0" aria-hidden="true" />
            {label}
          </button>
        ))}
      </nav>
      {connectionError && <p role="alert">{connectionError}</p>}
      <p
        role="status"
        className={receipt ? "rounded-xl border border-border bg-card p-3" : "sr-only"}
      >
        {receipt}
      </p>
      <section
        hidden={section !== "overview"}
        aria-labelledby={sectionHeading("overview")}
        className={panel}
      >
        <h2 id={sectionHeading("overview")} tabIndex={-1} className="text-lg font-semibold">
          Visão geral
        </h2>
        <p className="text-muted-foreground">
          Escolha um vídeo do Drive, revise o perfil e confirme o horário. Os vídeos ficam com a
          visibilidade Somente eu.
        </p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {(
            [
              { id: "accounts", label: "Perfis conectados", value: active.length },
              { id: "library", label: "Vídeos na biblioteca", value: data?.media.length },
              {
                id: "queue",
                label: "Vídeos agendados",
                value: data?.jobs.filter((job) => job.state === "queued").length,
              },
            ] as const
          ).map(({ id, label, value }) => (
            <button
              key={id}
              type="button"
              onClick={() => openSection(id)}
              className="min-w-0 rounded-xl border border-border p-3 text-left hover:border-red-500 focus-visible:outline-2 focus-visible:outline-red-500"
            >
              <span className="block text-xl font-semibold">{value ?? "—"}</span>
              {label}
            </button>
          ))}
        </div>
        {data && !data.publishingEnabled && (
          <p role="status">Os agendamentos do piloto estão desativados nesta operação.</p>
        )}
        <Button
          onClick={() => openSection(active.length ? "library" : "accounts")}
          className="min-h-11 w-full sm:w-auto"
        >
          {active.length ? "Escolher vídeo na biblioteca" : "Gerenciar contas"}
        </Button>
      </section>
      <section
        hidden={section !== "accounts"}
        aria-labelledby={sectionHeading("accounts")}
        className={panel}
      >
        <h2 id={sectionHeading("accounts")} tabIndex={-1} className="text-lg font-semibold">
          Contas
        </h2>
        {accounts.length === 0 && <p>Nenhum perfil do TikTok conectado.</p>}
        {accounts.length > 0 && (
          <ul className="grid gap-2 sm:grid-cols-2">
            {accounts.map((item) => (
              <li key={item.id} className="break-words rounded-xl border border-border p-3">
                <strong>{item.displayName || item.username || "Perfil do TikTok"}</strong>
                {item.displayName && item.username && (
                  <p className="text-muted-foreground">{item.username}</p>
                )}
                <p>{item.status === "reconnect_required" ? "Reconexão necessária" : "Conectado"}</p>
              </li>
            ))}
          </ul>
        )}
        {connect}
      </section>
      {queue.isPending && <p role="status">Carregando os vídeos e os agendamentos…</p>}
      {(queue.isError || Boolean(queue.data && "error" in queue.data && queue.data.error)) && (
        <div className="space-y-2">
          <p role="alert">Não foi possível consultar os vídeos e os agendamentos.</p>
          <Button variant="outline" onClick={() => void queue.refetch()}>
            Atualizar fila
          </Button>
        </div>
      )}
      {data && (
        <>
          <section
            hidden={section !== "library"}
            aria-labelledby={sectionHeading("library")}
            className={panel}
          >
            <h2 id={sectionHeading("library")} tabIndex={-1} className="text-lg font-semibold">
              Biblioteca
            </h2>
            <p className="text-muted-foreground">Vídeos do Drive disponíveis nesta operação.</p>
            {!data.media.length && (
              <p>Importe um vídeo do Drive para a biblioteca desta operação para continuar.</p>
            )}
            {data.media.length > 0 && (
              <label className="block sm:max-w-md">
                Buscar vídeo por nome
                <input
                  type="search"
                  className={field}
                  value={librarySearch}
                  onChange={(event) => {
                    setLibrarySearch(event.target.value);
                    setLibraryPage(1);
                  }}
                />
              </label>
            )}
            {data.media.length > 0 && (
              <p role="status" className="text-muted-foreground">
                {matchingMedia.length === 0
                  ? "Nenhum vídeo encontrado."
                  : `${matchingMedia.length} ${matchingMedia.length === 1 ? "vídeo encontrado" : "vídeos encontrados"} · Página ${page} de ${pageCount}`}
              </p>
            )}
            <ul
              aria-label="Vídeos da biblioteca"
              className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3"
            >
              {pageMedia.map((item) => (
                <li
                  key={item.id}
                  className="flex min-w-0 flex-col items-start gap-3 rounded-xl border border-border p-3"
                >
                  <strong className="w-full break-words">{item.name}</strong>
                  <Button
                    type="button"
                    variant="outline"
                    className="mt-auto min-h-11"
                    aria-label={"Escolher " + item.name}
                    disabled={saving}
                    onClick={() => {
                      setAssetId(item.id);
                      if (active.length === 1) setAccountId(active[0].id);
                      openSection("schedule");
                    }}
                  >
                    {item.id === assetId ? "Continuar com este vídeo" : "Escolher vídeo"}
                  </Button>
                </li>
              ))}
            </ul>
            {pageCount > 1 && (
              <nav aria-label="Páginas da biblioteca" className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  className="min-h-11"
                  disabled={page === 1}
                  onClick={() => setLibraryPage(page - 1)}
                >
                  Página anterior
                </Button>
                <Button
                  variant="outline"
                  className="min-h-11"
                  disabled={page === pageCount}
                  onClick={() => setLibraryPage(page + 1)}
                >
                  Próxima página
                </Button>
              </nav>
            )}
          </section>
          <section
            hidden={section !== "schedule"}
            aria-labelledby={sectionHeading("schedule")}
            className={panel}
          >
            <h2 id={sectionHeading("schedule")} tabIndex={-1} className="text-lg font-semibold">
              Agendar vídeo privado
            </h2>
            {!data.publishingEnabled ? (
              <p role="status">Os agendamentos do piloto estão desativados nesta operação.</p>
            ) : !active.length ? (
              <div className="space-y-2">
                <p>Conecte um perfil para escolher o destino do vídeo.</p>
                <Button variant="outline" onClick={() => openSection("accounts")}>
                  Ir para Contas
                </Button>
              </div>
            ) : !data.media.length ? (
              <p>Importe um vídeo do Drive para a biblioteca desta operação para continuar.</p>
            ) : (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="min-w-0">
                    <label htmlFor="tiktok-pilot-profile">Perfil do TikTok</label>
                    <select
                      id="tiktok-pilot-profile"
                      className={field}
                      value={accountId}
                      disabled={saving}
                      onChange={(event) => setAccountId(event.target.value)}
                    >
                      <option value="">Escolha um perfil</option>
                      {active.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.displayName} {item.username}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="min-w-0">
                    <p>Vídeo da biblioteca do Drive</p>
                    {asset && <p className="mt-1 break-words font-semibold">{asset.name}</p>}
                    <Button
                      type="button"
                      variant="outline"
                      className="mt-1 min-h-11"
                      disabled={saving}
                      onClick={() => openSection("library")}
                    >
                      {asset ? "Trocar vídeo" : "Escolher vídeo na biblioteca"}
                    </Button>
                  </div>
                </div>
                {account && asset && (
                  <PrivateVideoForm
                    key={account.id + ":" + asset.id}
                    workspaceId={workspaceId}
                    accountId={account.id}
                    assetId={asset.id}
                    saving={saving}
                    setSaving={setSaving}
                    onSaved={(at) => {
                      setReceipt("Vídeo privado agendado para " + at.toLocaleString("pt-BR") + ".");
                      setAssetId("");
                      openSection("queue");
                      void queue.refetch();
                    }}
                  />
                )}
              </>
            )}
          </section>
          <section
            hidden={section !== "queue"}
            aria-labelledby={sectionHeading("queue")}
            className={panel}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id={sectionHeading("queue")} tabIndex={-1} className="text-lg font-semibold">
                Fila do piloto
              </h2>
              <Button
                variant="outline"
                onClick={() => void queue.refetch()}
                disabled={queue.isFetching}
              >
                Atualizar fila
              </Button>
            </div>
            {!data.jobs.length && <p>Nenhum vídeo na fila.</p>}
            <ul className="space-y-3">
              {data.jobs.map((job) => (
                <li key={job.id} className="break-words border-t border-border pt-3">
                  <strong>
                    {job.title ||
                      data.media.find((video) => video.id === job.mediaAssetId)?.name ||
                      "Vídeo"}
                  </strong>
                  <p>
                    {accounts.find((item) => item.id === job.accountId)?.displayName ||
                      "Perfil do TikTok"}
                    {" · "}
                    {new Date(job.publishAt).toLocaleString("pt-BR")}
                    {" · "}
                    {states[job.state] || "Estado indisponível"}
                  </p>
                  {job.state === "queued" && (
                    <Button
                      variant="outline"
                      disabled={!!cancelling}
                      onClick={async () => {
                        setCancelling(job.id);
                        try {
                          const result = await cancelSocialPost({ data: { ...scope, id: job.id } });
                          setReceipt(result.error ?? "Agendamento cancelado.");
                          await queue.refetch();
                        } catch {
                          setReceipt("Confira a fila antes de tentar cancelar novamente.");
                        } finally {
                          setCancelling("");
                        }
                      }}
                    >
                      {cancelling === job.id ? "Cancelando…" : "Cancelar agendamento"}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}

function PrivateVideoForm({
  workspaceId,
  accountId,
  assetId,
  saving,
  setSaving,
  onSaved,
}: {
  workspaceId: string;
  accountId: string;
  assetId: string;
  saving: boolean;
  setSaving: (value: boolean) => void;
  onSaved: (at: Date) => void;
}) {
  const [details, setDetails] = useState<{
    creator: TikTokCreatorInfo;
    url: string;
  }>();
  const [loading, setLoading] = useState(false);
  const [duration, setDuration] = useState(0);
  const [approved, setApproved] = useState(false);
  const [music, setMusic] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState("");
  const canSchedule =
    details &&
    duration > 0 &&
    duration <= details.creator.maxVideoDurationSeconds &&
    approved &&
    music;

  async function loadPreview() {
    setLoading(true);
    setError("");
    setDetails(undefined);
    setDuration(0);
    setApproved(false);
    setMusic(false);
    try {
      const [options, preview] = await Promise.all([
        getTikTokOptions({ data: { workspaceId, accountId } }),
        previewSocialMedia({ data: { workspaceId, provider: "tiktok", mediaAssetId: assetId } }),
      ]);
      if ("error" in options) {
        setError(options.error);
        return;
      }
      if ("error" in preview) {
        setError(preview.error);
        return;
      }
      if (!options.creator.privacyLevels.includes("SELF_ONLY")) {
        setError("O TikTok não oferece a visibilidade Somente eu para este perfil.");
        return;
      }
      setDetails({ creator: options.creator, url: preview.url });
    } catch {
      setError("Não foi possível abrir a prévia. Confira a conexão e o acesso ao Drive.");
    } finally {
      setLoading(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSchedule || saving || uncertain) return;
    setError("");
    const data = new FormData(event.currentTarget);
    const at = new Date(String(data.get("when") ?? ""));
    if (!(at.getTime() > Date.now())) {
      setError("Escolha uma data e hora futuras.");
      return;
    }
    setSaving(true);
    try {
      const result = await scheduleSocialPost({
        data: {
          workspaceId,
          provider: "tiktok",
          accountId,
          mediaAssetId: assetId,
          publishAt: at.toISOString(),
          approved: true,
          settings: {
            creatorUsername: details.creator.creatorUsername,
            privacyLevel: "SELF_ONLY",
            title: String(data.get("caption") ?? ""),
            allowComments: false,
            allowDuet: false,
            allowStitch: false,
            brandOrganic: data.has("own"),
            brandedContent: false,
            isAigc: data.has("ai"),
            acceptedMusicUsage: music,
          },
        },
      });
      if ("id" in result && result.id) {
        onSaved(at);
      } else {
        setError("error" in result && result.error ? result.error : "Agendamento indisponível.");
      }
    } catch {
      setUncertain(true);
      setError(
        "Não foi possível confirmar o agendamento. Atualize a fila e confira antes de tentar novamente.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      <Button
        type="button"
        variant="outline"
        onClick={() => void loadPreview()}
        disabled={loading || saving || uncertain}
      >
        {loading ? "Carregando prévia…" : details ? "Recarregar prévia" : "Revisar vídeo e perfil"}
      </Button>
      {loading && <p role="status">Consultando as permissões e o arquivo do Drive…</p>}
      {error && <p role="alert">{error}</p>}
      {details && (
        <form onSubmit={(event) => void submit(event)} className="space-y-4">
          <p className="break-words">
            <strong>@{details.creator.creatorUsername}</strong> · Visibilidade Somente eu
          </p>
          <video
            key={details.url}
            className="max-h-80 w-full rounded-lg bg-black object-contain"
            aria-label="Prévia do vídeo selecionado"
            src={details.url}
            preload="metadata"
            controls
            playsInline
            onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
            onError={() => {
              setDuration(0);
              setApproved(false);
              setError("Não foi possível reproduzir a prévia. Recarregue para tentar de novo.");
            }}
          />
          {duration > details.creator.maxVideoDurationSeconds && (
            <p role="alert">
              O TikTok aceita até {details.creator.maxVideoDurationSeconds} segundos neste perfil.
            </p>
          )}
          <fieldset
            disabled={saving || uncertain}
            className="grid min-w-0 gap-4"
            onChange={(event) => {
              if (!(event.target instanceof HTMLInputElement && event.target.name === "approval"))
                setApproved(false);
            }}
          >
            <label>
              Legenda (opcional)
              <textarea name="caption" maxLength={2200} rows={3} className={field} />
            </label>
            <label className="min-w-0">
              Data e hora no seu dispositivo ({Intl.DateTimeFormat().resolvedOptions().timeZone})
              <input type="datetime-local" name="when" required className={field} />
            </label>
            <label className="flex items-start gap-2">
              <input type="checkbox" name="own" className="mt-1" />
              Este vídeo divulga minha própria marca
            </label>
            <label className="flex items-start gap-2">
              <input type="checkbox" name="ai" className="mt-1" />
              Este vídeo contém conteúdo gerado por IA
            </label>
            <p>Use o piloto com vídeos próprios sem parceria paga.</p>
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                checked={music}
                onChange={(event) => setMusic(event.target.checked)}
                required
                className="mt-1"
              />
              <span>
                Concordo com a{" "}
                <a
                  href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en"
                  target="_blank"
                  rel="noreferrer"
                  className="underline"
                >
                  confirmação de uso de música
                </a>{" "}
                do TikTok.
              </span>
            </label>
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                name="approval"
                checked={approved}
                onChange={(event) => setApproved(event.target.checked)}
                required
                className="mt-1"
              />
              Revisei o vídeo e autorizo sua publicação privada no perfil e horário escolhidos.
            </label>
            <Button
              type="submit"
              disabled={!canSchedule || saving || uncertain}
              className="min-h-11 w-full sm:w-fit"
            >
              {saving ? "Salvando…" : "Confirmar agendamento privado"}
            </Button>
          </fieldset>
        </form>
      )}
    </div>
  );
}
