import { SocialVideo, SocialActivity } from "./SocialVideo";
import { Activity } from "lucide-react";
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
  Hash,
  LayoutDashboard,
  Library,
  ListOrdered,
  Settings2,
  Users,
} from "lucide-react";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { SocialPlanner, type SocialPlanItem } from "./SocialPlanner";
import { ScheduleSteps } from "./ScheduleSteps";
import { WorkspaceSelect } from "@/components/ui/workspace-select";
import { driveLabel, TikTokDriveImport } from "./TikTokDriveImport";
import { SocialPreferences } from "./SocialPreferences";
import { Button } from "@/components/ui/button";
import { captionWithHashtags } from "@/lib/postkit-reel-batch";
import type { TikTokCreatorInfo } from "@/lib/automatic-post-tiktok.server";
import {
  disconnectSocialConnection,
  listSocialConnections,
} from "@/lib/api/social-oauth.functions";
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
    { id: "alerts", label: "Alertas e análises", icon: Activity, tone: "alertas" },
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
    { id: "content", label: "Legendas e hashtags", icon: Hash, tone: "biblioteca" },
    { id: "settings", label: "Configurações", icon: Settings2, tone: "dashboard" },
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
  const [section, setSection] = useState<Section>(() => {
    if (connectionError) return "accounts";
    const requested = typeof window === "undefined" ? "" : window.location.hash.slice(1);
    return groups.flat().find(({id}) => id === requested)?.id ?? "overview";
  });
  const [accountId, setAccountId] = useState("");
  const [reviewKey, setReviewKey] = useState<number | undefined>();

  const [selected, setSelected] = useState<string[]>([]);
  const [plan, setPlan] = useState<SocialPlanItem[]>([]);
  const [editingTimes, setEditingTimes] = useState(false);
  const [continuingSchedule, setContinuingSchedule] = useState(false);
  const [uncertainAssets, setUncertainAssets] = useState<string[]>([]);
  const [librarySearch, setLibrarySearch] = useState("");
  const [libraryFolderId, setLibraryFolderId] = useState("");
  const [librarySort, setLibrarySort] = useState<"name-asc" | "name-desc">("name-asc");
  const [libraryPage, setLibraryPage] = useState(1);
  const [receipt, setReceipt] = useState("");
  const [scheduledReceipt, setScheduledReceipt] = useState<{ id: string; message: string }>();
  const [cancelling, setCancelling] = useState("");
  const [saving, setSaving] = useState(false);
  const accounts =
    connections.data?.accounts.filter((account) => account.provider === "tiktok") ?? [];
  const active = accounts.filter((account) => account.status !== "reconnect_required");
  const account =
    active.find((item) => item.id === accountId) ?? (active.length === 1 ? active[0] : undefined);
  const effectiveAccountId = account?.id ?? "";
  const queue = useQuery({
    queryKey: [...key, "queue", effectiveAccountId || "no-account"],
    queryFn: () =>
      listSocialQueue({
        data: { ...scope, ...(effectiveAccountId ? { accountId: effectiveAccountId } : {}) },
      }),
    enabled,
    refetchInterval: (q) =>
      q.state.data?.jobs.some((j) => pendingStates.includes(j.state)) ? 60000 : false,
    retry: false,
  });
  const assetId = plan.find((row) => row.occurrence === reviewKey)?.id ?? "";
  const asset = account && queue.data?.media.find((item) => item.id === assetId);

  if (connections.isPending) return <p role="status">Consultando o acesso ao TikTok…</p>;
  if (connections.isError)
    return (
      <div className="space-y-2">
        <p role="alert">Não foi possível consultar o acesso ao TikTok.</p>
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

  const scheduleNotice =
    scheduledReceipt &&
    data?.jobs.some((job) => job.id === scheduledReceipt.id && job.state === "queued")
      ? scheduledReceipt.message
      : "";
  const libraryMedia = account ? (data?.media ?? []) : [];
  const selectedMedia = selected.flatMap((id) => {
    const item = libraryMedia.find((video) => video.id === id);
    return item ? [item] : [];
  });
  const planned = plan.flatMap((item) => {
    const video = selectedMedia.find(({ id }) => id === item.id);
    return video ? [{ ...item, name: video.name }] : [];
  });
  const scheduled = planned.find((row) => row.occurrence === reviewKey);
  const reviewIndex = planned.findIndex((row) => row.occurrence === reviewKey);
  const nextReview = [...planned.slice(reviewIndex + 1), ...planned.slice(0, Math.max(0, reviewIndex))]
    .find((item) => item.when && !uncertainAssets.includes(item.id));
  const search = normalizeName(librarySearch.trim());
  const folders = Array.from(
    new Set(
      libraryMedia.flatMap((item) => {
        const folderId = item.folderId;
        return folderId ? [folderId] : [];
      }),
    ),
  );
  const matchingMedia = [...libraryMedia]
    .filter((item) => {
      const folderId = item.folderId ?? "";
      return (!search || normalizeName(item.name).includes(search)) &&
        (!libraryFolderId || folderId === libraryFolderId);
    })
    .sort((a, b) => {
      const comparison = a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base", numeric: true });
      return librarySort === "name-desc" ? -comparison : comparison;
    });
  const pageCount = Math.max(1, Math.ceil(matchingMedia.length / libraryPageSize));
  const page = Math.min(libraryPage, pageCount);
  const pageMedia = matchingMedia.slice((page - 1) * libraryPageSize, page * libraryPageSize);
  const sectionHeading = (id: Section) => "tiktok-pilot-heading-" + id;

  const choosingVideos = section === "schedule" && !continuingSchedule && Boolean(data?.publishingEnabled && active.length);

  function openSection(next: Section, continueSchedule = false) {
    if (next === "schedule") setContinuingSchedule(continueSchedule);
    setSection(next);
    requestAnimationFrame(() => document.getElementById(sectionHeading(next))?.focus());
  }

  function selectAccount(nextAccountId: string) {
    if (nextAccountId === effectiveAccountId) return;
    setAccountId(nextAccountId);
    setReviewKey(undefined);
    setSelected([]);
    setPlan([]);
    setEditingTimes(false);
    setContinuingSchedule(false);
    setUncertainAssets([]);
    setLibrarySearch("");
    setLibraryFolderId("");
    setLibrarySort("name-asc");
    setLibraryPage(1);
    setReceipt("");
    setScheduledReceipt(undefined);
  }

  function toggleVideo(id: string) {
    setSelected((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
    setPlan((current) => current.filter((item) => item.id !== id));
    if (id === assetId) setReviewKey(undefined);
  }

  function openReview(key?: number) {
    setReviewKey(key);
    requestAnimationFrame(() => document.getElementById("tiktok-video-review")?.focus());
  }

  function openPlanner() {
    setEditingTimes(true);
    setReviewKey(undefined);
    openSection("schedule", true);
  }

  return (
    <AppShell
      tutorialTab={section}
      dashboard={section === "overview" ? "tiktok" : undefined}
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
            <select
              aria-label="Seções do TikTok"
              className="min-h-11 max-w-full rounded-xl border border-border bg-card px-3 lg:hidden"
              value={section}
              onChange={(e) => openSection(e.target.value as Section)}
            >
              {sections.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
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
              id={
                ["overview", "history", "queue", "alerts", "results"].includes(section)
                  ? sectionHeading(section)
                  : undefined
              }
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
            profiles={active}
            activeAccountIds={active.map((a) => a.id)}
            renderVideo={(job) =>
              section === "overview" ? (
                <SocialVideo
                  key={job.id}
                  {...scope}
                  accountId={job.accountId}
                  jobId={job.id}
                  mediaAssetId={job.mediaAssetId}
                  title={
                    job.title ||
                    data?.media.find((v) => v.id === job.mediaAssetId)?.name ||
                    "Último vídeo"
                  }
                />
              ) : null
            }
            connected={active.length}
            library={data?.media.length}
            openSection={openSection}
          />
          {data && !data.publishingEnabled && (
            <p role="status">Os agendamentos do TikTok estão desativados nesta operação.</p>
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
                    <p className="mt-3 text-xs text-muted-foreground">
                      {data?.jobs.filter((j) => j.accountId === item.id && j.state === "published")
                        .length ?? "—"}{" "}
                      publicados ·{" "}
                      {data?.jobs.filter(
                        (j) => j.accountId === item.id && pendingStates.includes(j.state),
                      ).length ?? "—"}{" "}
                      na fila
                    </p>
                    <Button
                      className="mt-3"
                      variant="outline"
                      disabled={!!cancelling || saving}
                      onClick={async () => {
                        if (
                          !window.confirm(
                            "Desconectar " +
                              (item.displayName || item.username) +
                              "? Os próximos envios dependem desta conta.",
                          )
                        )
                          return;
                        setCancelling(item.id);
                        try {
                          await disconnectSocialConnection({
                            data: { workspaceId, provider: "tiktok", connectionId: item.id },
                          });
                          if (effectiveAccountId === item.id) selectAccount("");
                          await Promise.all([connections.refetch(), queue.refetch()]);
                        } catch {
                          setReceipt("Não foi possível confirmar a desconexão. Atualize a página.");
                        } finally {
                          setCancelling("");
                        }
                      }}
                    >
                      Desconectar
                    </Button>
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
              hidden={section !== "library" && !choosingVideos}
              aria-labelledby={sectionHeading(choosingVideos ? "schedule" : "library")}
              className={panel}
            >
              <h2
                id={sectionHeading(choosingVideos ? "schedule" : "library")}
                tabIndex={-1}
                className={choosingVideos ? "text-lg font-semibold" : "sr-only"}
              >
                {choosingVideos ? "Escolher vídeos" : "Biblioteca"}
              </h2>
              {choosingVideos && <ScheduleSteps step="videos" />}
              <div className="mb-4 rounded-xl border border-border bg-card p-4">
                <p className="mb-1 font-medium">
                  {choosingVideos ? "Perfil do TikTok" : "Perfil da biblioteca"}
                </p>
                <WorkspaceSelect
                  label={choosingVideos ? "Perfil do TikTok" : "Perfil da biblioteca"}
                  disabled={saving}
                  className="sm:max-w-md"
                  value={account?.id ?? ""}
                  options={active.map((item) => ({
                    value: item.id,
                    label: item.displayName || item.username || "Perfil do TikTok",
                  }))}
                  onValueChange={selectAccount}
                />
                {!account && (
                  <p role="status" className="mt-2 text-sm text-muted-foreground">
                    Selecione um perfil para ver ou importar os vídeos da biblioteca dele.
                  </p>
                )}
              </div>
              {account && (
                <TikTokDriveImport
                  key={effectiveAccountId}
                  workspaceId={workspaceId}
                  accountId={effectiveAccountId}
                  onImported={() => {setLibraryFolderId("");setLibraryPage(1);setLibrarySearch("");void queue.refetch()}}
                />
              )}
              <div className="grid min-w-0 gap-4 lg:grid-cols-[13rem_minmax(0,1fr)]">
                <aside className="self-start rounded-xl border border-border bg-card p-3">
                  <h3 className="mb-2 px-2 text-sm font-semibold">Pastas</h3>
                  <p className="flex items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/10 px-2.5 py-2">
                    <span>Todos os vídeos</span>
                    <span className="text-xs tabular-nums">{libraryMedia.length}</span>
                  </p>
                </aside>
                <div className="min-w-0 rounded-xl border border-border bg-card">
                  <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
                    <div>
                      <h3 className="font-semibold">Vídeos desta conta</h3>
                      <p role="status" className="mt-1 text-xs text-muted-foreground">
                        {matchingMedia.length} {matchingMedia.length === 1 ? "vídeo" : "vídeos"} ·{" "}
                        {selectedMedia.length}{" "}
                        {selectedMedia.length === 1 ? "selecionado" : "selecionados"}
                      </p>
                    </div>
                    {libraryMedia.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {folders.length > 0 && (
                          <select
                            aria-label="Filtrar biblioteca por pasta"
                            className={field + " sm:w-48"}
                            value={libraryFolderId}
                            onChange={(event) => {
                              setLibraryFolderId(event.target.value);
                              setLibraryPage(1);
                            }}
                          >
                            <option value="">Todas as pastas</option>
                            {folders.map((id, index) => (
                              <option key={id} value={id}>{driveLabel(workspaceId,"tiktok",effectiveAccountId,id) || `Pasta ${index+1}`}</option>
                            ))}
                          </select>
                        )}
                        <select
                          aria-label="Ordenar vídeos da biblioteca"
                          className={field + " sm:w-48"}
                          value={librarySort}
                          onChange={(event) => {
                            setLibrarySort(event.target.value as "name-asc" | "name-desc");
                            setLibraryPage(1);
                          }}
                        >
                          <option value="name-asc">Nome: A a Z</option>
                          <option value="name-desc">Nome: Z a A</option>
                        </select>
                        <input
                          type="search"
                          aria-label="Buscar vídeos pelo nome"
                          placeholder="Buscar pelo nome"
                          className={field + " sm:w-56"}
                          value={librarySearch}
                          onChange={(event) => {
                            setLibrarySearch(event.target.value);
                            setLibraryPage(1);
                          }}
                        />
                      </div>
                    )}
                  </header>
                  <div className="space-y-4 p-4">
                    {account && !matchingMedia.length && (
                      <p className="py-6 text-center text-sm text-muted-foreground">
                        {libraryMedia.length
                          ? "Nenhum vídeo encontrado com esse nome."
                          : "Importe os vídeos do Google Drive para preencher esta biblioteca."}
                      </p>
                    )}
                    <ul
                      aria-label="Vídeos da biblioteca"
                      className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3"
                    >
                      {pageMedia.map((item) => {
                        const checked = selected.includes(item.id);
                        return (
                          <li
                            key={item.id}
                            className={`min-w-0 rounded-lg border bg-background/60 p-3 ${checked ? "border-primary/40" : "border-border"}`}
                          >
                            <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
                              <span className="min-w-0">
                                <strong className="block truncate" title={item.name}>
                                  {item.name}
                                </strong>
                                <span className="text-xs text-muted-foreground">
                                  {item.name.split(".").pop()?.toUpperCase() || "Vídeo"}
                                  {item.durationSeconds
                                    ? ` · ${Math.round(item.durationSeconds)} s`
                                    : ""}
                                </span>
                              </span>
                              <input
                                type="checkbox"
                                className="size-4 shrink-0 accent-primary"
                                checked={checked}
                                disabled={saving}
                                onChange={() => toggleVideo(item.id)}
                                aria-label={"Selecionar " + item.name}
                              />
                            </label>
                            {(section === "library" || choosingVideos) && (
                              <SocialVideo
                                workspaceId={workspaceId}
                                accountId={effectiveAccountId}
                                provider="tiktok"
                                mediaAssetId={item.id}
                                title={item.name}
                              />
                            )}
                          </li>
                        );
                      })}
                    </ul>
                    {data.publishingEnabled && libraryMedia.length > 0 && (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-secondary/30 p-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            disabled={saving || matchingMedia.length === 0}
                            onClick={() => {
                              setSelected((current) => Array.from(new Set([...current, ...matchingMedia.map((item) => item.id)])));
                            }}
                            className="min-h-11"
                          >
                            Selecionar todos os resultados
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            disabled={saving || selected.length === 0}
                            onClick={() => { setSelected([]); setPlan([]); setReviewKey(undefined); }}
                            className="min-h-11"
                          >
                            Limpar seleção
                          </Button>
                          <p className="text-muted-foreground">
                            Use a seleção para montar o agendamento.
                          </p>
                        </div>
                        <Button
                          disabled={saving || !selectedMedia.length}
                          onClick={openPlanner}
                          className="min-h-11"
                        >
                          Próximo: legenda e capa
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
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
              hidden={section !== "schedule" || choosingVideos}
              aria-labelledby={sectionHeading("schedule")}
              className={panel}
            >
              <h2 id={choosingVideos ? undefined : sectionHeading("schedule")} tabIndex={-1} className="text-lg font-semibold">
                Agendar vídeo privado
              </h2>
              {!data.publishingEnabled ? (
                <p role="status">Os agendamentos do TikTok estão desativados nesta operação.</p>
              ) : !active.length ? (
                <div className="space-y-2">
                  <p>Conecte um perfil para escolher o destino do vídeo.</p>
                  <Button variant="outline" onClick={() => openSection("accounts")}>
                    Ir para Contas
                  </Button>
                </div>
              ) : (
                <>
                  <div className="space-y-3 rounded-xl border border-border bg-card p-4">
                    <h3 className="font-semibold">Perfil e vídeos</h3>
                    <fieldset disabled={saving} className="min-w-0">
                      <p className="mb-1 font-medium">Perfil do TikTok</p>
                      <WorkspaceSelect
                        label="Perfil do TikTok"
                        className="sm:max-w-md"
                        disabled={saving}
                        value={account?.id ?? ""}
                        options={active.map((item) => ({
                          value: item.id,
                          label: item.displayName || item.username || "Perfil do TikTok",
                        }))}
                        onValueChange={selectAccount}
                      />
                    </fieldset>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={saving}
                      onClick={() => openSection("schedule")}
                      className="min-h-11"
                    >
                      Alterar seleção
                    </Button>
                  </div>
                  {continuingSchedule && selectedMedia.length > 0 && (
                    <fieldset disabled={saving} hidden={planned.length > 0 && !editingTimes} className="min-w-0">
                      <SocialPlanner
                        key={effectiveAccountId}
                        provider="tiktok"
                        accountId={effectiveAccountId}
                        workspaceId={workspaceId}
                        videos={selectedMedia}
                        jobs={data.jobs}
                        onApply={(items) => {
                          setPlan(items);
                          setEditingTimes(false);
                          openReview(items.find((item) => !uncertainAssets.includes(item.id))?.occurrence);
                        }}
                      />
                    </fieldset>
                  )}
                  {planned.length > 0 && !editingTimes && <ScheduleSteps step="review" />}
                  {planned.length > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {!editingTimes && (
                        <div>
                          <h3 className="font-semibold">Revisão individual</h3>
                          <p className="mt-1 text-muted-foreground">
                            {planned.length} {planned.length === 1 ? "vídeo pendente" : "vídeos pendentes"} · confira a capa, o texto e o horário de cada vídeo.
                          </p>
                        </div>
                      )}
                      <Button type="button" variant="outline" disabled={saving} onClick={() => {
                        setEditingTimes(!editingTimes);
                        if (editingTimes) openReview(nextReview?.occurrence);
                        else setReviewKey(undefined);
                      }}>
                        {editingTimes ? "Fechar opções de horários" : "Editar horários do lote"}
                      </Button>
                    </div>
                  )}
                  {!editingTimes && account && asset && scheduled && (
                    <PrivateVideoForm
                      key={account.id + ":" + asset.id + ":" + scheduled.occurrence + ":" + scheduled.when}
                      workspaceId={workspaceId}
                      accountId={account.id}
                      assetId={asset.id}
                      name={asset.name}
                      scheduledFor={scheduled.when}
                      initialCaption={scheduled.caption}
                      initialHashtags={scheduled.hashtags}
                      hasNext={Boolean(nextReview)}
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
                        if (!planned.some((row) => row.id === asset.id && row.occurrence !== reviewKey))
                          setSelected((current) => current.filter((id) => id !== asset.id));
                        setPlan((current) => current.filter((item) => item.occurrence !== reviewKey));
                        if (nextReview) {
                          openReview(nextReview.occurrence);
                        } else {
                          setReviewKey(undefined);
                          openSection(planned.length > 1 ? "schedule" : "queue", true);
                        }
                        void queue.refetch();
                      }}
                    />
                  )}
                  {planned.length > 0 && !editingTimes && (
                    <ul className="grid gap-3 lg:grid-cols-2">
                      {planned.map((item) => (
                        <li
                          key={item.occurrence}
                          className="min-w-0 space-y-3 rounded-xl border border-border p-3"
                        >
                          <strong className="block break-words">{item.name}</strong>
                          <label className="block">
                            Data e horário
                            <input
                              type="datetime-local"
                              className={field}
                              value={item.when}
                              aria-label={"Data e horário de " + item.name}
                              disabled={saving || uncertainAssets.includes(item.id)}
                              onChange={(event) => {
                                const when = event.target.value;
                                setPlan((current) =>
                                  current.map((row) =>
                                    row.occurrence === item.occurrence ? { ...row, when } : row,
                                  ),
                                );
                                if (reviewKey === item.occurrence) setReviewKey(undefined);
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
                              disabled={saving || !account || !item.when}
                              aria-label={"Revisar " + item.name}
                              aria-pressed={reviewKey === item.occurrence}
                              onClick={() => openReview(item.occurrence)}
                            >
                              Abrir revisão
                            </Button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </section>
            {(section === "content" || section === "settings") && (
              <section className={panel} aria-label={section === "content" ? "Legendas e hashtags" : "Configurações"}>
                <label className="mb-1 block font-medium" htmlFor="tiktok-preferences-account">
                  Perfil do TikTok
                </label>
                <WorkspaceSelect
                  label="Perfil do TikTok"
                  className="sm:max-w-md"
                  value={account?.id ?? ""}
                  options={active.map((item) => ({
                    value: item.id,
                    label: item.displayName || item.username || "Perfil do TikTok",
                  }))}
                  onValueChange={selectAccount}
                />
                <SocialPreferences
                  key={effectiveAccountId + ":" + section}
                  workspaceId={workspaceId}
                  accountId={effectiveAccountId}
                  provider="tiktok"
                  section={section === "content" ? "content" : "settings"}
                />
              </section>
            )}
            {(section === "queue" ||
              section === "history" ||
              section === "results" ||
              section === "alerts") && (
              <SocialActivity
                key={section}
                {...scope}
                section={section}
                accounts={accounts}
                jobs={data.jobs}
                media={data.media}
                busy={!!cancelling || queue.isFetching}
                reasons={queueReasons}
                refresh={() => void queue.refetch()}
                cancel={async (id) => {
                  setCancelling(id);
                  try {
                    const result = await cancelSocialPost({ data: { ...scope, id } });
                    setReceipt(result.error ?? "Agendamento cancelado.");
                    await queue.refetch();
                  } catch {
                    setReceipt("Confira a fila antes de tentar cancelar novamente.");
                  } finally {
                    setCancelling("");
                  }
                }}
              />
            )}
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
  initialCaption,
  initialHashtags,
  hasNext,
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
  initialCaption: string;
  initialHashtags: string;
  hasNext: boolean;
  saving: boolean;
  setSaving: (value: boolean) => void;
  onSaved: (at: Date, id: string) => void;
  onUncertain: () => void;
}) {
  const previewQuery = useQuery({
    queryKey: ["tiktok-review", workspaceId, accountId, assetId, scheduledFor],
    queryFn: async (): Promise<{ creator: TikTokCreatorInfo; url: string }> => {
      const [options, preview] = await Promise.all([
        getTikTokOptions({ data: { workspaceId, accountId } }),
        previewSocialMedia({
          data: { workspaceId, provider: "tiktok", accountId, mediaAssetId: assetId },
        }),
      ]);
      if ("error" in options) throw new Error(options.error);
      if ("error" in preview) throw new Error(preview.error);
      if (!options.creator.privacyLevels.includes("SELF_ONLY"))
        throw new Error("O TikTok não oferece a visibilidade Somente eu para este perfil.");
      return { creator: options.creator, url: preview.url };
    },
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    gcTime: 0,
  });
  const details = previewQuery.isError || previewQuery.isFetching ? undefined : previewQuery.data;
  const loading = previewQuery.isFetching;
  const [duration, setDuration] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);
  const coverRef = useRef<HTMLCanvasElement>(null);
  const [caption, setCaption] = useState(initialCaption);
  const [hashtags, setHashtags] = useState(initialHashtags);
  const title = captionWithHashtags(caption, hashtags);
  const textTooLong = title.length > 2200;
  const submitting = useRef(false);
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
    music &&
    !textTooLong;

  async function loadPreview() {
    setError("");
    setDuration(0);
    setPrivacy("");
    setCoverMs(undefined);
    setDiscloseCommercial(false);
    setOwnBrand(false);
    setPaidPartnership(false);
    setApproved(false);
    setMusic(false);
    await previewQuery.refetch();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSchedule || saving || uncertain || submitting.current) return;
    setError("");
    const data = new FormData(event.currentTarget);
    const at = new Date(scheduledFor);
    if (!(at.getTime() > Date.now())) {
      setError("Escolha uma data e hora futuras.");
      return;
    }
    submitting.current = true;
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
            title,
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
      submitting.current = false;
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
      {(error || previewQuery.isError) && (
        <div className="space-y-2">
          <p role="alert">
            {error || previewQuery.error?.message || "Não foi possível abrir a prévia."}
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void loadPreview()}
            disabled={loading || saving || uncertain}
          >
            Recarregar prévia
          </Button>
        </div>
      )}
      {loading && <p role="status">Consultando as permissões e o arquivo do Drive…</p>}
      {details && (
        <form
          onSubmit={(event) => void submit(event)}
          className="grid min-w-0 gap-4 lg:grid-cols-[minmax(14rem,1fr)_minmax(0,2fr)]"
        >
          <div className="min-w-0 space-y-3">
            <p className="break-words">
              <strong>{details.creator.creatorNickname || details.creator.creatorUsername}</strong>{" "}
              · @{details.creator.creatorUsername}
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
          </div>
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
              <textarea
                name="caption"
                value={caption}
                onChange={(event) => setCaption(event.target.value)}
                maxLength={2200}
                rows={3}
                className={field}
              />
            </label>
            <label>
              Hashtags (opcional)
              <input
                name="hashtags"
                value={hashtags}
                onChange={(event) => setHashtags(event.target.value)}
                maxLength={2200}
                className={field}
              />
            </label>
            {textTooLong && <p role="alert">Legenda e hashtags devem somar até 2.200 caracteres.</p>}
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
                    const video = videoRef.current;
                    const canvas = coverRef.current;
                    if (!video || !canvas || video.readyState < 2 || video.seeking) return;
                    video.pause();
                    const scale = Math.min(1, 400 / Math.max(video.videoWidth, video.videoHeight));
                    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
                    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
                    canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
                    setCoverMs(
                      Math.min(
                        Math.floor(video.currentTime * 1000),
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
              <canvas
                ref={coverRef}
                hidden={coverMs === undefined}
                role="img"
                aria-label="Prévia da capa escolhida"
                className="max-h-48 max-w-full rounded-lg border border-border bg-black object-contain"
              />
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
                    nesta operação.
                  </p>
                  {paidPartnership ? (
                    <p role="alert">
                      O TikTok identificaria este vídeo como parceria paga. A publicação privada não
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
              className="min-h-11 w-full whitespace-normal py-2 sm:w-fit"
            >
              {saving
                ? "Salvando…"
                : hasNext
                  ? "Confirmar agendamento privado e revisar próximo"
                  : "Confirmar agendamento privado"}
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
