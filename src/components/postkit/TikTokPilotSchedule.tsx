import { Link } from "@tanstack/react-router";
import { AppShell } from "@/components/AppShell";
import { NavIcon } from "@/components/NavIcon";
import { NetworkNavigation } from "./NetworkNavigation";
import { TikTokOverview, pendingStates } from "./TikTokOverview";
import { ArrowLeft } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart3,
  CalendarClock,
  History,
  LayoutDashboard,
  Library,
  ListOrdered,
  Users,
} from "lucide-react";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { TikTokDriveImport } from "./TikTokDriveImport";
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

const groups = [
  [
    { id: "overview", label: "Visão geral", icon: LayoutDashboard, tone: "dashboard" },
    { id: "results", label: "Resultados", icon: BarChart3, tone: "analytics" },
  ],
  [
    { id: "schedule", label: "Agendar vídeo", icon: CalendarClock, tone: "fila" },
    { id: "queue", label: "Fila de publicação", icon: ListOrdered, tone: "publicacoes" },
    { id: "history", label: "Histórico", icon: History, tone: "historico" },
  ],
  [
    { id: "library", label: "Biblioteca", icon: Library, tone: "biblioteca" },
    { id: "accounts", label: "Contas conectadas", icon: Users, tone: "contas" },
  ],
] as const;
const sections = groups.flat();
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
const queueReasons: Record<string, string> = {
  unaudited_client_can_only_post_to_private_accounts:
    "O TikTok exige uma conta privada enquanto o aplicativo estiver em auditoria. Defina o perfil como privado no TikTok e revise antes de agendar novamente.",
  spam_risk_too_many_posts:
    "O TikTok atingiu o limite de publicações deste perfil. Confira a fila e tente outro dia.",
  reached_active_user_cap:
    "O TikTok atingiu o limite de contas que podem publicar pelo aplicativo hoje. Confira a fila e tente outro dia.",
  auth_removed: "O TikTok revogou a autorização. Reconecte o perfil antes de agendar novamente.",
};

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
  controls,
  userId,
  workspaceId,
  connect,
  connectionError,
}: {
  controls: ReactNode;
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
  const [selected, setSelected] = useState<string[]>([]);
  const [day, setDay] = useState("");
  const [dates, setDates] = useState<Record<string, string>>({});
  const [daily, setDaily] = useState([""]);
  const [slots, setSlots] = useState<Record<string, string>>({});
  const [uncertainAssets, setUncertainAssets] = useState<string[]>([]);
  const [librarySearch, setLibrarySearch] = useState("");
  const [libraryPage, setLibraryPage] = useState(1);
  const [receipt, setReceipt] = useState("");
  const [scheduledReceipt, setScheduledReceipt] = useState<{ id: string; message: string }>();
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
  const pending = data?.jobs.filter((job) => pendingStates.includes(job.state)).reverse() ?? [];
  const past = data?.jobs.filter((job) => !pendingStates.includes(job.state)) ?? [];
  const scheduleNotice =
    scheduledReceipt &&
    data?.jobs.some((job) => job.id === scheduledReceipt.id && job.state === "queued")
      ? scheduledReceipt.message
      : "";
  const selectedMedia = selected.flatMap((id) => {
    const item = data?.media.find((video) => video.id === id);
    return item ? [item] : [];
  });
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

  function toggleVideo(id: string) {
    setSelected((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
    if (id === assetId) setAssetId("");
  }

  const times = daily.slice(0, selectedMedia.length);
  const repeated = new Set(times.filter(Boolean)).size !== times.filter(Boolean).length;
  function distribute() {
    if (!day || !times.length || times.includes("") || repeated) return;
    const ordered = [...times].sort();
    const days: Record<string, string> = {};
    const hours: Record<string, string> = {};
    selectedMedia.forEach(({ id }, index) => {
      const date = new Date(day + "T00:00:00Z");
      date.setUTCDate(date.getUTCDate() + Math.floor(index / ordered.length));
      days[id] = date.toISOString().slice(0, 10);
      hours[id] = ordered[index % ordered.length];
    });
    setAssetId("");
    setDates(days);
    setSlots(hours);
  }

  function openPlanner() {
    if (active.length === 1) setAccountId(active[0].id);
    openSection("schedule");
  }

  return (
    <AppShell
      dashboard="tiktok"
      workspaceNavigation={(closeMenu) => (
        <nav
          aria-label="Seções do Automatic Post TikTok"
          className="workspace-sidebar-subnav automatic-subnav"
        >
          {groups.map((group) => (
            <div key={group[0].id} className="automatic-subgroup">
              {group.map(({ id, label, icon: Icon, tone }) => (
                <button
                  key={id}
                  type="button"
                  aria-current={section === id ? "page" : undefined}
                  className={`tool-nav-link w-full text-left ${section === id ? "is-active" : ""}`}
                  onClick={() => {
                    closeMenu();
                    openSection(id);
                  }}
                >
                  <NavIcon name={tone} icon={Icon} size="small" />
                  {label}
                </button>
              ))}
            </div>
          ))}
        </nav>
      )}
    >
      <div className="automatic-workspace">{controls}</div>
      <main className="mx-auto w-full min-w-0 max-w-[1600px] space-y-4 px-4 py-3 text-sm sm:px-6 sm:py-5">
        <header className="space-y-3">
          <NetworkNavigation active="tiktok" workspaceId={workspaceId} />
          <div className="flex flex-wrap items-center gap-3">
            {section === "overview" ? (
              <Link
                to="/ferramentas"
                className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-border bg-card px-3 font-medium hover:bg-muted"
              >
                <ArrowLeft size={16} />
                Voltar
              </Link>
            ) : (
              <Button variant="outline" onClick={() => openSection("overview")}>
                <ArrowLeft size={16} />
                Voltar
              </Button>
            )}
            <h1
              tabIndex={-1}
              id={section === "overview" ? sectionHeading("overview") : undefined}
              className="font-display text-lg font-semibold tracking-tight sm:text-2xl"
            >
              {sections.find((item) => item.id === section)?.label}
            </h1>
            <span className="ml-auto rounded-full border px-3 py-1 text-xs text-muted-foreground">
              TikTok · Somente eu
            </span>
          </div>
        </header>
        {connectionError && <p role="alert">{connectionError}</p>}
        <p
          role="status"
          className={
            receipt || scheduleNotice ? "rounded-xl border border-border bg-card p-3" : "sr-only"
          }
        >
          {receipt || scheduleNotice}
        </p>
        <section hidden={section !== "overview"} aria-labelledby={sectionHeading("overview")}>
          <TikTokOverview
            jobs={data?.jobs}
            connected={active.length}
            library={data?.media.length}
            openSection={openSection}
          />
          {data && !data.publishingEnabled && (
            <p role="status">Os agendamentos do piloto estão desativados nesta operação.</p>
          )}
        </section>
        <section
          hidden={section !== "accounts"}
          aria-labelledby={sectionHeading("accounts")}
          className={panel}
        >
          <h2 id={sectionHeading("accounts")} tabIndex={-1} className="sr-only">
            Contas
          </h2>
          {accounts.length === 0 && <p>Nenhum perfil do TikTok conectado.</p>}
          {accounts.length > 0 && (
            <ul className="grid gap-2 sm:grid-cols-2">
              {accounts.map((item) => (
                <li
                  key={item.id}
                  className="flex min-w-0 items-start gap-3 break-words rounded-xl border border-border p-4"
                >
                  <span className="rounded-lg bg-muted p-2 text-muted-foreground">
                    <Users size={20} aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <strong>{item.displayName || item.username || "Perfil do TikTok"}</strong>
                    {item.displayName && item.username && (
                      <p className="text-muted-foreground">{item.username}</p>
                    )}
                    <p className="mt-2 inline-flex rounded-full border border-border px-2 py-1 text-xs font-medium">
                      {item.status === "reconnect_required" ? "Reconexão necessária" : "Conectado"}
                    </p>
                  </div>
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
              <h2 id={sectionHeading("library")} tabIndex={-1} className="sr-only">
                Biblioteca
              </h2>
              <p className="text-muted-foreground">Vídeos do Drive disponíveis nesta operação.</p>
              <TikTokDriveImport
                workspaceId={workspaceId}
                onImported={() => void queue.refetch()}
              />
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-3 py-2">
                <p role="status">
                  {selectedMedia.length}{" "}
                  <span>
                    {selectedMedia.length === 1 ? "vídeo selecionado" : "vídeos selecionados"}
                  </span>
                </p>
                <Button
                  disabled={saving || !selectedMedia.length}
                  onClick={openPlanner}
                  className="min-h-11"
                >
                  Planejar horários
                </Button>
              </div>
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
                    <label className="mt-auto flex min-h-11 cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={selected.includes(item.id)}
                        disabled={saving}
                        onChange={() => toggleVideo(item.id)}
                        aria-label={"Selecionar " + item.name}
                      />
                      Selecionar vídeo
                    </label>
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
                    <label className="min-w-0">
                      Dia do planejamento ({Intl.DateTimeFormat().resolvedOptions().timeZone})
                      <input
                        type="date"
                        className={field}
                        value={day}
                        disabled={saving}
                        onChange={(event) => {
                          setDay(event.target.value);
                          setDates({});
                          setAssetId("");
                        }}
                      />
                    </label>
                  </div>
                  {selectedMedia.length > 1 && (
                    <fieldset disabled={saving} className="min-w-0 space-y-3 rounded-xl border p-3">
                      <legend className="px-1 font-semibold">Distribuir por dia</legend>
                      <label className="block">
                        Vídeos por dia
                        <select
                          className={field}
                          aria-label="Vídeos por dia"
                          value={times.length}
                          onChange={(event) => {
                            const count = Number(event.target.value);
                            setDaily(Array.from({ length: count }, (_, i) => daily[i] ?? ""));
                          }}
                        >
                          {selectedMedia.map((item, i) => (
                            <option key={item.id} value={i + 1}>
                              {i + 1}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {times.map((time, i) => (
                          <label key={i} className="min-w-0">
                            Horário diário {i + 1}
                            <input
                              type="time"
                              className={field}
                              value={time}
                              onChange={(event) => {
                                const value = event.target.value;
                                setDaily((current) => current.map((t, j) => (j === i ? value : t)));
                              }}
                            />
                          </label>
                        ))}
                      </div>
                      {repeated && <p role="alert">Escolha horários diferentes.</p>}
                      <p>
                        Os vídeos seguem a ordem de seleção, do horário mais cedo ao mais tarde.
                        Aplicar substitui as datas e horários abaixo. Nada será publicado antes da
                        sua confirmação.
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={!day || repeated || times.includes("")}
                        onClick={distribute}
                      >
                        Aplicar horários
                      </Button>
                    </fieldset>
                  )}
                  <p className="text-muted-foreground">
                    Defina o horário de cada vídeo. Cada confirmação gera um agendamento na fila.
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    disabled={saving}
                    onClick={() => openSection("library")}
                  >
                    {selectedMedia.length ? "Alterar seleção" : "Escolher vídeos na biblioteca"}
                  </Button>
                  <ul className="grid gap-3 lg:grid-cols-2">
                    {selectedMedia.map((item) => (
                      <li
                        key={item.id}
                        className="min-w-0 space-y-3 rounded-xl border border-border p-3"
                      >
                        <strong className="block break-words">{item.name}</strong>
                        <label className="block">
                          Data
                          <input
                            type="date"
                            className={field}
                            disabled={saving}
                            aria-label={"Data de " + item.name}
                            value={dates[item.id] ?? day}
                            onChange={(event) => {
                              const value = event.target.value;
                              setDates((current) => ({ ...current, [item.id]: value }));
                            }}
                          />
                        </label>
                        <label className="block">
                          Horário
                          <input
                            type="time"
                            aria-label={"Horário de " + item.name}
                            className={field}
                            value={slots[item.id] ?? ""}
                            disabled={saving}
                            onChange={(event) => {
                              const value = event.target.value;
                              setSlots((current) => ({ ...current, [item.id]: value }));
                            }}
                          />
                        </label>
                        {uncertainAssets.includes(item.id) ? (
                          <p role="status">
                            Confira na fila se o agendamento foi salvo antes de tentar novamente.
                          </p>
                        ) : (
                          <Button
                            type="button"
                            variant="outline"
                            className="min-h-11 w-full sm:w-auto"
                            disabled={
                              saving || !account || !(dates[item.id] ?? day) || !slots[item.id]
                            }
                            aria-label={"Revisar " + item.name}
                            aria-pressed={assetId === item.id}
                            onClick={() => {
                              setAssetId(item.id);
                              requestAnimationFrame(() =>
                                document.getElementById("tiktok-video-review")?.focus(),
                              );
                            }}
                          >
                            Revisar vídeo e perfil
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                  {account && asset && (dates[asset.id] ?? day) && slots[asset.id] && (
                    <PrivateVideoForm
                      key={
                        account.id +
                        ":" +
                        asset.id +
                        ":" +
                        (dates[asset.id] ?? day) +
                        ":" +
                        slots[asset.id]
                      }
                      workspaceId={workspaceId}
                      accountId={account.id}
                      assetId={asset.id}
                      name={asset.name}
                      scheduledFor={(dates[asset.id] ?? day) + "T" + slots[asset.id]}
                      saving={saving}
                      setSaving={setSaving}
                      onUncertain={() => setUncertainAssets((current) => [...current, asset.id])}
                      onSaved={(at, id) => {
                        setReceipt("");
                        setScheduledReceipt({
                          id,
                          message:
                            "Vídeo privado agendado para " + at.toLocaleString("pt-BR") + ".",
                        });
                        setSelected((current) => current.filter((id) => id !== asset.id));
                        setAssetId("");
                        openSection(selectedMedia.length > 1 ? "schedule" : "queue");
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
                <h2 id={sectionHeading("queue")} tabIndex={-1} className="sr-only">
                  Fila de publicação
                </h2>
                <Button
                  variant="outline"
                  onClick={() => void queue.refetch()}
                  disabled={queue.isFetching}
                >
                  Atualizar fila
                </Button>
              </div>
              {!pending.length && <p>Nenhum vídeo na fila.</p>}
              <ul className="space-y-3">
                {pending.map((job) => (
                  <li
                    key={job.id}
                    className="space-y-2 break-words rounded-xl border border-border p-4"
                  >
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
                    {job.reason && (
                      <p className="text-muted-foreground">
                        {queueReasons[job.reason] ??
                          "Confira o estado desta publicação no TikTok antes de tentar novamente."}
                      </p>
                    )}
                    {job.state === "queued" && (
                      <Button
                        variant="outline"
                        disabled={!!cancelling}
                        onClick={async () => {
                          setCancelling(job.id);
                          try {
                            const result = await cancelSocialPost({
                              data: { ...scope, id: job.id },
                            });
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
            <section
              hidden={section !== "history"}
              aria-labelledby={sectionHeading("history")}
              className={panel}
            >
              <h2 id={sectionHeading("history")} tabIndex={-1} className="sr-only">
                Histórico
              </h2>
              <p className="text-muted-foreground">
                Publicações concluídas, canceladas ou que precisam de atenção.
              </p>
              {past.length ? (
                <ul className="space-y-2">
                  {past.map((job) => (
                    <li
                      key={job.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3"
                    >
                      <span className="min-w-0 break-words">
                        {job.title ||
                          data.media.find((video) => video.id === job.mediaAssetId)?.name ||
                          "Vídeo"}
                      </span>
                      <span className="text-muted-foreground">
                        {states[job.state] || "Estado indisponível"}
                      </span>
                      <p className="w-full text-xs text-muted-foreground">
                        {accounts.find((item) => item.id === job.accountId)?.displayName ||
                          "Perfil do TikTok"}{" "}
                        · {new Date(job.publishAt).toLocaleString("pt-BR")}
                      </p>
                      {job.reason && (
                        <p className="w-full text-muted-foreground">
                          {queueReasons[job.reason] ??
                            "Confira o estado desta publicação no TikTok antes de tentar novamente."}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>Nenhuma publicação encerrada ainda.</p>
              )}
            </section>
            <section
              hidden={section !== "results"}
              aria-labelledby={sectionHeading("results")}
              className={panel}
            >
              <h2 id={sectionHeading("results")} tabIndex={-1} className="sr-only">
                Resultados
              </h2>
              <p className="text-muted-foreground">
                Acompanhe o que foi enviado, processado e publicado nesta operação.
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  ["Publicados", data.jobs.filter((job) => job.state === "published").length],
                  [
                    "Processando",
                    data.jobs.filter((job) => ["processing", "sending"].includes(job.state)).length,
                  ],
                  ["Na fila", data.jobs.filter((job) => job.state === "queued").length],
                  [
                    "Com atenção",
                    data.jobs.filter((job) => ["blocked", "review"].includes(job.state)).length,
                  ],
                ].map(([label, value]) => (
                  <div key={String(label)} className="rounded-xl border border-border p-3">
                    <strong className="block text-xl">{value}</strong>
                    <span>{label}</span>
                  </div>
                ))}
              </div>
              <p className="text-muted-foreground">
                Visualizações detalhadas dependem das métricas retornadas pelo TikTok para cada
                conta conectada.
              </p>
            </section>
          </>
        )}
      </main>
    </AppShell>
  );
}

function PrivateVideoForm({
  workspaceId,
  accountId,
  assetId,
  name,
  scheduledFor,
  saving,
  setSaving,
  onSaved,
  onUncertain,
}: {
  workspaceId: string;
  accountId: string;
  assetId: string;
  name: string;
  scheduledFor: string;
  saving: boolean;
  setSaving: (value: boolean) => void;
  onSaved: (at: Date, id: string) => void;
  onUncertain: () => void;
}) {
  const [details, setDetails] = useState<{
    creator: TikTokCreatorInfo;
    url: string;
  }>();
  const [loading, setLoading] = useState(false);
  const [duration, setDuration] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [privacy, setPrivacy] = useState("");
  const [coverMs, setCoverMs] = useState<number>();
  const [discloseCommercial, setDiscloseCommercial] = useState(false);
  const [ownBrand, setOwnBrand] = useState(false);
  const [paidPartnership, setPaidPartnership] = useState(false);
  const [approved, setApproved] = useState(false);
  const [music, setMusic] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState("");
  const canSchedule =
    details &&
    duration > 0 &&
    duration <= details.creator.maxVideoDurationSeconds &&
    privacy === "SELF_ONLY" &&
    (!discloseCommercial || (ownBrand && !paidPartnership)) &&
    approved &&
    music;

  async function loadPreview() {
    setLoading(true);
    setError("");
    setDetails(undefined);
    setDuration(0);
    setPrivacy("");
    setCoverMs(undefined);
    setDiscloseCommercial(false);
    setOwnBrand(false);
    setPaidPartnership(false);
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
    const at = new Date(scheduledFor);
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
            allowComments: !details.creator.commentsDisabled && data.has("comments"),
            allowDuet: !details.creator.duetDisabled && data.has("duet"),
            allowStitch: !details.creator.stitchDisabled && data.has("stitch"),
            brandOrganic: discloseCommercial && ownBrand,
            brandedContent: false,
            isAigc: data.has("ai"),
            acceptedMusicUsage: music,
            videoCoverTimestampMs: coverMs,
          },
        },
      });
      if ("id" in result && result.id) {
        onSaved(at, result.id);
      } else {
        setError("error" in result && result.error ? result.error : "Agendamento indisponível.");
      }
    } catch {
      setUncertain(true);
      onUncertain();
      setError(
        "Não foi possível confirmar o agendamento. Atualize a fila e confira antes de tentar novamente.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      className="space-y-3 rounded-xl border border-border p-4"
      aria-labelledby="tiktok-video-review"
    >
      <h3 className="break-words font-semibold" id="tiktok-video-review" tabIndex={-1}>
        Revisão de {name}
      </h3>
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
            <strong>{details.creator.creatorNickname || details.creator.creatorUsername}</strong> ·
            @{details.creator.creatorUsername}
          </p>
          <p>{new Date(scheduledFor).toLocaleString("pt-BR")}</p>
          <video
            key={details.url}
            ref={videoRef}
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
              Visibilidade no TikTok
              <select
                value={privacy}
                required
                className={field}
                onChange={(event) => setPrivacy(event.target.value)}
                aria-describedby="tiktok-privacy-hint"
              >
                <option value="">Escolha quem pode ver</option>
                <option value="SELF_ONLY" disabled={discloseCommercial && paidPartnership}>
                  Somente eu
                </option>
                <option value="PUBLIC_TO_EVERYONE" disabled>
                  Público
                </option>
              </select>
            </label>
            <p id="tiktok-privacy-hint" className="text-muted-foreground">
              A publicação pública depende da auditoria do TikTok.
            </p>
            <div className="space-y-2">
              <h4 className="font-semibold">Capa do vídeo</h4>
              <p className="text-muted-foreground">
                Pause a prévia no quadro desejado e use-o como capa.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={!duration}
                  onClick={() => {
                    if (!videoRef.current) return;
                    videoRef.current.pause();
                    setCoverMs(
                      Math.min(
                        Math.floor(videoRef.current.currentTime * 1000),
                        Math.ceil(duration * 1000) - 1,
                      ),
                    );
                    setApproved(false);
                  }}
                >
                  Usar quadro atual
                </Button>
                {coverMs !== undefined && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setCoverMs(undefined);
                      setApproved(false);
                    }}
                  >
                    Restaurar primeiro quadro
                  </Button>
                )}
              </div>
              <p role="status">
                {coverMs === undefined
                  ? "Primeiro quadro do vídeo"
                  : `Quadro em ${(coverMs / 1000).toLocaleString("pt-BR")} s`}
              </p>
            </div>
            <div className="space-y-2">
              <h4 className="font-semibold">Interações</h4>
              {[
                {
                  name: "comments",
                  label: "Permitir comentários",
                  disabled: details.creator.commentsDisabled,
                },
                { name: "duet", label: "Permitir Dueto", disabled: details.creator.duetDisabled },
                {
                  name: "stitch",
                  label: "Permitir Costura",
                  disabled: details.creator.stitchDisabled,
                },
              ].map((item) => (
                <label
                  key={item.name}
                  className={item.disabled ? "flex gap-2 text-muted-foreground" : "flex gap-2"}
                >
                  <input type="checkbox" name={item.name} disabled={item.disabled} />
                  {item.label}
                  {item.disabled && " (indisponível neste perfil)"}
                </label>
              ))}
            </div>
            <div className="space-y-2">
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={discloseCommercial}
                  onChange={(event) => setDiscloseCommercial(event.target.checked)}
                />
                Divulgar conteúdo comercial
              </label>
              {discloseCommercial && (
                <div className="space-y-2 pl-4">
                  <label className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      checked={ownBrand}
                      onChange={(event) => setOwnBrand(event.target.checked)}
                    />
                    Minha marca
                  </label>
                  <label className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      checked={paidPartnership}
                      disabled={privacy === "SELF_ONLY"}
                      onChange={(event) => setPaidPartnership(event.target.checked)}
                      aria-describedby="tiktok-partnership-hint"
                    />
                    Parceria paga com outra marca
                  </label>
                  <p id="tiktok-partnership-hint" className="text-muted-foreground">
                    Para parceria paga, o TikTok exige uma visibilidade compatível, indisponível
                    neste piloto.
                  </p>
                  {paidPartnership ? (
                    <p role="alert">
                      O TikTok identificaria este vídeo como parceria paga. O piloto privado não
                      permite agendá-lo.
                    </p>
                  ) : ownBrand ? (
                    <p>O TikTok identificará este vídeo como conteúdo promocional.</p>
                  ) : (
                    <p>Indique se o vídeo promove sua marca ou outra empresa.</p>
                  )}
                </div>
              )}
            </div>
            <label className="flex items-start gap-2">
              <input type="checkbox" name="ai" className="mt-1" />
              Este vídeo contém conteúdo gerado por IA
            </label>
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
                {discloseCommercial && paidPartnership && (
                  <>
                    <a
                      href="https://www.tiktok.com/legal/page/global/bc-policy/en"
                      target="_blank"
                      rel="noreferrer"
                      className="underline"
                    >
                      Política de Conteúdo de Marca
                    </a>{" "}
                    e com a{" "}
                  </>
                )}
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
            <p className="text-muted-foreground">
              No horário escolhido, o TikTok pode levar alguns minutos para processar a publicação.
            </p>
          </fieldset>
        </form>
      )}
    </section>
  );
}
