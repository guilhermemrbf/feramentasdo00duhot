import { SocialVideo, SocialActivity } from "./SocialVideo";
import { TikTokOverview } from "./TikTokOverview";
import { driveLabel, TikTokDriveImport } from "./TikTokDriveImport";
import { SocialPlanner, type SocialPlanItem } from "./SocialPlanner";
import { ScheduleSteps } from "./ScheduleSteps";
import { SocialPreferences } from "./SocialPreferences";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { CalendarClock, Film, Plus, RefreshCw, Search, UserRound, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  startSocialOAuth,
  listSocialConnections,
  disconnectSocialConnection,
} from "@/lib/api/social-oauth.functions";
import {
  listSocialQueue,
  previewSocialMedia,
  scheduleSocialPost,
  cancelSocialPost,
  getTikTokOptions,
} from "@/lib/api/social-queue.functions";
import type { TikTokCreatorInfo, TikTokPrivacyLevel } from "@/lib/automatic-post-tiktok.server";
import { captionWithHashtags } from "@/lib/postkit-reel-batch";
import { fitsSocialVideo, type SocialSchedule } from "@/lib/social-queue";

import { isSocialProviderAvailable, SOCIAL_PROVIDER_COMING_SOON } from "@/lib/social-availability";

const searchName=(value:string)=>value.normalize("NFD").replace(/\p{Diacritic}/gu,"").toLocaleLowerCase("pt-BR");

type Section =
  | "alerts"
  | "queue"
  | "history"
  | "results"
  | "overview"
  | "accounts"
  | "library"
  | "content"
  | "settings"
  | "schedule";
type Props = {
  workspaceId: string;
  provider: "tiktok" | "youtube";
  section: Section;
  onSection: (next: Section) => void;
};
type Accounts = Awaited<ReturnType<typeof listSocialConnections>>;
type Queue = Awaited<ReturnType<typeof listSocialQueue>>;
const panel = "min-w-0 rounded-2xl border border-border bg-card p-4 sm:p-6";
const field =
  "mt-1.5 block min-h-11 w-full min-w-0 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-primary";
const privacy: Record<TikTokPrivacyLevel, string> = {
  PUBLIC_TO_EVERYONE: "Todos",
  SELF_ONLY: "Somente eu",
  MUTUAL_FOLLOW_FRIENDS: "Amigos",
  FOLLOWER_OF_CREATOR: "Seguidores",
};
const allowsPaidPartnership = (level: string) =>
  level === "PUBLIC_TO_EVERYONE" || level === "MUTUAL_FOLLOW_FRIENDS";

async function prepareShortCover(file: File) {
  if (file.type !== "image/jpeg" || file.size > 10 * 1024 * 1024)
    throw new Error("Escolha uma imagem JPEG de até 10 MB.");
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Este navegador não conseguiu preparar a capa.");
    for (const size of [1280, 960, 640, 480]) {
      const scale = Math.min(1, size / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(scale * image.width));
      canvas.height = Math.max(1, Math.round(scale * image.height));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const cover = canvas.toDataURL("image/jpeg", 0.82);
      if (cover.startsWith("data:image/jpeg;base64,") && cover.length <= 300_000) return cover;
    }
    throw new Error("A capa ainda está grande demais. Escolha outra imagem.");
  } finally {
    image.close();
  }
}

export function SocialWorkspace(props: Props) {
  if (!isSocialProviderAvailable(props.provider)) {
    const name = props.provider === "youtube" ? "YouTube Shorts" : "TikTok";
    return (
      <section className={panel} aria-label={name}>
        <h2 className="text-lg font-semibold">{name} · Em breve</h2>
        <p className="mt-1 text-sm text-muted-foreground">{SOCIAL_PROVIDER_COMING_SOON}</p>
      </section>
    );
  }
  return <AvailableSocialWorkspace key={`${props.workspaceId}:${props.provider}`} {...props} />;
}

function AvailableSocialWorkspace({ workspaceId, provider, section, onSection }: Props) {
  const yt = provider === "youtube",
    name = yt ? "YouTube Shorts" : "TikTok";
  const [auth, setAuth] = useState<Accounts>(),
    [queueResult, setQueueResult] = useState<{ accountId: string; data: Queue }>(),
    [revision, refresh] = useState(0);
  const [message, say] = useState(""),
    [busy, lock] = useState(false),
    [search, filter] = useState("");
  const [folderId, selectFolder] = useState("");
  const [sort, sortLibrary] = useState("name");
  const [libraryLimit, setLibraryLimit] = useState(24);
  const [accountId, account] = useState(""),
    [asset, select] = useState(""),
    [creator, options] = useState<TikTokCreatorInfo>(),
    [preview, show] = useState("");
  const [approved, approve] = useState(false),
    [branded, brand] = useState(false),
    [level, choose] = useState("");
  const accounts = auth?.accounts.filter((a) => a.provider === provider) ?? [],
    active = accounts.filter((a) => a.status !== "reconnect_required");
  const queueAccountId = yt ? accountId : "";
  const includeMetrics = section === "results" || section === "overview";
  const queue = queueResult?.accountId === queueAccountId ? queueResult.data : undefined;
  const jobs = queue?.jobs ?? [],
    media = queue?.media ?? [];
  const folderTotals = new Map<string, number>();
  for (const video of media) {
    if (video.folderId)
      folderTotals.set(video.folderId, (folderTotals.get(video.folderId) ?? 0) + 1);
  }
  const folders = [
    { id: "", label: "Todos os vídeos", count: media.length },
    ...[...folderTotals]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([id, count], index) => ({
        id,
        label: (driveLabel(workspaceId,"youtube",accountId,id) || `Pasta ${index + 1}`) + " · "+id.slice(-6),
        count,
      })),
  ];
  const folderVideos = media.filter((video) => !folderId || video.folderId === folderId);
  const videos = folderVideos.filter((video) =>
    searchName(video.name).includes(searchName(search.trim())),
  );
  if (sort !== "recent")
    videos.sort(
      (a, b) =>
        (sort === "reverse" ? -1 : 1) * a.name.localeCompare(b.name, "pt-BR", { numeric: true }),
    );
  const selected = active.find((a) => a.id === accountId),
    file = media.find((v) => v.id === asset);
  const [loaded, setLoaded] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [planning, setPlanning] = useState(false);
  const [plan, setPlan] = useState<SocialPlanItem[]>([]);
  const [planIndex, setPlanIndex] = useState(0);
  const [cover, setCover] = useState("");
  const [batchCover, setBatchCover] = useState("");
  const [coverLoading, setCoverLoading] = useState(false);
  const planItem = plan[planIndex];
  const selectedVideos = selectedIds.flatMap((id) => {
    const video = media.find((candidate) => candidate.id === id);
    return video ? [video] : [];
  });
  const ready = auth?.configured[provider];
  const choosingShorts =
    yt && section === "schedule" && (!planning || (!planItem && !selectedVideos.length));
  const showLibrary = section === "library" || choosingShorts;
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (yt && section === "schedule") titleRef.current?.focus();
  }, [yt, section, choosingShorts, planning, planIndex]);

  function returnToTiming() {
    setPlan([]);
    select("");
    show("");
    setLoaded(false);
    approve(false);
    setCover("");
    say("");
  }
  function applyPlan(items: SocialPlanItem[]) {
    if (!items.length) return;
    setPlan(items);
    setPlanIndex(0);
    select(items[0].id);
    show("");
    setLoaded(false);
    setCover(batchCover);
    approve(false);
    choose("");
  }
  function closePlan() {
    setPlanning(false);
    setPlan([]);
    setPlanIndex(0);
    setSelectedIds([]);
    select("");
    show("");
    setLoaded(false);
    setCover("");
    setBatchCover("");
    choose("");
    approve(false);
  }
  function changeAccount(id: string) {
    if (id === accountId) return;
    account(id);
    if (yt) {
      closePlan();
      filter("");
      selectFolder("");
      sortLibrary("name");
      setLibraryLimit(24);
      say("");
    }
  }
  function changeFolder(id: string) {
    selectFolder(id);
    filter("");
    setLibraryLimit(24);
  }
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    if (query.get("social_oauth") === "error")
      say(
        query.get("reason") === "denied"
          ? "Autorização cancelada. Nenhuma nova conta foi conectada."
          : "A conexão não foi concluída. Confira a conta e tente novamente.",
      );
  }, []);
  useEffect(() => {
    let live = true;
    listSocialConnections({ data: { workspaceId } })
      .then((result) => {
        if (!live) return;
        setAuth(result);
        const available = result.accounts.filter(
          (a) => a.provider === provider && a.status !== "reconnect_required",
        );
        if (yt && available.length === 1) account((current) => current || available[0].id);
      })
      .catch(() => {
        if (live) say("Não foi possível consultar as contas. Atualize para tentar de novo.");
      });
    return () => {
      live = false;
    };
  }, [workspaceId, revision]);
  const needsChannel = yt && ["library", "schedule", "content", "settings"].includes(section);
  useEffect(() => {
    if (needsChannel && !queueAccountId) return;
    let live = true;
    listSocialQueue({
      data: { workspaceId, provider, accountId: queueAccountId || undefined, includeMetrics },
    })
      .then((result) => {
        if (live) {
          setQueueResult({ accountId: queueAccountId, data: result });
          if ("error" in result && result.error)
            say(
              typeof result.error === "string"
                ? result.error
                : "Confira a fila antes de tentar novamente.",
            );
        }
      })
      .catch(() => {
        if (live) say("Não foi possível consultar a biblioteca e a fila.");
      });
    return () => {
      live = false;
    };
  }, [workspaceId, provider, queueAccountId, revision, includeMetrics, needsChannel]);
  useEffect(() => {
    let live = true;
    approve(false);
    options(undefined);
    choose("");
    brand(false);
    show("");
    setLoaded(false);
    if (section === "schedule") {
      if (!yt && accountId)
        getTikTokOptions({ data: { workspaceId, accountId } })
          .then((r) => {
            if (live) {
              if ("creator" in r) options(r.creator);
              else say(r.error ?? "Atualize a tela para confirmar.");
            }
          })
          .catch(() => {
            if (live) say("Confira a conexão do TikTok e tente novamente.");
          });
      if (asset && accountId)
        previewSocialMedia({ data: { workspaceId, provider, accountId, mediaAssetId: asset } })
          .then((r) => {
            if (live) {
              if ("url" in r) show(r.url);
              else say(r.error ?? "Atualize a tela para confirmar.");
            }
          })
          .catch(() => {
            if (live) say("Não foi possível abrir a prévia. Verifique o acesso ao arquivo.");
          });
    }
    return () => {
      live = false;
    };
  }, [section, workspaceId, accountId, asset, yt, revision, planIndex]);
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    lock(true);
    say("");
    try {
      await fn();
    } catch {
      say("A operação não foi confirmada. Atualize a tela e confira antes de tentar novamente.");
    } finally {
      lock(false);
    }
  }
  const connect = () =>
    run(async () => {
      const r = await startSocialOAuth({ data: { workspaceId, provider } });
      window.location.assign(r.authorizationUrl);
    });
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (
      !queue?.publishingEnabled ||
      !selected ||
      !file ||
      !approved ||
      !loaded ||
      !preview ||
      coverLoading
    )
      return;
    const data = new FormData(e.currentTarget),
      read = (k: string) => String(data.get(k) ?? ""),
      has = (k: string) => data.has(k);
    const at = new Date(read("when"));
    if (!(at.getTime() > Date.now())) return say("Escolha uma data e hora futuras.");
    const visibility = read("visibility");
    if (yt && visibility !== "private" && visibility !== "public")
      return say("Escolha a visibilidade do Short.");
    const description = captionWithHashtags(read("description"), read("hashtags"));
    if (yt && description.length > 5000)
      return say("Reduza a descrição com as hashtags para até 5.000 caracteres.");
    const base = {
      workspaceId,
      accountId,
      mediaAssetId: asset,
      publishAt: at.toISOString(),
      approved: true as const,
    };
    if (!yt && (!creator || !creator.privacyLevels.includes(level as TikTokPrivacyLevel))) return;
    if (!yt && branded && (!allowsPaidPartnership(level) || !has("brand-policy"))) {
      return say("Escolha Todos ou Amigos e confirme a política de conteúdo de marca do TikTok.");
    }
    const payload: SocialSchedule = yt
      ? {
          ...base,
          provider: "youtube",
          settings: {
            title: read("title"),
            description,
            selfDeclaredMadeForKids: read("kids") === "yes",
            privacyStatus: visibility === "private" ? "private" : "public",
            ...(cover ? { cover } : {}),
          },
        }
      : {
          ...base,
          provider: "tiktok",
          settings: {
            creatorUsername: creator!.creatorUsername,
            privacyLevel: level as TikTokPrivacyLevel,
            title: read("title"),
            allowComments: has("comments"),
            allowDuet: has("duet"),
            allowStitch: has("stitch"),
            brandOrganic: has("own"),
            brandedContent: branded,
            isAigc: has("ai"),
            acceptedMusicUsage: has("music"),
            acceptedBrandedContentPolicy: branded && has("brand-policy"),
          },
        };
    void run(async () => {
      const result = await scheduleSocialPost({ data: payload });
      if ("error" in result) {
        say(
          typeof result.error === "string"
            ? result.error
            : "Confira a fila antes de tentar novamente.",
        );
        return;
      }
      approve(false);
      setCover("");
      refresh((n) => n + 1);
      if (yt && planItem) {
        const next = plan[planIndex + 1];
        choose("");
        show("");
        setLoaded(false);
        if (next) {
          setPlanIndex(planIndex + 1);
          select(next.id);
          setCover(batchCover);
          say("Short agendado. Revise o próximo vídeo antes de confirmar.");
          return;
        }
        closePlan();
      }
      select("");
      onSection("overview");
      say("Agendamento salvo. Confira o horário na fila.");
    });
  }
  const intro =
    section === "accounts"
      ? yt
        ? "Canais"
        : "Contas"
      : section === "library"
        ? "Biblioteca do Drive"
        : section === "schedule"
          ? yt
            ? "Agendar Short"
            : "Agendar vídeo"
          : {
              alerts: "Alertas e análises",
              queue: "Fila de publicação",
              results: "Resultados",
              history: "Histórico",
              overview: "Visão geral",
              content: "Conteúdo",
              settings: "Configurações",
            }[section];
  const next = active.length ? "schedule" : "accounts";
  const subtitle =
    section === "accounts"
      ? yt
        ? "Autorize o canal que vai receber os Shorts. O acesso é separado do login com Google."
        : "Conecte o perfil que vai publicar e confira as permissões no TikTok."
      : section === "library"
        ? "Escolha um vídeo já importado para esta área de trabalho."
        : section === "schedule"
          ? choosingShorts
            ? "Escolha um ou mais vídeos na biblioteca do canal."
            : yt && planning && !planItem
              ? "Defina a capa, o texto e os horários antes da revisão."
              : "Confira o vídeo e as opções antes de confirmar."
          : "Acompanhe os envios e os próximos horários.";
  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 ref={titleRef} tabIndex={-1} className="font-display text-2xl font-bold tracking-tight">
            {intro}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="icon"
            aria-label="Atualizar"
            disabled={busy}
            onClick={() => {
              say("");
              refresh((n) => n + 1);
            }}
          >
            <RefreshCw />
          </Button>
          {section === "accounts" ? (
            <Button disabled={!ready || busy} onClick={connect}>
              <Link2 />
              {yt ? "Conectar canal" : "Conectar TikTok"}
            </Button>
          ) : (
            section !== "schedule" && (!yt || section !== "library" || !active.length) && (
              <Button onClick={() => (yt && active.length ? openShortLibrary() : onSection(next))}>
                <Plus />
                {active.length ? (yt ? "Agendar Short" : "Agendar vídeo") : "Conectar conta"}
              </Button>
            )
          )}
        </div>
      </div>
      {message && (
        <p role="status" className="rounded-lg border border-border bg-muted p-3 text-sm">
          {message}
        </p>
      )}
      {ready && queue && !queue.publishingEnabled && section === "schedule" && (
        <p role="status" className="rounded-xl border border-border p-4 text-sm">
          Você já pode revisar o vídeo. Os agendamentos de {name} estão desativados.
        </p>
      )}
      {ready === false && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm">
          A conexão com {name} ainda não foi habilitada nesta instalação.
        </p>
      )}
      {!auth && !message && <p role="status">Carregando contas…</p>}
      {section === "accounts" && auth && (
        <div className="grid gap-4 md:grid-cols-2">
          {!accounts.length && <p>Nenhum {yt ? "canal conectado" : "perfil conectado"}.</p>}
          {accounts.map((a) => (
            <div
              key={a.id}
              className="flex min-w-0 flex-wrap items-center gap-3 rounded-xl border border-border p-4"
            >
              <UserRound />
              <div className="mr-auto">
                <strong>{a.displayName || a.username}</strong>
                <p className="text-sm">
                  {jobs.filter((j) => j.accountId === a.id && j.state === "published").length}{" "}
                  publicados ·{" "}
                  {jobs.filter((j) => j.accountId === a.id && j.state === "queued").length}{" "}
                  agendados
                </p>
                <p className="text-sm text-muted-foreground">
                  {a.username} ·{" "}
                  {a.status === "reconnect_required" ? "Reconexão necessária" : "Conectado"}
                </p>
              </div>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm(
                      "Desconectar " + a.displayName + "? Os próximos envios dependem desta conta.",
                    )
                  )
                    void run(async () => {
                      await disconnectSocialConnection({
                        data: { workspaceId, connectionId: a.id },
                      });
                      changeAccount("");
                      setAuth(undefined);
                      refresh((n) => n + 1);
                    });
                }}
              >
                Desconectar
              </Button>
            </div>
          ))}
        </div>
      )}
      {section === "overview" && (
        <TikTokOverview
          provider={provider}
          connected={active.length}
          profiles={active}
          activeAccountIds={active.map((a) => a.id)}
          jobs={queueResult && !("error" in queueResult.data) ? jobs : undefined}
          library={selected ? queue?.media.length : undefined}
          openSection={onSection}
          renderVideo={(job) => (
            <SocialVideo
              key={job.id}
              workspaceId={workspaceId}
              provider={provider}
              accountId={job.accountId}
              jobId={job.id}
              mediaAssetId={job.mediaAssetId}
              title={job.title || "Último vídeo"}
            />
          )}
        />
      )}
      {(section === "queue" ||
        section === "history" ||
        section === "results" ||
        section === "alerts") &&
        queueResult &&
        !("error" in queueResult.data) && (
          <SocialActivity
            key={section}
            workspaceId={workspaceId}
            provider={provider}
            section={section}
            accounts={accounts}
            jobs={jobs}
            media={media}
            reasons={
              yt
                ? {
                    youtube_cover:
                      "O YouTube recebeu o vídeo, mas a capa não foi aplicada. Confira a apresentação no YouTube Studio antes de reenviar.",
                  }
                : undefined
            }
            busy={busy}
            refresh={() => refresh((n) => n + 1)}
            cancel={(id) =>
              void run(async () => {
                const result = await cancelSocialPost({ data: { workspaceId, provider, id } });
                say(result.error ?? "Agendamento cancelado.");
                refresh((n) => n + 1);
              })
            }
          />
        )}
      {yt &&
        (section === "library" ||
          section === "schedule" ||
          section === "content" ||
          section === "settings") &&
        active.length > 0 && (
          <div className={panel}>
            <label className="block max-w-md text-sm font-medium">
              Canal do YouTube
              <select
                className={field}
                value={accountId}
                disabled={busy || coverLoading}
                onChange={(event) => changeAccount(event.target.value)}
              >
                <option value="">Escolha um canal</option>
                {active.map((channel) => (
                  <option key={channel.id} value={channel.id}>
                    {channel.displayName} {channel.username}
                  </option>
                ))}
              </select>
            </label>
            {!selected && (
              <p className="mt-2 text-sm text-muted-foreground">
                Escolha um canal para abrir a biblioteca e agendar vídeos.
              </p>
            )}
          </div>
        )}
      {yt && selected && (section === "content" || section === "settings") && (
        <SocialPreferences
          key={accountId+":"+section}
          workspaceId={workspaceId}
          accountId={accountId}
          provider="youtube"
          section={section}
        />
      )}
      {yt &&
        (section === "library" || section === "content" || section === "settings") &&
        auth &&
        active.length === 0 && (
          <div className={panel}>
            <p className="mb-4">Conecte um canal do YouTube para importar vídeos.</p>
            <Button onClick={() => onSection("accounts")}>Ver contas</Button>
          </div>
        )}
      {choosingShorts && active.length > 0 && <ScheduleSteps step="videos" />}
      {showLibrary && (!yt || selected) && (
        <div className="space-y-4">
          {yt && (
            <TikTokDriveImport
              key={accountId}
              provider="youtube"
              workspaceId={workspaceId}
              accountId={accountId}
              onImported={() => refresh((n) => n + 1)}
            />
          )}
          <div
            className={
              folders.length > 1
                ? "grid min-w-0 gap-4 lg:grid-cols-[minmax(0,13rem)_minmax(0,1fr)]"
                : ""
            }
          >
            {folders.length > 1 && (
              <aside className={panel + " self-start"} aria-label="Pastas da biblioteca">
                <label className="block text-sm font-medium lg:hidden">
                  Pasta da biblioteca
                  <select
                    className={field}
                    value={folderId}
                    onChange={(event) => changeFolder(event.target.value)}
                  >
                    {folders.map(({ id, label, count }) => (
                      <option key={id} value={id}>
                        {label} ({count})
                      </option>
                    ))}
                  </select>
                </label>
                <div className="hidden lg:block">
                  <h3 className="mb-2 text-sm font-semibold">Pastas</h3>
                  <ul className="space-y-1">
                    {folders.map(({ id, label, count }) => (
                      <li key={id}>
                        <button
                          type="button"
                          aria-pressed={folderId === id}
                          className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-2 text-left text-sm hover:bg-muted aria-pressed:bg-primary/10"
                          onClick={() => changeFolder(id)}
                        >
                          <span>{label}</span>
                          <span>{count}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              </aside>
            )}
            <div className={panel}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-semibold">Vídeos na biblioteca · {videos.length}</h2>
                <label className="flex min-w-0 items-center gap-2">
                  <Search size={18} />
                  <input
                    className={field}
                    value={search}
                    aria-label="Buscar vídeo"
                    placeholder="Buscar pelo nome"
                    onChange={(event) => {
                      filter(event.target.value);
                      setLibraryLimit(24);
                    }}
                  />
                </label>
                <label className="text-sm">
                  Ordenar vídeos
                  <select
                    value={sort}
                    className={field}
                    onChange={(event) => {
                      sortLibrary(event.target.value);
                      setLibraryLimit(24);
                    }}
                  >
                    <option value="name">Nome de A a Z</option>
                    <option value="reverse">Nome de Z a A</option>
                    <option value="recent">Ordem da biblioteca</option>
                  </select>
                </label>
              </div>
              {yt && !planItem && (videos.length > 0 || selectedIds.length > 0) && (
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!videos.some((video) => !selectedIds.includes(video.id))}
                    onClick={() =>
                      setSelectedIds((ids) => [
                        ...ids,
                        ...videos.map((video) => video.id).filter((id) => !ids.includes(id)),
                      ])
                    }
                  >
                    Selecionar resultados
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!selectedIds.length}
                    onClick={() => setSelectedIds([])}
                  >
                    Limpar seleção
                  </Button>
                </div>
              )}
              {yt && selectedVideos.length > 0 && (
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <p role="status">
                    {selectedVideos.length === 1
                      ? "1 vídeo selecionado"
                      : `${selectedVideos.length} vídeos selecionados na ordem de escolha`}
                  </p>
                  <Button
                    onClick={() => {
                      if (!planItem) select("");
                      setPlanning(true);
                      onSection("schedule");
                    }}
                  >
                    {planItem
                      ? "Continuar revisão dos Shorts"
                      : selectedVideos.length === 1
                        ? "Planejar Short selecionado"
                        : "Planejar Shorts selecionados"}
                  </Button>
                </div>
              )}
              {queue && !videos.length && (
                <p className="mt-4 text-sm text-muted-foreground">
                  {search ? "Nenhum vídeo encontrado." : "Importe uma pasta do Drive para começar."}
                </p>
              )}
              <ul className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {videos.slice(0, libraryLimit).map((v) => (
                  <li
                    key={v.id}
                    className="min-w-0 space-y-3 rounded-xl border border-border p-4 hover:border-primary/40"
                  >
                    <p className="flex items-center gap-2">
                      <Film size={18} className="shrink-0 text-brand-red" />
                      <strong className="truncate" title={v.name}>
                        {v.name}
                      </strong>
                    </p>
                    {yt && (
                      <label className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          aria-label={`Selecionar ${v.name}`}
                          disabled={Boolean(planItem)}
                          checked={selectedIds.includes(v.id)}
                          onChange={(event) => {
                            const checked = event.target.checked;
                            setSelectedIds((ids) =>
                              checked ? [...ids, v.id] : ids.filter((id) => id !== v.id),
                            );
                          }}
                        />
                        {selectedIds.includes(v.id)
                          ? `Posição ${selectedIds.indexOf(v.id) + 1}`
                          : "Selecionar"}
                      </label>
                    )}
                    <SocialVideo
                      workspaceId={workspaceId}
                      provider={provider}
                      accountId={accountId}
                      mediaAssetId={v.id}
                      title={v.name}
                    />
                    {(!yt || (!planItem && !selectedIds.length)) && (
                      <Button
                        onClick={() => {
                          if (yt) {
                            setSelectedIds([v.id]);
                            setPlanning(true);
                            say("");
                          } else {
                            select(v.id);
                            if (active.length === 1) account(active[0].id);
                          }
                          onSection("schedule");
                        }}
                      >
                        {yt ? "Agendar este Short" : "Agendar vídeo"}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
              {videos.length > libraryLimit && (
                <Button
                  type="button"
                  variant="outline"
                  className="mt-4"
                  onClick={() => setLibraryLimit((size) => size + 24)}
                >
                  Mostrar mais vídeos
                </Button>
              )}
              {!queue && (
                <p role="status" className="mt-4">
                  Carregando os vídeos deste canal…
                </p>
              )}
            </div>
          </div>
        </div>
      )}
      {section === "schedule" &&
        auth &&
        (active.length === 0 ? (
          <div className={panel}>
            <p className="mb-4">
              Conecte {yt ? "seu canal do YouTube" : "sua conta do TikTok"} para escolher o destino
              do vídeo.
            </p>
            <Button onClick={() => onSection("accounts")}>Ver contas</Button>
          </div>
        ) : null)}
      {yt && selected && section === "schedule" && planning && selectedVideos.length > 0 && (
        <div hidden={Boolean(planItem)}>
          <SocialPlanner
            key={accountId}
            provider="youtube"
            workspaceId={workspaceId}
            accountId={accountId}
            videos={selectedVideos}
            jobs={jobs}
            onBackToVideos={() => setPlanning(false)}
            applyingDisabled={coverLoading}
            onApply={applyPlan}
          >
            <ShortCoverField
              label="Capa padrão dos Shorts (opcional)"
              cover={batchCover}
              setCover={setBatchCover}
              busy={coverLoading}
              setBusy={setCoverLoading}
              onError={say}
            />
          </SocialPlanner>
        </div>
      )}
      {section === "schedule" && auth && active.length > 0 && (!yt || (selected && planItem)) && (
          <form
            key={accountId + ":" + (planItem ? planIndex : "single")}
            className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(18rem,22rem)]"
            onSubmit={submit}
            onChange={(e) => {
              if (!(e.target instanceof HTMLInputElement && e.target.name === "approval"))
                approve(false);
            }}
          >
            {planItem && (
              <div className="xl:col-span-2">
                <ScheduleSteps step="review" />
              </div>
            )}
            <fieldset
              disabled={busy || coverLoading}
              className={panel + " grid gap-5 text-sm xl:row-span-2"}
            >
              <h2 className="font-display text-lg font-semibold">Destino e vídeo</h2>
              {planItem && (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p role="status">
                    Revisar Short {planIndex + 1} de {plan.length}
                  </p>
                  {planIndex === 0 && (
                    <Button type="button" variant="outline" onClick={returnToTiming}>
                      Voltar aos dias e horários
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      closePlan();
                      onSection("schedule");
                      say("Revisão encerrada. Os Shorts já agendados continuam na fila.");
                    }}
                  >
                    Encerrar revisão
                  </Button>
                </div>
              )}
              {!yt && (
                <label>
                  Perfil do TikTok
                  <select
                    required
                    className={field}
                    value={accountId}
                    onChange={(e) => changeAccount(e.target.value)}
                  >
                    <option value="">Escolha uma conta</option>
                    {active.map((a) => (
                      <option value={a.id} key={a.id}>
                        {a.displayName} {a.username}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {!yt && (
                <label>
                  Vídeo do Drive
                  <select
                    required
                    className={field}
                    value={asset}
                    onChange={(e) => select(e.target.value)}
                  >
                    <option value="">Selecione na biblioteca</option>
                    {media.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {yt ? (
                <div className="grid gap-4 border-t border-border pt-5">
                  <h2 className="font-display text-lg font-semibold">Configurações do Short</h2>
                  <label>
                    Título do Short
                    <input
                      required
                      name="title"
                      maxLength={100}
                      className={field}
                      defaultValue={
                        file?.name.replace(/\.[^.]+$/, "").slice(0, 100)
                      }
                    />
                  </label>
                  <label>
                    Descrição (opcional)
                    <textarea
                      rows={4}
                      name="description"
                      maxLength={5000}
                      className={field}
                      defaultValue={planItem?.caption}
                    />
                  </label>
                  <label>
                    Hashtags (opcionais)
                    <input
                      name="hashtags"
                      maxLength={5000}
                      className={field}
                      defaultValue={planItem?.hashtags}
                    />
                  </label>
                  <label>
                    Este vídeo é destinado a crianças?
                    <select required name="kids" className={field} defaultValue="">
                      <option value="">Escolha o público</option>
                      <option value="no">Não</option>
                      <option value="yes">Sim, é conteúdo infantil</option>
                    </select>
                  </label>
                  <label>
                    Visibilidade
                    <select
                      required
                      name="visibility"
                      className={field}
                      value={level}
                      onChange={(event) => choose(event.target.value)}
                    >
                      <option value="">Escolha a visibilidade</option>
                      <option value="private">Privado</option>
                      <option value="public">Público</option>
                    </select>
                  </label>
                  <ShortCoverField
                    label="Capa do Short (opcional)"
                    cover={cover}
                    setCover={(value) => {
                      approve(false);
                      setCover(value);
                    }}
                    busy={coverLoading}
                    setBusy={setCoverLoading}
                    onError={say}
                  />
                </div>
              ) : (
                <>
                  <label>
                    Legenda
                    <textarea rows={4} name="title" maxLength={2200} className={field} />
                  </label>
                  {creator && (
                    <>
                      <p className="font-semibold">
                        {creator.creatorNickname} · @{creator.creatorUsername} · até{" "}
                        {creator.maxVideoDurationSeconds} s
                      </p>
                      <label>
                        Quem pode assistir?
                        <select
                          required
                          value={level}
                          onChange={(e) => choose(e.target.value)}
                          className={field}
                        >
                          <option value="">Escolha a privacidade</option>
                          {creator.privacyLevels.map((v) => (
                            <option
                              key={v}
                              value={v}
                              disabled={branded && !allowsPaidPartnership(v)}
                            >
                              {privacy[v]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <div className="flex flex-wrap gap-4">
                        {[
                          ["comments", "Comentários", creator.commentsDisabled],
                          ["duet", "Dueto", creator.duetDisabled],
                          ["stitch", "Costura", creator.stitchDisabled],
                        ].map(([key, text, disabled]) => (
                          <label
                            className="flex items-center gap-2 has-[:disabled]:opacity-50"
                            key={String(key)}
                          >
                            <input
                              name={String(key)}
                              type="checkbox"
                              disabled={Boolean(disabled)}
                            />
                            {text}
                          </label>
                        ))}
                      </div>
                      <div className="grid gap-3">
                        <strong>Divulgação de conteúdo</strong>
                        <label>
                          <input type="checkbox" name="own" /> Promovo minha marca (conteúdo
                          promocional)
                        </label>
                        <label>
                          <input
                            type="checkbox"
                            checked={branded}
                            onChange={(e) => {
                              brand(e.target.checked);
                              if (e.target.checked && !allowsPaidPartnership(level)) choose("");
                            }}
                          />{" "}
                          Promovo outra marca (parceria paga)
                        </label>
                        {branded && <p>Para uma parceria paga, escolha Todos ou Amigos.</p>}
                        <label>
                          <input type="checkbox" name="ai" /> Conteúdo gerado por IA
                        </label>
                      </div>
                      <label>
                        <input type="checkbox" name="music" required /> Concordo com a{" "}
                        <a
                          className="underline"
                          target="_blank"
                          rel="noreferrer"
                          href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en"
                        >
                          confirmação de uso de música
                        </a>{" "}
                        do TikTok.
                      </label>
                      {branded && (
                        <label>
                          <input type="checkbox" name="brand-policy" required /> Concordo com a{" "}
                          <a
                            target="_blank"
                            rel="noreferrer"
                            className="underline"
                            href="https://www.tiktok.com/legal/page/global/bc-policy/en"
                          >
                            política de conteúdo de marca
                          </a>{" "}
                          do TikTok.
                        </label>
                      )}
                    </>
                  )}
                </>
              )}
            </fieldset>
            <div className={panel}>
              <h2 className="mb-3 font-display text-lg font-semibold">Prévia · {name}</h2>
              {preview ? (
                <video
                  className="mx-auto max-h-96 w-full rounded-xl bg-black object-contain"
                  playsInline
                  controls
                  preload="metadata"
                  src={preview}
                  onLoadedMetadata={(event) => {
                    const video = event.currentTarget;
                    const compatible =
                      !yt ||
                      fitsSocialVideo(provider, {
                        duration: video.duration,
                        width: video.videoWidth,
                        height: video.videoHeight,
                      });
                    setLoaded(compatible);
                    if (!compatible) {
                      approve(false);
                      say(
                        "Selecione um vídeo quadrado ou vertical com até 3 minutos para o YouTube.",
                      );
                    }
                  }}
                  onError={() => {
                    setLoaded(false);
                    approve(false);
                    say("A prévia expirou ou não pôde ser aberta. Atualize para tentar de novo.");
                  }}
                  aria-label="Prévia do vídeo selecionado"
                />
              ) : (
                <div className="flex flex-col items-center gap-3 rounded-lg bg-muted px-3 py-8 text-center text-sm text-muted-foreground">
                  <Film />
                  {file ? "Preparando a prévia…" : "Escolha o vídeo que vai publicar."}
                </div>
              )}
              {file && <p className="mt-2 text-sm break-words">{file.name}</p>}
            </div>
            <fieldset disabled={busy} className={panel + " grid gap-4 text-sm"}>
              <h2 className="font-display text-lg font-semibold">Data e confirmação</h2>
              {yt && level && (
                <p className="text-muted-foreground">
                  {level === "private"
                    ? "O vídeo será enviado no horário escolhido e permanecerá privado no canal."
                    : "O vídeo fica privado até o horário escolhido e depois fica público no canal."}
                </p>
              )}
              <label>
                Data e hora · {Intl.DateTimeFormat().resolvedOptions().timeZone}
                <input
                  required
                  type="datetime-local"
                  className={field}
                  name="when"
                  defaultValue={planItem?.when}
                />
              </label>
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  className="mt-1 size-4 shrink-0 accent-primary"
                  required
                  name="approval"
                  checked={approved}
                  onChange={(e) => approve(e.target.checked)}
                />{" "}
                Revisei o vídeo e autorizo{" "}
                {yt && level === "private" ? "o envio privado" : "a publicação"} em{" "}
                {selected?.displayName || name} no horário escolhido.
              </label>
              <Button
                type="submit"
                disabled={
                  !queue?.publishingEnabled ||
                  !ready ||
                  !approved ||
                  !loaded ||
                  !preview ||
                  coverLoading ||
                  !selected ||
                  !file ||
                  (yt && !level) ||
                  (!yt && !creator)
                }
              >
                <CalendarClock />
                {busy ? "Salvando…" : "Confirmar agendamento"}
              </Button>
            </fieldset>
          </form>
      )}
    </div>
  );
}

function ShortCoverField({
  label,
  cover,
  setCover,
  busy,
  setBusy,
  onError,
}: {
  label: string;
  cover: string;
  setCover: (value: string) => void;
  busy: boolean;
  setBusy: (value: boolean) => void;
  onError: (error: string) => void;
}) {
  return (
    <div>
      <label>
        {label}
        <input
          type="file"
          accept=".jpg,.jpeg,image/jpeg"
          className={field}
          disabled={busy}
          onChange={async (event) => {
            const input = event.currentTarget;
            const image = input.files?.[0];
            if (!image) return;
            setBusy(true);
            onError("");
            try {
              setCover(await prepareShortCover(image));
            } catch (error) {
              onError(error instanceof Error ? error.message : "Não foi possível preparar a capa.");
            } finally {
              input.value = "";
              setBusy(false);
            }
          }}
        />
      </label>
      {busy && <p role="status">Preparando capa…</p>}
      {cover && (
        <div className="mt-3 flex flex-wrap items-start gap-3">
          <img src={cover} alt="Prévia da capa do Short" className="max-h-32 rounded-md" />
          <Button type="button" variant="outline" onClick={() => setCover("")}>
            Remover capa
          </Button>
        </div>
      )}
    </div>
  );
}
