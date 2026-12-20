import { FirefoxPackage } from "@/components/FirefoxPackage";
import { connectWindow, sendStoryQueue, type StoryQueue } from "@/lib/connect-story-queue";
import {
  instagramPublishFailureMessage,
  instagramScheduleError,
} from "@/lib/instagram-publish-feedback";
import connectManifest from "../../../apps/mousefy-connect/manifest.json";
import { usePlanAccess, usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { useCallback, useEffect, useEffectEvent, useRef, useState, type PointerEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  InstagramStoryPrograms,
  StoryLinkPosition,
} from "@/components/postkit/InstagramStoryPrograms";
import { InstagramDriveLibrary } from "@/components/postkit/InstagramDriveLibrary";
import { DriveStoryPicker } from "@/components/postkit/DriveStoryPicker";
import {
  previewDriveStoryEditor,
  scheduleDriveStoryEditor,
  type DriveStoryMedia,
} from "@/lib/api/instagram-story-editor.functions";
import {
  buildMousefyConnectProgramBatch,
  isMousefyConnectPhoto,
  readMousefyConnectReceipt,
  type MousefyConnectReport,
} from "@/lib/mousefy-connect-export";
import { mousefyConnectAgendaKey, requestMousefyConnect } from "@/lib/mousefy-connect-extension";
import { supabase } from "@/integrations/supabase/client";
import { calendarDateInZone, zonedDateTimeToIso } from "@/lib/scheduling";
import type { InstagramStoryReminder as Reminder, PostkitDatabase } from "@/lib/postkit-database";
import {
  ArrowRight,
  CalendarDays,
  CaseSensitive,
  Download,
  Hash,
  ImagePlus,
  Instagram,
  Link2,
  UserRound,
} from "lucide-react";
import {
  buildStoryFrequencySchedule,
  storyDailyIntervalMinutes,
  storyScheduleOutcome,
  clampSticker,
  readStoryStickers,
  stickerKinds,
  stickerLabels,
  stickerPositions,
  stickerText,
  storyBatchLimit,
  connectStoryLimit,
  adjacentStoryId,
  validateStoryStickers,
  normalizeStoryLink,
  prepareStoryEditorItem,
  type Position,
  type StickerKind,
  type StoryAudience,
  type StorySticker,
  type StoryStickers,
} from "@/lib/instagram-story-layout";

type Account = { id: string; username: string };
type MediaType = Reminder["mime_type"];
type Media = {
  id: string;
  assetId: string;
  file: File;
  url: string;
  mime: MediaType;
  previewMime?: string;
};
type Planned = { media: Media; date: string; time: string };
const stickerIcons = { link: Link2, mention: UserRound, hashtag: Hash, text: CaseSensitive };
const stickerHelp = {
  mention: "Mostra o @ de outro perfil do Instagram.",
  hashtag: "Adiciona um tópico ao Story, como #oferta.",
  text: "Mostra uma frase sobre a foto ou o vídeo.",
};

const storyClient = supabase as unknown as SupabaseClient<PostkitDatabase>;
const button =
  "rounded-md border border-border px-3 py-2 text-xs font-semibold disabled:opacity-50";
const primary =
  "rounded-md bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50";
const mediaBucket = "postkit-media";
function saveDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function StoryPreview({
  source,
  mime,
  stickers,
  onMove,
  onSelect,
}: {
  source?: string;
  mime?: string;
  stickers: StoryStickers;
  onMove?: (kind: StickerKind, next: Position) => void;
  onSelect?: (kind: StickerKind) => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [mediaFailed, setMediaFailed] = useState(false);
  useEffect(() => setMediaFailed(false), [source]);
  const drag = useRef<{ kind: StickerKind; x: number; y: number } | null>(null);
  function move(event: PointerEvent<HTMLButtonElement>, kind: StickerKind) {
    const bounds = frame.current?.getBoundingClientRect();
    const offset = drag.current;
    if (!bounds || !offset || offset.kind !== kind) return;
    onMove?.(
      kind,
      clampSticker({
        x: ((event.clientX - bounds.left - offset.x) * 100) / bounds.width,
        y: ((event.clientY - bounds.top - offset.y) * 100) / bounds.height,
      }),
    );
  }
  return (
    <div className="mx-auto w-full max-w-[min(330px,31dvh)] rounded-[2rem] border-[5px] border-white/15 bg-black p-1">
      <div
        ref={frame}
        className="relative flex aspect-[9/16] w-full items-center justify-center overflow-hidden rounded-[1.6rem] bg-[#111114]"
      >
        <div
          aria-hidden
          className="pointer-events-none absolute left-1/2 top-3 z-10 h-2.5 w-14 -translate-x-1/2 rounded-full bg-white/25"
        />
        {source &&
          (mime?.startsWith("video/") ? (
            <video
              key={source}
              src={source}
              controls
              muted
              playsInline
              onError={() => setMediaFailed(true)}
              preload="metadata"
              className="size-full object-contain"
            />
          ) : (
            <img
              src={source}
              alt="Mídia selecionada para Story"
              onError={() => setMediaFailed(true)}
              className="size-full object-contain"
            />
          ))}
        {mediaFailed && (
          <span
            role="alert"
            className="absolute bottom-2 left-2 right-2 rounded bg-black/80 p-2 text-center text-xs text-white"
          >
            Prévia não suportada neste navegador ou link expirado. Atualize a prévia.
          </span>
        )}
        {!source && (
          <span className="px-4 text-center text-sm text-white/70">
            Selecione uma foto ou vídeo já salvo.
          </span>
        )}
        {source &&
          stickerKinds.map((kind) => {
            const item = stickers[kind];
            if (!item?.value.trim()) return null;
            const style = {
              left: item.x + "%",
              top: item.y + "%",
              maxWidth:
                Math.min(kind === "text" ? 72 : 54, 2 * Math.min(item.x, 100 - item.x)) + "%",
            };
            const badge =
              "absolute -translate-x-1/2 -translate-y-1/2 break-words rounded-lg px-2.5 py-1.5 text-center text-xs font-bold shadow " +
              (kind === "text"
                ? "whitespace-pre-wrap bg-black/75 text-white"
                : kind === "link"
                  ? "bg-white text-sky-800"
                  : kind === "mention"
                    ? "bg-white text-fuchsia-800"
                    : "bg-white text-violet-800");
            const label = (kind === "link" ? "🔗 " : "") + stickerText(kind, item);
            if (!onMove)
              return (
                <span key={kind} className={badge} style={style}>
                  {label}
                </span>
              );
            return (
              <button
                key={kind}
                type="button"
                className={badge + " touch-none cursor-grab"}
                style={style}
                aria-label={stickerLabels[kind] + ". Use as setas para mover."}
                onFocus={() => onSelect?.(kind)}
                onPointerDown={(event) => {
                  const bounds = event.currentTarget.getBoundingClientRect();
                  drag.current = {
                    kind,
                    x: event.clientX - bounds.left - bounds.width / 2,
                    y: event.clientY - bounds.top - bounds.height / 2,
                  };
                  onSelect?.(kind);
                  event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerMove={(event) => {
                  if (event.currentTarget.hasPointerCapture(event.pointerId)) move(event, kind);
                }}
                onLostPointerCapture={() => {
                  drag.current = null;
                }}
                onKeyDown={(event) => {
                  const dx = event.key === "ArrowLeft" ? -2 : event.key === "ArrowRight" ? 2 : 0;
                  const dy = event.key === "ArrowUp" ? -2 : event.key === "ArrowDown" ? 2 : 0;
                  if (!dx && !dy) return;
                  event.preventDefault();
                  onMove(kind, clampSticker({ x: item.x + dx, y: item.y + dy }));
                }}
              >
                {label}
              </button>
            );
          })}
      </div>
    </div>
  );
}

export function InstagramStories({
  workspaceId,
  timezone,
  accounts,
  onConnect,
  onSaved,
  profileAccount,
  batchNotice,
  workerActive = false,
}: {
  workspaceId: string;
  timezone: string;
  accounts: Account[];
  onConnect: () => void;
  onSaved: () => void;
  workerActive?: boolean;
  profileAccount?: { id: string; request: string; productUrl: string | null };
  batchNotice?: {
    accountId: string;
    programId: string;
    action?: "repeat_story_batch" | "new_story_batch";
  };
}) {
  const { canExecute, requirePlan } = usePlanAccess();
  const { status, user } = usePlatformAccess();
  const connectPilot = status === "admin";
  const connectionScope = JSON.stringify([workspaceId, user?.id]);
  const [storyConnection, setStoryConnection] = useState<{ scope: string; accountId: string }>();
  const [connectingToMeta, setConnectingToMeta] = useState(false);
  const [checkingMeta, setCheckingMeta] = useState(false);
  const [openingMeta, setOpeningMeta] = useState(false);
  const metaCheckInFlight = useRef(false);
  const [metaConnectionError, setMetaConnectionError] = useState("");
  const account = storyConnection?.scope === connectionScope
    ? accounts.find((item) => item.id === storyConnection.accountId)
    : undefined;
  const [canEdit, setCanEdit] = useState(false);

  useEffect(() => {
    if (!canExecute) return;
    let active = true;
    void supabase
      .rpc("has_workspace_role", {
        target_workspace: workspaceId,
        allowed_roles: ["owner", "admin", "editor"],
      })
      .then(({ data, error }) => {
        if (active) setCanEdit(!error && data === true);
      });
    return () => {
      active = false;
    };
  }, [workspaceId, canExecute]);
  const [loadedMedia, setMedia] = useState<Media[]>([]);
  const [loadedScope, setLoadedScope] = useState("");
  const editorScope = JSON.stringify([workspaceId, account?.id]);
  const media = loadedScope === editorScope ? loadedMedia : [];
  const [selectedId, setSelectedId] = useState("");
  const [layouts, setLayouts] = useState<Record<string, StoryStickers>>({});
  const [audiences, setAudiences] = useState<Record<string, StoryAudience>>({});
  const [stickerKind, setStickerKind] = useState<StickerKind>("link");
  const [pendingHandoff, setPendingHandoff] = useState<{
    scope: string;
    programId: string;
    count: number;
  }>();

  const [startDay, setStartDay] = useState<"today" | "tomorrow">("tomorrow");
  const [dailyCount, setDailyCount] = useState(1);
  const [dailyTime, setDailyTime] = useState("09:00");
  const [suggestedLink, setSuggestedLink] = useState("");
  const [driveRevision, setDriveRevision] = useState(0);
  const [programRevision, setProgramRevision] = useState(0);
  const [previewError, setPreviewError] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewRetry, setPreviewRetry] = useState(0);
  const editorRequest = useRef<{ id: string; fingerprint: string } | undefined>(undefined);
  const storiesPerDay = Math.min(dailyCount, media.length || 1);
  const [confirmedBatch, setConfirmedBatch] = useState("");
  const [removedFromBatch, setRemovedFromBatch] = useState(false);
  const [step, setStep] = useState(1);
  const flowHeading = useRef<HTMLHeadingElement>(null);
  const activeStep = media.length ? step : 1;
  function goToStep(next: number) {
    if (busy || connectBusy) return;
    if (saveFeedback?.pilot && !saveFeedback.success) setSaveFeedback(undefined);
    setStep(next);
    requestAnimationFrame(() => {
      flowHeading.current?.focus({ preventScroll: true });
      flowHeading.current?.scrollIntoView({ block: "start" });
    });
  }
  function editStory(id: string, kind?: StickerKind) {
    setSelectedId(id);
    if (kind) setStickerKind(kind);
    goToStep(2);
  }
  const [saved, setSaved] = useState<Reminder[]>([]);
  const [automatic, setAutomatic] = useState<
    {
      id: string;
      instagram_account_id: string;
      scheduled_at: string | null;
      published_at: string | null;
      meta_media_id: string | null;
      status: string;
      last_error_code: string | null;
      last_error_message: string | null;
    }[]
  >([]);
  const [saveFeedback, setSaveFeedback] = useState<{
    success: boolean;
    text: string;
    requiresMeta?: boolean;
    pilot?: boolean;
  }>();
  const saveLock = useRef(false);
  const saveStatus = useRef<HTMLParagraphElement>(null);
  const [openedEntry, setOpened] = useState<{
    row: Reminder;
    url: string;
    drive?: boolean;
    preview?: string;
    previewMime?: string;
  } | null>(null);
  const opened =
    openedEntry?.row.workspace_id === workspaceId &&
    openedEntry.row.instagram_account_id === account?.id
      ? openedEntry
      : null;
  const [enabledPrograms, setEnabledPrograms] = useState<string[]>([]);
  const openedRequest = useRef(0);
  const isPaused = (row: Reminder) =>
    !!row.story_schedule_id && !enabledPrograms.includes(row.story_schedule_id);
  const [notice, setNotice] = useState("");
  const [connectBusy, setConnectBusy] = useState(false);
  const connectRequest = useRef(false);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const handledProfile = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!profileAccount || profileAccount.id !== account?.id || handledProfile.current === profileAccount.request) return;
    handledProfile.current = profileAccount.request;
    if (busy) {
      setNotice("Finalize o lote de Stories que já está aberto antes de carregar outra ficha.");
      return;
    }
    resetEditor();
    setSuggestedLink(profileAccount.productUrl ?? "");

    setNotice("Conta da ficha selecionada. Adicione a mídia para preparar os Stories.");
  }, [profileAccount, busy, account?.id]);
  const handledBatch = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (
      !batchNotice ||
      handledBatch.current === batchNotice.programId ||
      batchNotice.accountId !== account?.id
    )
      return;
    if (busy) {
      setNotice("Finalize o lote aberto antes de acessar a notificação.");
      return;
    }
    handledBatch.current = batchNotice.programId;
    setNotice("Aviso de conclusão de lote. Confira as opções na programação abaixo.");
  }, [batchNotice, busy, account?.id]);
  const urls = useRef(new Set<string>());
  const accountSaved = saved.filter(
    (row) =>
      row.workspace_id === workspaceId &&
      row.instagram_account_id === account?.id &&
      row.state !== "cancelled",
  );
  const [connectReceipts, setConnectReceipts] = useState<Record<string, Record<string, string>>>(
    {},
  );
  const receiptKey = `mousefy:connect-receipts:v1:${workspaceId}:${account?.id ?? ""}`;
  useEffect(() => {
    if (!connectPilot) return;
    try {
      const stored: unknown = JSON.parse(sessionStorage.getItem(receiptKey) ?? "{}");
      if (stored && typeof stored === "object" && !Array.isArray(stored)) {
        const entries = Object.entries(stored).filter(
          (entry): entry is [string, string] => typeof entry[1] === "string",
        );
        setConnectReceipts((current) => ({
          ...current,
          [receiptKey]: Object.fromEntries(entries),
        }));
      }
    } catch {
      // The operator can import a fresh receipt in the current tab.
    }
  }, [connectPilot, receiptKey]);
  const reports: Record<string, MousefyConnectReport> = {};
  if (connectPilot && account) {
    for (const raw of Object.values(connectReceipts[receiptKey] ?? {})) {
      try {
        for (const [id, status] of Object.entries(
          readMousefyConnectReceipt(raw, workspaceId, account, accountSaved),
        )) {
          if (reports[id] !== "published-reported") reports[id] = status;
        }
      } catch {
        // Ignore receipts whose original Story is no longer in the agenda.
      }
    }
  }
  const hasPendingStories = accountSaved.some((row) => row.state === "pending");
  const waitingForMeta = accountSaved.filter(
    (row) => row.state === "pending" && !isPaused(row) && !Object.hasOwn(reports, row.id),
  );
  const current = media.find((item) => item.id === selectedId) ?? media[0];
  const currentLayout = current ? (layouts[current.id] ?? {}) : {};
  const currentAllowsLink = !!current && isMousefyConnectPhoto(current.file.name);
  useEffect(() => {
    setPreviewError("");
    setPreviewLoading(false);
    if (!current || current.url || !account || !canEdit) return;
    let active = true;
    const assetId = current.assetId;
    setPreviewLoading(true);
    previewDriveStoryEditor({ data: { workspaceId, accountId: account.id, assetId } })
      .then((result) => {
        if (active)
          setMedia((previous) =>
            previous.map((item) =>
              item.assetId === assetId
                ? { ...item, url: result.url, previewMime: result.mime }
                : item,
            ),
          );
      })
      .catch(() => {
        if (active)
          setPreviewError(
            "Não foi possível carregar a prévia. Confira a mídia no Drive e tente novamente.",
          );
      })
      .finally(() => {
        if (active) setPreviewLoading(false);
      });
    return () => {
      active = false;
    };
  }, [workspaceId, account?.id, current?.assetId, current?.url, canEdit, previewRetry]);
  const currentAudience = current ? (audiences[current.id] ?? "story") : "story";
  const currentSticker = currentLayout[stickerKind] ?? {
    ...stickerPositions[stickerKind],
    value: "",
  };
  const previewSequence = media;
  const previewIndex = previewSequence.findIndex((entry) => entry.id === current?.id);
  const previousStory = adjacentStoryId(previewSequence, current?.id, -1);
  const nextStory = adjacentStoryId(previewSequence, current?.id, 1);
  function advanceStory() {
    if (nextStory) {
      setSelectedId(nextStory);
      return;
    }
    goToStep(3);
  }
  const savedStickers = opened ? readStoryStickers(opened.row.stickers, opened.row) : {};

  function setSticker(id: string, kind: StickerKind, item?: StorySticker) {
    setLayouts((all) => ({ ...all, [id]: { ...all[id], [kind]: item } }));
  }

  function copySticker(kind: StickerKind) {
    if (!opened) return;
    const item = savedStickers[kind];
    if (!item) return;
    void navigator.clipboard
      .writeText(item.value)
      .then(() => setNotice(stickerLabels[kind] + " copiado."))
      .catch(() => setNotice("Selecione e copie o conteúdo exibido."));
  }

  const formatTime = (value: string) =>
    new Intl.DateTimeFormat("pt-BR", {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: timezone,
    }).format(new Date(value));

  const agendaAccountId = account?.id;
  const agendaScope = JSON.stringify([workspaceId, agendaAccountId, canExecute, user?.id]);
  const latestAgenda = useRef(agendaScope);
  useEffect(() => {
    latestAgenda.current = agendaScope;
    openedRequest.current++;
    setOpened(null);
  }, [agendaScope]);
  const agendaRequest = useRef(0);
  const refresh = useCallback(async () => {
    if (!canExecute || !agendaAccountId) return;
    if (latestAgenda.current !== agendaScope) return;
    const request = ++agendaRequest.current;
    const remindersForAccount = () =>
      storyClient
        .from("instagram_story_reminders")
        .select("*")
        .eq("workspace_id", workspaceId)
        .eq("instagram_account_id", agendaAccountId);
    const [pending, history, posts] = await Promise.all([
      remindersForAccount().eq("state", "pending").order("scheduled_at").limit(1000),
      remindersForAccount()
        .neq("state", "pending")
        .order("scheduled_at", { ascending: false })
        .limit(100),
      storyClient
        .from("posts")
        .select("id,instagram_account_id,scheduled_at,published_at,meta_media_id,status,last_error_code,last_error_message")
        .eq("workspace_id", workspaceId)
        .eq("instagram_account_id", agendaAccountId)
        .eq("content_type", "story")
        .order("scheduled_at", { ascending: false })
        .limit(100),
    ]);
    if (latestAgenda.current !== agendaScope || agendaRequest.current !== request) return;
    if (!posts.error) setAutomatic(posts.data ?? []);
    if (!pending.error && !history.error)
      setSaved([...(pending.data ?? []), ...(history.data ?? [])]);
    if (pending.error || history.error || posts.error) {
      setLoadError("Não foi possível carregar a agenda de Stories.");
      return;
    }
    setLoadError("");
  }, [workspaceId, canExecute, agendaAccountId, agendaScope]);

  useEffect(() => {
    void refresh();
    const reload = window.setInterval(() => {
      void refresh();
    }, 60_000);
    return () => {
      window.clearInterval(reload);
    };
  }, [refresh]);

  useEffect(() => {
    const localUrls = urls.current;
    return () => {
      for (const url of localUrls) URL.revokeObjectURL(url);
      localUrls.clear();
    };
  }, []);

  function resetEditor() {
    setStep(1);
    setRemovedFromBatch(false);
    setConfirmedBatch("");
    setMedia([]);
    setLayouts({});
    setAudiences({});
    setSelectedId("");
    setStickerKind("link");
    editorRequest.current = undefined;
  }

  function loadDriveMedia(items: DriveStoryMedia[]) {
    if (saveLock.current || !account || !canEdit) return;
    const byAsset = new Map(media.map((item) => [item.assetId, item]));
    const additions = items.map(
      (item) =>
        byAsset.get(item.assetId) ?? {
          id: item.assetId,
          assetId: item.assetId,
          file: new File([], item.filename, { type: item.mime }),
          url: "",
          mime: item.mime,
        },
    );
    setRemovedFromBatch(false);
    if (!additions.length || loadedScope !== editorScope) setStep(1);
    setLoadedScope(editorScope);
    setMedia(additions);
    setSelectedId((selected) =>
      additions.some((item) => item.id === selected) ? selected : (additions[0]?.id ?? ""),
    );
    if (loadedScope !== editorScope) {
      setLayouts({});
      setAudiences({});
    }
    if (suggestedLink.trim())
      setLayouts((existing) => ({
        ...Object.fromEntries(
          additions
            .filter((item) => isMousefyConnectPhoto(item.file.name))
            .map((item) => [item.id, { link: { ...stickerPositions.link, value: suggestedLink } }]),
        ),
        ...existing,
      }));
  }

  function moveMedia(index: number, delta: number) {
    const next = [...media];
    const item = next[index];
    const target = next[index + delta];
    if (!item || !target) return;
    next[index] = target;
    next[index + delta] = item;
    setMedia(next);
  }

  function removeMedia(item: Media) {
    setRemovedFromBatch(true);
    if (media.length === 1) setStep(1);
    URL.revokeObjectURL(item.url);
    urls.current.delete(item.url);
    setMedia((previous) => previous.filter((entry) => entry.id !== item.id));
  }

  function buildPlan() {
    if (!account || !media.length) throw new Error("Escolha a conta e pelo menos uma mídia.");
    const now = new Date();
    const date = calendarDateInZone(timezone, startDay === "today" ? 0 : 1, now);
    const currentTime = new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(now);
    return buildStoryFrequencySchedule(
      media,
      date,
      storiesPerDay,
      dailyTime,
      startDay === "today" ? currentTime : undefined,
      pilotWithLink,
    );
  }

  const batchIssue = (() => {
    for (const item of media) {
      for (const kind of stickerKinds) {
        try {
          validateStoryStickers({ [kind]: layouts[item.id]?.[kind] });
        } catch (error) {
          return {
            id: item.id,
            kind,
            message:
              item.file.name +
              ": " +
              (error instanceof Error ? error.message : "Confira as figurinhas."),
          };
        }
      }
    }
    return undefined;
  })();
  const invalidBatchLink = batchIssue?.message ?? "";
  const currentLinkError = (() => {
    const value = currentLayout.link?.value.trim();
    if (!value) return "";
    try {
      normalizeStoryLink(value);
      return "";
    } catch (error) {
      return error instanceof Error ? error.message : "Confira o link.";
    }
  })();
  const readConnectReceipts = useEffectEvent(async (isCurrent: () => boolean) => {
    if (!account || !user) return;
    const receipts = await requestMousefyConnect<unknown[]>({
      kind: "receipts",
      actorId: user.id,
      workspaceId,
      accountId: account.id,
      username: account.username,
    });
    if (!isCurrent() || latestAgenda.current !== agendaScope || !Array.isArray(receipts)) return;

    const previous = connectReceipts[receiptKey] ?? {};
    const next = { ...previous };
    const eligible = accountSaved.filter((row) => !isPaused(row));
    const published = new Set(
      Object.keys(reports).filter((id) => reports[id] === "published-reported"),
    );
    for (const receipt of receipts) {
      try {
        const raw = JSON.stringify(receipt);
        const incoming = readMousefyConnectReceipt(raw, workspaceId, account, eligible);
        const { items } = JSON.parse(raw);
        for (const item of items) {
          if (!incoming[item.id] || published.has(item.id)) continue;
          if (incoming[item.id] === "published-reported") published.add(item.id);
          next[item.id] = JSON.stringify({ ...(receipt as object), items: [item] });
        }
      } catch {
        // Ignore receipts for a different account or an older version of the Story.
      }
    }
    if (Object.keys(next).every((id) => next[id] === previous[id])) return;
    try {
      sessionStorage.setItem(receiptKey, JSON.stringify(next));
    } catch {
      // Keep the received status in memory if storage is unavailable.
    }
    setConnectReceipts((current) => ({ ...current, [receiptKey]: next }));
  });

  useEffect(() => {
    if (
      !connectPilot ||
      !canEdit ||
      !user?.id ||
      !agendaAccountId ||
      !hasPendingStories ||
      loadError
    )
      return;
    let active = true;
    let reading = false;
    async function syncReceipts() {
      if (!active || reading || document.visibilityState !== "visible") return;
      reading = true;
      try {
        await readConnectReceipts(() => active);
      } catch {
        // Keep pending Stories visible if the extension is temporarily unavailable.
      } finally {
        reading = false;
      }
    }
    const sync = () => void syncReceipts();
    sync();
    const interval = window.setInterval(sync, 30_000);
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [connectPilot, canEdit, user?.id, agendaAccountId, agendaScope, hasPendingStories, loadError]);

  async function deliverSavedProgram(programId: string, count: number) {
    if (
      !connectPilot ||
      !canEdit ||
      !account ||
      !user ||
      latestAgenda.current !== agendaScope ||
      connectRequest.current
    )
      return;
    connectRequest.current = true;
    setConnectBusy(true);
    try {
      const { data, error } = await storyClient
        .from("instagram_story_reminders")
        .select("*")
        .eq("workspace_id", workspaceId)
        .eq("instagram_account_id", account.id)
        .eq("story_schedule_id", programId);
      if (latestAgenda.current !== agendaScope) return;
      if (error) throw new Error("Não foi possível ler o lote salvo.");
      const batch = buildMousefyConnectProgramBatch(
        workspaceId,
        account,
        programId,
        count,
        (data ?? []).filter((row) => {
          const stickers = readStoryStickers(row.stickers, row);
          return (
            isMousefyConnectPhoto(row.filename) &&
            row.audience === "story" &&
            !!stickers.link?.value &&
            Object.keys(stickers).length === 1
          );
        }),
      );
      await requestMousefyConnect({ kind: "deliver", actorId: user.id, batch });
      if (latestAgenda.current !== agendaScope) return;
      setPendingHandoff(undefined);
      setSaveFeedback({
        success: true,
        requiresMeta: true,
        text: "Lote enviado ao Mousefy Connect. No Business Suite, selecione a mídia, adicione a figurinha de link e confirme o agendamento.",
      });
    } catch (error) {
      if (latestAgenda.current !== agendaScope) return;
      setPendingHandoff({ scope: agendaScope, programId, count });
      setSaveFeedback({
        success: false,
        requiresMeta: true,
        text:
          "O lote ficou salvo. " +
          (error instanceof Error ? error.message : "Falha ao abrir a extensão.") +
          " Tente enviar novamente daqui.",
      });
    } finally {
      connectRequest.current = false;
      setConnectBusy(false);
    }
  }

  async function downloadPhotoForSuite() {
    if (!account || !current || !currentAllowsLink) return;
    try {
      const { url } = await previewDriveStoryEditor({
        data: { workspaceId, accountId: account.id, assetId: current.assetId },
      });
      const response = await fetch(url);
      if (!response.ok) throw new Error();
      if (latestAgenda.current === agendaScope)
        saveDownload(await response.blob(), current.file.name);
    } catch {
      if (latestAgenda.current === agendaScope)
        setNotice(
          "Não foi possível baixar a foto. Atualize os arquivos do Drive e tente novamente.",
        );
    }
  }

  const isMetaPilot = connectPilot && !!account;
  const selectionLimit = isMetaPilot ? connectStoryLimit : storyBatchLimit;
  const pilotWithLink = isMetaPilot && media.some((item) => !!layouts[item.id]?.link?.value.trim());
  const review = (() => {
    if (activeStep !== 3 || batchIssue) return;
    try {
      const draft = buildPlan();
      const rows = draft.map(({ media: item, date, time }) => {
        const { stickers, audience, assisted } = prepareStoryEditorItem(
          layouts[item.id] ?? {},
          audiences[item.id] ?? "story",
        );
        const compatible = isMousefyConnectPhoto(item.file.name) && audience === "story" &&
          !!stickers.link && Object.keys(stickers).length === 1;
        return {
          id: item.id, filename: item.file.name, date, time, compatible,
          url: stickers.link?.value,
          mode: !assisted ? "Automático" : pilotWithLink && compatible
            ? Date.parse(zonedDateTimeToIso(date, time, timezone)) > Date.now() + connectWindow
              ? "Na fila deste navegador até entrar no prazo"
              : "Mousefy Connect"
            : "Finalizar na Meta",
        };
      });
      const incompatible = pilotWithLink && rows.find((row) => !row.compatible);
      return {
        rows,
        problem: incompatible
            ? "Revise " + incompatible.filename + ". Use uma foto com apenas a figurinha de link e o público habitual."
            : "",
      };
    } catch (error) {
      return { rows: [], problem: error instanceof Error ? error.message : "Confira os horários." };
    }
  })();
  const reviewKey = JSON.stringify([editorScope, review?.rows, layouts]);
  const alreadyConfirmed = pilotWithLink && confirmedBatch === reviewKey;
  const assistedCount = review?.rows.filter((row) => row.mode === "Finalizar na Meta").length ?? 0;

  const [connectAgenda, setConnectAgenda] = useState<{
    scope: string;
    stories: Array<{ mediaName: string; scheduledAt: string }>;
    unavailable: boolean;
  }>();
  const pilotAccountId = isMetaPilot ? account?.id : undefined;
  const pilotActorId = user?.id;
  const pilotUsername = isMetaPilot ? account?.username : undefined;
  useEffect(() => {
    if (!pilotAccountId || !pilotActorId || busy) return;
    let current = true;
    async function loadConnectAgenda() {
      try {
        const stories = await requestMousefyConnect<Array<{ mediaName: string; scheduledAt: string }>>({
          kind: "meta-pilot-scheduled",
          actorId: pilotActorId,
          workspaceId,
          accountId: pilotAccountId,
        });
        if (current) {
          setConnectAgenda({ scope: agendaScope, stories, unavailable: false });
          if (pilotActorId && pilotUsername?.toLowerCase() === "jajasapecaa") {
            try {
              localStorage.setItem(
                mousefyConnectAgendaKey(pilotActorId, workspaceId),
                JSON.stringify({ accountId: pilotAccountId, username: pilotUsername, stories }),
              );
            } catch {
              // The Stories screen can still read the Connect agenda when browser storage is blocked.
            }
          }
        }
      } catch {
        if (current) setConnectAgenda({ scope: agendaScope, stories: [], unavailable: true });
      }
    }
    void loadConnectAgenda();
    const timer = window.setInterval(loadConnectAgenda, 30_000);
    return () => {
      current = false;
      window.clearInterval(timer);
    };
  }, [agendaScope, busy, pilotAccountId, pilotActorId, pilotUsername, workspaceId]);
  const activeConnectAgenda = connectAgenda?.scope === agendaScope ? connectAgenda : undefined;
  const connectStories = activeConnectAgenda?.stories ?? [];
  const publishedStories = automatic.filter((row) =>
    row.instagram_account_id === account?.id && row.status === "published" &&
    row.published_at && row.meta_media_id,
  ).sort((a, b) => (b.published_at ?? "").localeCompare(a.published_at ?? ""));
  const automaticStories = automatic.filter(
    (row) => row.instagram_account_id === account?.id && !["cancelled", "published"].includes(row.status),
  );

  const queueKey = JSON.stringify(["story-queue-v1", user?.id, workspaceId, account?.id, account?.username]);
  const [savedQueue, setSavedQueue] = useState<{ key: string; value: StoryQueue }>();
  const queue = savedQueue?.key === queueKey ? savedQueue.value : undefined;
  const queueScope = useRef("");
  useEffect(() => {
    if (!canEdit || !isMetaPilot || !pilotActorId || !canExecute) return;
    queueScope.current = queueKey;
    function sync() {
      try {
        const raw = localStorage.getItem(queueKey);
        const value: StoryQueue | undefined = raw ? JSON.parse(raw) : undefined;
        if (value && (!Array.isArray(value.pending) || !value.pending.length ||
            value.pending.some(item => !item?.id || !Number.isFinite(Date.parse(item.scheduledAt)))))
          throw new Error();
        setSavedQueue(value ? { key: queueKey, value } : undefined);
      } catch {
        setSavedQueue(undefined);
        setNotice("Não foi possível ler a fila neste navegador. Confira a agenda da Meta.");
      }
    }
    sync();
    window.addEventListener("storage", sync);
    return () => {
      queueScope.current = "";
      window.removeEventListener("storage", sync);
    };
  }, [queueKey, canEdit, isMetaPilot, canExecute, pilotActorId]);

  function storeQueue(value: StoryQueue) {
    if (value.pending.length) {
      localStorage.setItem(queueKey, JSON.stringify(value));
      setSavedQueue({ key: queueKey, value });
    } else {
      localStorage.removeItem(queueKey);
      setSavedQueue(undefined);
    }
  }

  async function processQueue(initial?: StoryQueue) {
    if (!account || !user || queueScope.current !== queueKey) return;
    await navigator.locks.request(queueKey, { ifAvailable: true }, async lock => {
      if (!lock) throw new Error("Esta fila está em uso em outra aba.");
      const raw = localStorage.getItem(queueKey);
      if (raw !== (queue ? JSON.stringify(queue) : null))
        throw new Error("A fila mudou em outra aba. Confira os pendentes e tente novamente.");
      const job = initial ?? queue;
      if (!job) return;
      const current = () => queueScope.current === queueKey && latestAgenda.current === agendaScope;
      if (!current()) return;
      const update = (value: StoryQueue) => {
        storeQueue(value);
        setSaveFeedback({
          success: !value.error, pilot: true,
          text: `${value.total - value.pending.length} de ${value.total} Stories confirmados na Meta.`,
        });
      };
      update({ total: job.total, pending: job.pending });
      await sendStoryQueue(job, user.id, account.username, async item => {
        if (item.accountId !== account.id || item.workspaceId !== workspaceId)
          throw new Error("A conta da fila mudou. Confira a conta selecionada.");
        const { url, mime } = await previewDriveStoryEditor({
          data: { workspaceId, accountId: account.id, assetId: item.id },
        });
        if (mime !== "image/jpeg") throw new Error("A prévia do Drive não retornou uma foto.");
        const response = await fetch(url);
        if (!response.ok) throw new Error("Não foi possível carregar a foto do Drive.");
        const blob = await response.blob();
        if (blob.size > 2_000_000) throw new Error("Escolha uma foto PNG ou JPEG de até 2 MB.");
        return new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = () => reject(new Error("Não foi possível ler a foto."));
          reader.readAsDataURL(blob.slice(0, blob.size, mime));
        });
      }, current, update);
      if (current() && !localStorage.getItem(queueKey)) {
        if (initial) setConfirmedBatch(reviewKey);
        else setNotice("Fila concluída. Todos os Stories foram confirmados na Meta.");
      }
    });
  }

  async function resumeQueue() {
    if (!queue || saveLock.current || busy || connectBusy || !canEdit || !canExecute || openingMeta || connectingToMeta) return;
    saveLock.current = true;
    setBusy(true);
    setSaveFeedback(undefined);
    try {
      await processQueue();
    } catch (error) {
      if (queueScope.current === queueKey) {
        const text = error instanceof Error ? error.message : "Confira a fila do Connect.";
        setNotice(text);
        setSaveFeedback({ success: false, pilot: true, text });
      }
    } finally {
      saveLock.current = false;
      setBusy(false);
    }
  }

  const resumeWhenReady = useEffectEvent(() => void resumeQueue());
  const nextSlot = queue?.pending[0]?.scheduledAt;
  useEffect(() => {
    if (!nextSlot || queue?.error || busy || !isMetaPilot || !canEdit || !canExecute) return;
    const check = () => {
      if (Date.parse(nextSlot) <= Date.now() + connectWindow) resumeWhenReady();
    };
    // O evento lê a fila atual sem reiniciar o intervalo a cada renderização.
    const timer = window.setInterval(check, 30_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- resumeWhenReady é um Effect Event.
  }, [nextSlot, queue?.error, busy, isMetaPilot, canEdit, canExecute, queueKey]);

  async function scheduleMetaPilot(draft: Planned[], items: Array<{
    assetId: string;
    scheduledAt: string;
    stickers: StoryStickers;
    audience: StoryAudience;
  }>) {
    if (!account || !user) throw new Error("Entre na Mousefy e selecione uma conta do Instagram.");
    const pending = items.map((item, index) => {
      const { file } = draft[index].media;
      const link = item.stickers.link;
      if (!isMousefyConnectPhoto(file.name) || item.audience !== "story" ||
          !link || Object.keys(item.stickers).length !== 1)
        throw new Error("Use uma foto com uma figurinha de link em cada Story.");
      return {
        id: item.assetId, accountId: account.id, workspaceId,
        mediaName: file.name.replace(/\.(?:png|jpe?g)$/i, ".jpg"),
        scheduledAt: item.scheduledAt, link: link.value, title: link.title ?? "", x: link.x, y: link.y,
      };
    });
    if (queue) {
      const remaining = pending.slice(-queue.pending.length);
      const sameBatch = (pending.length === queue.total || pending.length === queue.pending.length) &&
        JSON.stringify(remaining) === JSON.stringify(queue.pending);
      if (sameBatch) {
        if (Date.parse(queue.pending[0].scheduledAt) > Date.now() + connectWindow) {
          setSaveFeedback({
            success: false, pilot: true,
            text: "Este lote já está na fila. Os envios começam quando faltarem 29 dias para a próxima publicação.",
          });
          return;
        }
        await processQueue(queue);
        return;
      }
      const queuedAssets = new Set(queue.pending.map(item => item.id));
      if (pending.some(item => queuedAssets.has(item.id)))
        throw new Error("Há fotos deste lote na fila com outra configuração. Retome a fila salva ou remova os pendentes para usar a nova programação.");
      const occupied = new Set(queue.pending.map(item => item.scheduledAt));
      if (pending.some(item => occupied.has(item.scheduledAt)))
        throw new Error("Há outro Story pendente no mesmo horário. Altere o horário ou remova os pendentes da fila anterior.");
      if (queue.error || Date.parse(queue.pending[0].scheduledAt) < Date.now() + 20 * 60_000)
        throw new Error("A fila anterior precisa de atenção. Retome ou remova os pendentes antes de agendar outro lote.");
      if (queue.pending.length + pending.length > connectStoryLimit)
        throw new Error("A fila comporta até 100 pendentes. Conclua o lote anterior antes de adicionar mais fotos.");
    }
    if (Date.parse(pending[0].scheduledAt) < Date.now() + 20 * 60_000)
      throw new Error("Escolha o primeiro horário com pelo menos 20 minutos de antecedência.");
    const combined = [...(queue?.pending ?? []), ...pending].sort((a, b) =>
      a.scheduledAt.localeCompare(b.scheduledAt),
    );
    await processQueue({ total: (queue?.total ?? 0) + pending.length, pending: combined });
  }

  async function removePending() {
    if (!queue || busy || !window.confirm("Remover os pendentes deste navegador? Os envios já iniciados ou agendados na Meta continuam.")) return;
    await navigator.locks.request(queueKey, { ifAvailable: true }, lock => {
      if (!lock || localStorage.getItem(queueKey) !== JSON.stringify(queue)) {
        setNotice("A fila foi atualizada em outra aba. Confira os envios.");
        return;
      }
      storeQueue({ total: 0, pending: [] });
      setSaveFeedback(undefined);
    });
  }

  async function readChromeStoryAccount() {
    if (!user) throw new Error("Entre na Mousefy para conectar uma conta.");
    try {
      const { username } = await requestMousefyConnect<{ username: string }>({
        kind: "meta-story-account",
        actorId: user.id,
      });
      return username;
    } catch (error) {
      if (error instanceof Error && error.message === "Operação não reconhecida.") {
        throw new Error("Atualize o Mousefy Connect para a versão 0.4.10 e confirme a conta novamente.");
      }
      throw error;
    }
  }

  async function openStoryConnection() {
    if (!requirePlan()) return;
    if (!user || busy || connectBusy || openingMeta) return;
    setOpeningMeta(true);
    setMetaConnectionError("");
    try {
      await requestMousefyConnect({
        kind: "meta-story-login-open",
        actorId: user.id,
        previousUsername: account?.username.toLowerCase(),
      });
      if (latestAgenda.current !== agendaScope) return;
      resetEditor();
      setStoryConnection(undefined);
      setConnectingToMeta(true);
      setSaveFeedback(undefined);
      setSuggestedLink("");
      setNotice("");
    } catch (error) {
      if (latestAgenda.current !== agendaScope) return;
      setMetaConnectionError(error instanceof Error
        ? error.message === "Operação não reconhecida."
          ? "Atualize o Mousefy Connect para a versão 0.4.10."
          : error.message
        : "Não foi possível abrir o Business Suite.");
    } finally {
      setOpeningMeta(false);
    }
  }

  async function confirmStoryConnection(manual: boolean) {
    if (!user || busy || !canEdit || openingMeta || metaCheckInFlight.current) return;
    metaCheckInFlight.current = true;
    if (manual) setCheckingMeta(true);
    try {
      const usernames = new Map<string, number>();
      for (const { username } of accounts) {
        const normalized = username.toLowerCase();
        usernames.set(normalized, (usernames.get(normalized) ?? 0) + 1);
      }
      const result = await requestMousefyConnect<{ username?: string; unlinkedUsername?: string } | null>({
        kind: "meta-story-login-status",
        actorId: user.id,
        manual,
        usernames: [...usernames].filter(([, count]) => count === 1).map(([username]) => username),
      });
      if (latestAgenda.current !== agendaScope) return;
      if (result?.unlinkedUsername) {
        throw new Error(`O Business Suite está em @${result.unlinkedUsername}. Conecte essa conta na Mousefy ou troque o perfil na Meta.`);
      }
      if (!result?.username) {
        if (manual) setMetaConnectionError("Conclua o login e selecione o @ na página inicial do Business Suite.");
        return;
      }
      const matches = accounts.filter((item) => item.username.toLowerCase() === result.username);
      if (matches.length !== 1) return;
      setMetaConnectionError("");
      setStoryConnection({ scope: connectionScope, accountId: matches[0].id });
      setConnectingToMeta(false);
    } catch (error) {
      if (latestAgenda.current === agendaScope) {
        setMetaConnectionError(error instanceof Error ? error.message : "Não foi possível confirmar a conta na Meta.");
      }
    } finally {
      metaCheckInFlight.current = false;
      if (manual) setCheckingMeta(false);
    }
  }

  const checkMetaAfterLogin = useEffectEvent(() => void confirmStoryConnection(false));
  useEffect(() => {
    if (!connectingToMeta) return;
    const timer = window.setInterval(() => checkMetaAfterLogin(), 2_000);
    return () => window.clearInterval(timer);
  }, [connectingToMeta]);

  async function savePlan() {
    if (
      !requirePlan() ||
      !canEdit ||
      !account ||
      invalidBatchLink ||
      saveLock.current ||
      !media.length ||
      !review || !!review.problem || alreadyConfirmed ||
      media.length > selectionLimit ||
      connectRequest.current
    )
      return;
    saveLock.current = true;
    setBusy(true);
    setSaveFeedback(undefined);
    setNotice("");
    try {
      const username = await readChromeStoryAccount();
      if (latestAgenda.current !== agendaScope) return;
      if (username !== account.username.toLowerCase()) {
        throw new Error(`O Business Suite está em @${username}. Volte para @${account.username} ou use Trocar conta.`);
      }
      const draft = buildPlan();
      if (draft.some((row, i) => row.date !== review.rows[i]?.date || row.time !== review.rows[i]?.time))
        throw new Error("O horário mudou durante a confirmação. Revise a programação antes de enviar.");
      const items = draft.map(({ media: item, date, time }) => ({
        assetId: item.assetId,
        scheduledAt: zonedDateTimeToIso(date, time, timezone),
        ...prepareStoryEditorItem(layouts[item.id] ?? {}, audiences[item.id] ?? "story"),
      }));
      if (
        items.some(
          (row, i) =>
            Date.parse(row.scheduledAt) <= Date.now() ||
            (i > 0 && row.scheduledAt <= items[i - 1].scheduledAt),
        )
      )
        throw Error("Os horários precisam estar no futuro e em ordem crescente.");

      if (pilotWithLink) {
        await scheduleMetaPilot(draft, items);
        return;
      }

      const connectItems = items.filter(
        (item, index) =>
          isMousefyConnectPhoto(draft[index].media.file.name) &&
          item.audience === "story" &&
          !!item.stickers.link?.value &&
          Object.keys(item.stickers).length === 1,
      );
      const fingerprint = JSON.stringify({ items, accountId: account.id });
      if (editorRequest.current?.fingerprint !== fingerprint)
        editorRequest.current = { id: crypto.randomUUID(), fingerprint };
      const programId = editorRequest.current.id;
      const result = await scheduleDriveStoryEditor({
        data: {
          workspaceId,
          accountId: account.id,
          programId,
          items: items.map(({ assetId, scheduledAt, stickers, audience }) => ({
            assetId,
            scheduledAt,
            stickers,
            audience,
          })),
        },
      });
      if (latestAgenda.current !== agendaScope) return;
      resetEditor();
      setSuggestedLink("");
      setProgramRevision((n) => n + 1);
      onSaved();

      const { automaticCount, manualCount } = storyScheduleOutcome(result.count, result.assisted);
      setSaveFeedback({
        success: true,
        requiresMeta: manualCount > 0,
        text: [
          automaticCount ? `Publicação automática agendada: ${automaticCount}.` : "",
          manualCount ? `Para finalizar na Meta: ${manualCount}.` : "",
        ]
          .filter(Boolean)
          .join(" "),
      });
      if (connectPilot && user && connectItems.length)
        await deliverSavedProgram(programId, connectItems.length);

      void refresh();
      requestAnimationFrame(() => saveStatus.current?.focus());
    } catch (error) {
      setSaveFeedback({
        success: false,
        pilot: pilotWithLink,
        text: (pilotWithLink ? "Agendamento interrompido. " : "") +
          (error instanceof Error ? error.message : instagramScheduleError(error, "Story")),
      });
    } finally {
      saveLock.current = false;
      setBusy(false);
    }
  }

  async function openReminder(row: Reminder) {
    const request = ++openedRequest.current;
    if (row.source_path?.startsWith("drive/")) {
      const { data, error } = await storyClient.rpc("story_program_drive_file", {
        p_reminder: row.id,
      });
      if (error || !data || !/^[A-Za-z0-9_-]+$/.test(data)) {
        setNotice(
          "O vídeo não está mais na pasta vinculada. Confira a biblioteca do Google Drive.",
        );
        return;
      }
      if (request !== openedRequest.current) return;
      const entry = { row, url: "https://drive.google.com/file/d/" + data + "/view", drive: true };
      setOpened(entry);
      const assetId = row.source_path.match(/^drive\/story\/([a-f0-9-]{36})$/i)?.[1];
      if (assetId && canEdit) {
        try {
          const result = await previewDriveStoryEditor({
            data: { workspaceId, accountId: row.instagram_account_id, assetId },
          });
          if (request === openedRequest.current)
            setOpened({ ...entry, preview: result.url, previewMime: result.mime });
        } catch {
          if (request === openedRequest.current)
            setNotice("Prévia indisponível. Abra a mídia original pelo Google Drive.");
        }
      }
      return;
    }
    const { data, error } = await storyClient.storage
      .from(mediaBucket)
      .createSignedUrl(row.source_path ?? row.storage_path, 600);
    if (request !== openedRequest.current) return;
    if (error || !data) {
      setNotice("Não foi possível abrir a mídia do Story.");
      return;
    }
    setOpened({ row, url: data.signedUrl });
  }

  async function resolveReminder(row: Reminder, state: "done" | "cancelled") {
    if (!canEdit || busy) return;
    setBusy(true);
    try {
      const { data, error } = await storyClient
        .from("instagram_story_reminders")
        .update({ state })
        .eq("id", row.id)
        .eq("workspace_id", workspaceId)
        .eq("state", "pending")
        .select("id");
      setNotice(
        error
          ? "Não foi possível atualizar o Story."
          : data?.length
            ? "Agenda atualizada."
            : "Este Story já foi atualizado.",
      );
      await refresh();
      setOpened(null);
    } catch {
      setNotice("Não foi possível confirmar a atualização. Confira a agenda.");
    } finally {
      setBusy(false);
    }
  }

  const queuePanel = isMetaPilot && canEdit && queue && nextSlot && (
    <section className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <h3 className="font-semibold">Fila de Stories de @{account?.username}</h3>
      <p>
        {queue.total - queue.pending.length} de {queue.total} confirmados na Meta. {queue.pending.length} pendentes.
      </p>
      <details>
        <summary className="cursor-pointer">Ver horários e fotos pendentes</summary>
        <ul className="mt-2 max-h-48 overflow-y-auto">
          {queue.pending.map(item => (
            <li key={item.scheduledAt} className="break-words py-1">
              {new Date(item.scheduledAt).toLocaleString("pt-BR", { timeZone: timezone })} — {item.mediaName}
            </li>
          ))}
        </ul>
      </details>
      {queue.error && <p role="alert" className="text-destructive">Fila pausada. {queue.error}</p>}
      {Date.parse(nextSlot) > Date.now() + connectWindow && (
        <p>Próximo envio disponível em {new Date(Date.parse(nextSlot) - connectWindow).toLocaleString("pt-BR", { timeZone: timezone })}.</p>
      )}
      {!busy && (
        <div className="flex flex-wrap gap-2">
          {Date.parse(nextSlot) <= Date.now() + connectWindow && (
            <button type="button" className={button} onClick={() => void resumeQueue()}>Retomar fila salva</button>
          )}
          <button type="button" className={button} onClick={() => void removePending()}>Remover pendentes</button>
        </div>
      )}
    </section>
  );

  return (
    <section className="mt-6 space-y-4" aria-label="Stories">
      <section
        className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
        aria-labelledby="story-extension-heading"
      >
        <div>
          <h2 id="story-extension-heading" className="text-sm font-semibold">Mousefy Connect</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Versão {connectManifest.version} · Chrome, Edge, Brave, Opera, Opera GX e Vivaldi
          </p>
        </div>
        <a
          href={canExecute ? `/mousefy-connect/Mousefy-Connect-${connectManifest.version}.zip` : "/assinatura"}
          download={canExecute}
          onClick={requirePlan}
          onAuxClick={requirePlan}
          className={primary + " inline-flex min-h-10 items-center justify-center gap-2"}
        >
          <Download className="size-4" aria-hidden />
          Baixar extensão (.zip)
        </a>
      </section>
      <FirefoxPackage tool="connectFirefox" />
      {activeStep !== 3 && queuePanel}
      <div className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 ref={flowHeading} tabIndex={-1} className="scroll-mt-24 font-display text-xl font-semibold">
            {["Preparar Stories", "Editar Stories", "Revisar e agendar"][activeStep - 1]}
          </h2>
          {account && <span className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">@{account.username}</span>}
        </div>
        {(canEdit || !canExecute) && (
          <nav aria-label="Etapas dos Stories" className="grid grid-cols-3 gap-2">
            {["Conta e mídia", "Edição", "Horários"].map((label, index) => (
              <button
                key={label}
                type="button"
                aria-current={activeStep === index + 1 ? "step" : undefined}
                disabled={busy || connectBusy || (index > 0 && (!account || !media.length || media.length > selectionLimit))}
                onClick={() => goToStep(index + 1)}
                className={"flex min-h-12 flex-col items-center justify-center gap-1 rounded-lg border px-1 py-2 text-xs font-semibold transition-colors focus-visible:outline-2 disabled:opacity-50 sm:flex-row sm:gap-2 sm:text-sm " +
                  (activeStep === index + 1 ? "border-primary/60 bg-primary/10" : "border-border hover:bg-muted")}
              >
                <span className={"grid size-6 place-items-center rounded-full " + (activeStep === index + 1 ? "bg-primary text-primary-foreground" : "bg-muted")}>{index + 1}</span>
                {label}
              </button>
            ))}
          </nav>
        )}
        <p className="text-sm text-muted-foreground">
          {activeStep === 1
            ? account ? "Os arquivos disponíveis do Drive entram no lote automaticamente. Ajuste a ordem antes de continuar." : "Conecte a conta que vai publicar e escolha a pasta do Google Drive."
            : activeStep === 2 ? "Confira a prévia e personalize cada Story. Você também pode aplicar um link a todas as fotos."
            : "Confira a conta, os horários e como cada Story será publicado."}
        </p>
        {loadError && <p className="mt-3 text-sm text-amber-500">{loadError}</p>}
        {notice && (
          <p className="mt-3 text-sm text-brand-red" role="status">
            {notice}
          </p>
        )}
      </div>

      <div hidden={activeStep !== 1} className="space-y-4">
      {(canEdit || !canExecute) && (
        <section
          className="rounded-xl border border-border bg-card p-4"
          aria-labelledby="story-account-heading"
        >
          <h3 id="story-account-heading" className="text-sm font-semibold">Conta de publicação</h3>
          {account && (
            <div className="mt-2 flex items-center gap-2 text-sm font-medium">
              <Instagram className="size-4 text-brand-red" aria-hidden />
              Conectado como @{account.username}
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {!connectingToMeta && (
              <button
                type="button"
                className={primary}
                disabled={busy || connectBusy || openingMeta}
                onClick={() => void openStoryConnection()}
              >
                {openingMeta ? "Abrindo Business Suite…" : account ? "Trocar conta" : "Conectar para postar Stories"}
              </button>
            )}
            {connectingToMeta && (
              <>
                <p className="w-full pb-1 text-sm text-muted-foreground">
                  Entre ou troque de perfil na Meta. Quando o @ estiver na página inicial, você voltará à Mousefy automaticamente.
                </p>
                <button
                  type="button"
                  className={primary}
                  disabled={checkingMeta || openingMeta}
                  onClick={() => void confirmStoryConnection(true)}
                >
                  {checkingMeta ? "Confirmando…" : "Confirmar conta da Meta"}
                </button>
                <button type="button" className={button} disabled={openingMeta} onClick={() => void openStoryConnection()}>
                  Reabrir Business Suite
                </button>
              </>
            )}
            {!account && (
              <button type="button" className={button} onClick={canExecute ? onConnect : requirePlan}>
                Vincular Instagram à Mousefy
              </button>
            )}
          </div>
          {metaConnectionError && <p className="mt-2 text-sm text-brand-red" role="alert">{metaConnectionError}</p>}
        </section>
      )}
      {canEdit && account && (
        <div id="story-drive-library" className="space-y-2">
          <h3 className="font-semibold">Biblioteca do Google Drive</h3>
          <InstagramDriveLibrary
            key={`story-drive:${workspaceId}:${account.id}`}
            workspaceId={workspaceId}
            accountId={account.id}
            content="Stories"
            onLibraryChange={() => {
              setDriveRevision((n) => n + 1);
              onSaved();
            }}
          />
        </div>
      )}

      {canEdit && account && (
        <DriveStoryPicker
          key={`story-library:${workspaceId}:${account.id}`}
          workspaceId={workspaceId}
          accountId={account.id}
          revision={driveRevision}
          disabled={busy || connectBusy}
          onChoose={loadDriveMedia}
        />
      )}
      {canEdit && account && removedFromBatch && (
        <button
          type="button"
          className={button}
          disabled={busy || connectBusy}
          onClick={() => setDriveRevision((n) => n + 1)}
        >
          Restaurar lote na ordem do Drive
        </button>
      )}
      </div>
      {canEdit && !!media.length && (
        <fieldset disabled={busy || !account || !!loadError} className="min-w-0 space-y-4">
          {activeStep === 1 && (
            <div className="space-y-4 rounded-xl border border-border bg-card p-4">
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <ImagePlus className="size-4 text-brand-red" /> Ordem de publicação
              </h3>
              {media.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  {media.length} de {selectionLimit} Stories. Use as setas para mudar a ordem ou toque no arquivo para editar.
                </p>
              )}
              <div className="max-h-56 space-y-2 overflow-auto">
                {media.map((item, i) => (
                  <div
                    key={item.id}
                    className={`flex items-center gap-2 rounded-md border p-2 ${current?.id === item.id ? "border-primary/50 bg-primary/10" : "border-border"}`}
                  >
                    <button
                      className="min-w-0 flex-1 truncate text-left text-xs"
                      type="button"
                      onClick={() => media.length <= selectionLimit ? editStory(item.id) : setSelectedId(item.id)}
                      aria-pressed={current?.id === item.id}
                    >
                      {i + 1}. {item.file.name}
                    </button>
                    <button
                      className={button}
                      type="button"
                      disabled={i === 0}
                      aria-label={"Subir " + item.file.name}
                      onClick={() => moveMedia(i, -1)}
                    >
                      ↑
                    </button>
                    <button
                      className={button}
                      type="button"
                      disabled={i === media.length - 1}
                      aria-label={"Descer " + item.file.name}
                      onClick={() => moveMedia(i, 1)}
                    >
                      ↓
                    </button>
                    <button className={button} type="button" onClick={() => removeMedia(item)}>
                      Remover
                    </button>
                  </div>
                ))}
              </div>
              {media.length > selectionLimit && <p role="alert">Remova arquivos até chegar ao limite de {selectionLimit} Stories.</p>}
              <button type="button" className={primary + " flex min-h-11 w-full items-center justify-center gap-2"} disabled={media.length > selectionLimit} onClick={() => goToStep(2)}>
                Editar Stories <ArrowRight className="size-4" />
              </button>
            </div>
          )}
          {activeStep === 2 && (
          <div className="grid gap-4 lg:grid-cols-[minmax(280px,0.85fr)_minmax(0,1fr)]">
            <div className="order-first min-w-0 self-start rounded-xl border border-border bg-card p-3 sm:p-5 lg:sticky lg:top-4">
              <h3 className="mb-3 truncate text-center text-sm font-semibold" title={current?.file.name}>{current?.file.name}</h3>
              <StoryPreview
                source={current?.url}
                mime={current?.previewMime ?? current?.mime}
                stickers={currentLayout}
                onSelect={setStickerKind}
                onMove={(kind, next) => {
                  const item = currentLayout[kind];
                  if (current && item) setSticker(current.id, kind, { ...item, ...next });
                }}
              />
              {previewLoading && (
                <p role="status" className="mt-2 text-xs">
                  Carregando a mídia do Drive…
                </p>
              )}
              {previewError && (
                <p role="alert" className="mt-2 text-xs text-destructive">
                  {previewError}
                </p>
              )}
              <button
                type="button"
                className={button + " mt-2"}
                disabled={!current || previewLoading}
                onClick={() => {
                  if (current)
                    setMedia((previous) =>
                      previous.map((item) =>
                        item.id === current.id ? { ...item, url: "" } : item,
                      ),
                    );
                  setPreviewRetry((n) => n + 1);
                }}
              >
                Atualizar prévia
              </button>
              <p className="mt-3 text-center text-xs text-muted-foreground">
                {pilotWithLink ? "A Meta define a posição final da figurinha de link." : "Arraste as figurinhas na prévia para ajustar a posição."}
              </p>
              {current && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    className={button}
                    disabled={!previousStory}
                    onClick={() => {
                      if (previousStory) setSelectedId(previousStory);
                    }}
                  >
                    Anterior
                  </button>
                  <span>
                    Story {previewIndex + 1} de {previewSequence.length}
                  </span>
                  <button type="button" className={primary} onClick={advanceStory}>
                    {nextStory ? "Próximo" : "Próximo: horários"}
                  </button>
                </div>
              )}
            </div>
            <div className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
              <div className="space-y-3">
                <h3 className="flex items-center gap-2 font-semibold">
                  <Link2 className="size-4 text-brand-red" /> Personalizar Story
                </h3>
                <p className="text-xs text-muted-foreground">
                  {currentAllowsLink ? "Adicione o link da oferta e escolha o texto que aparecerá na foto." : "Para usar um link clicável, escolha uma foto JPG ou PNG na etapa anterior."}
                </p>
                <div
                  className="grid grid-cols-2 gap-1 rounded-lg bg-background p-1 sm:grid-cols-4"
                  role="group"
                  aria-label="Tipo de figurinha"
                >
                  {stickerKinds.map((kind) => {
                    const Icon = stickerIcons[kind];
                    return (
                      <button
                        type="button"
                        key={kind}
                        aria-pressed={kind === stickerKind}
                        disabled={!current}
                        className={
                          "flex items-center justify-center gap-1 rounded-md px-1 py-2 text-xs " +
                          (stickerKind === kind
                            ? "bg-primary/10 font-bold text-foreground"
                            : "text-muted-foreground")
                        }
                        onClick={() => setStickerKind(kind)}
                      >
                        <Icon className="size-3.5" /> {stickerLabels[kind]}
                        {currentLayout[kind]?.value.trim() ? " •" : ""}
                      </button>
                    );
                  })}
                </div>

                {stickerKind === "link" && currentAllowsLink && (
                  <>
                    <label className="block text-sm font-semibold">
                      Link deste Story
                      <input
                        type="text"
                        inputMode="url"
                        autoCapitalize="none"
                        spellCheck={false}
                        aria-invalid={!!currentLinkError}
                        className="field mt-1"
                        maxLength={2048}
                        placeholder="https://exemplo.com.br/oferta"
                        value={currentSticker.value}
                        onBlur={() => {
                          if (!current || !currentSticker.value.trim()) return;
                          try {
                            const normalized = normalizeStoryLink(currentSticker.value);
                            if (normalized !== currentSticker.value)
                              setSticker(current.id, "link", {
                                ...currentSticker,
                                value: normalized,
                              });
                          } catch {
                            // Keep the draft unchanged so the user can correct it.
                          }
                        }}
                        onChange={(event) => {
                          if (current)
                            setSticker(current.id, "link", {
                              ...currentSticker,
                              value: event.target.value,
                            });
                        }}
                      />
                    </label>
                    {currentLinkError && (
                      <p role="alert" className="text-xs text-amber-300">
                        {currentLinkError}
                      </p>
                    )}
                    {!!currentSticker.value.trim() && (
                      <label className="block text-sm">
                        Texto da figurinha (opcional)
                        <input
                          className="field mt-1"
                          maxLength={25}
                          placeholder="Saiba mais"
                          value={currentSticker.title ?? ""}
                          onChange={(event) => {
                            if (current)
                              setSticker(current.id, "link", {
                                ...currentSticker,
                                title: event.target.value,
                              });
                          }}
                        />
                      </label>
                    )}
                    <p className="text-xs text-muted-foreground">
                      {isMetaPilot ? "Para agendar pelo Connect, use somente o link e o público habitual." : "Para deixar o link clicável, finalize a figurinha no Business Suite."}
                    </p>
                  </>
                )}
                {stickerKind !== "link" && (
                  <>
                    <p className="text-sm text-muted-foreground">{stickerHelp[stickerKind]}</p>
                    <label className="block text-sm">
                      {stickerKind === "mention"
                        ? "Perfil para mencionar"
                        : stickerKind === "hashtag"
                          ? "Hashtag do Story"
                          : "Texto do Story"}
                      <input
                        type="text"
                        disabled={!current}
                        className="field mt-1"
                        maxLength={
                          stickerKind === "mention" ? 31 : stickerKind === "hashtag" ? 101 : 220
                        }
                        placeholder={
                          stickerKind === "mention"
                            ? "@perfil"
                            : stickerKind === "hashtag"
                              ? "#oferta"
                              : "Escreva aqui"
                        }
                        value={currentSticker.value}
                        onChange={(event) => {
                          if (current)
                            setSticker(current.id, stickerKind, {
                              ...currentSticker,
                              value: event.target.value,
                            });
                        }}
                      />
                    </label>
                  </>
                )}
                {current && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={button}
                      disabled={!current || !currentLayout[stickerKind]}
                      onClick={() => {
                        if (current) setSticker(current.id, stickerKind);
                      }}
                    >
                      Remover figurinha
                    </button>
                    <button
                      type="button"
                      className={button}
                      disabled={!currentSticker.value.trim() || media.length < 2}
                      onClick={() => {
                        setLayouts((previous) => {
                          const updated = { ...previous };
                          for (const item of media) {
                            if (
                              item.id === current?.id ||
                              (stickerKind === "link" && !isMousefyConnectPhoto(item.file.name))
                            )
                              continue;
                            const existing = updated[item.id]?.[stickerKind];
                            updated[item.id] = {
                              ...updated[item.id],
                              [stickerKind]: {
                                ...currentSticker,
                                x: existing?.x ?? currentSticker.x,
                                y: existing?.y ?? currentSticker.y,
                              },
                            };
                          }
                          return updated;
                        });
                        setNotice(
                          stickerKind === "link" ? "Link aplicado a todas as fotos." : stickerLabels[stickerKind] + " aplicado a todos os Stories do lote.",
                        );
                      }}
                    >
                      {stickerKind === "link"
                        ? "Usar este link em todas as fotos"
                        : "Usar esta figurinha em todos os Stories"}
                    </button>
                  </div>
                )}
              </div>
              <details>
                <summary className="cursor-pointer text-sm font-semibold">Público do Story</summary>
                <p className="mb-2 text-xs text-muted-foreground">
                  Use a mesma opção ao publicar pelo Instagram.
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {(["story", "close_friends"] as const).map((choice) => (
                    <button
                      key={choice}
                      type="button"
                      disabled={!current}
                      className={
                        button +
                        " flex-col items-start gap-1 text-left " +
                        (choice === currentAudience
                          ? " border-primary bg-primary/10 text-brand-red"
                          : "")
                      }
                      aria-pressed={choice === currentAudience}
                      onClick={() => {
                        if (current) setAudiences((all) => ({ ...all, [current.id]: choice }));
                      }}
                    >
                      <span className="font-semibold">
                        {choice === "story" ? "Seu Story" : "Amigos Próximos"}
                      </span>
                      <span className="text-muted-foreground">
                        {choice === "story"
                          ? "Público habitual da conta"
                          : "Apenas sua lista verde"}
                      </span>
                    </button>
                  ))}
                </div>
              </details>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={button} onClick={() => goToStep(1)}>Voltar aos arquivos</button>
                <button type="button" className={primary + " flex min-h-11 flex-1 items-center justify-center gap-2"} onClick={() => goToStep(3)}>
                  Revisar horários <ArrowRight className="size-4" />
                </button>
              </div>
            </div>
          </div>
          )}
          {activeStep === 3 && (
              <div className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
                <h3 className="flex items-center gap-2 font-semibold">
                  <CalendarDays className="size-4 text-brand-red" /> Dias e horários
                </h3>
                <div className="space-y-3 rounded-xl border border-border bg-card p-3 sm:p-4">
                  <fieldset className="space-y-2" disabled={busy}>
                    <legend className="text-sm font-semibold">Quando começa?</legend>
                    <div className="flex gap-2">
                      {(["today", "tomorrow"] as const).map((choice) => (
                        <button
                          key={choice}
                          type="button"
                          aria-pressed={startDay === choice}
                          className="filter-chip"
                          onClick={() => {
                            setStartDay(choice);
                          }}
                        >
                          {choice === "today" ? "Hoje" : "Amanhã"}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="block text-sm font-semibold">
                      Stories por dia
                      <select
                        className="field mt-1 flex items-center [&::picker-icon]:ms-auto"
                        value={storiesPerDay}
                        disabled={busy}
                        onChange={(event) => {
                          setDailyCount(Number(event.target.value));
                        }}
                      >
                        {Array.from(
                          { length: Math.min(storyBatchLimit, media.length || 1) },
                          (_, index) => (
                            <option key={index + 1} value={index + 1}>
                              {index + 1}
                            </option>
                          ),
                        )}
                      </select>
                    </label>
                    <label className="block text-sm font-semibold">
                      Horário diário
                      <input
                        className="field mt-1"
                        type="time"
                        value={dailyTime}
                        disabled={busy}
                        onChange={(event) => {
                          setDailyTime(event.target.value);
                        }}
                      />
                    </label>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {storiesPerDay === 1
                      ? "Um Story por dia, sempre no horário escolhido."
                      : `Intervalo de ${storyDailyIntervalMinutes} minutos entre Stories do mesmo dia.`}
                    {startDay === "today" && " Hoje, horários que já passaram serão pulados."}
                  </p>
                </div>
                <p className="text-xs text-muted-foreground">{timezone === "America/Sao_Paulo" ? "Horário de Brasília" : "Fuso " + timezone}</p>
                {batchIssue && (
                  <div role="alert" className="space-y-2 text-sm">
                    <p>{batchIssue.message}</p>
                    <button type="button" className={button} onClick={() => editStory(batchIssue.id, batchIssue.kind)}>Corrigir figurinha</button>
                  </div>
                )}
                {review?.problem && <p role="alert" className="text-sm text-destructive">{review.problem}</p>}
                {!!review?.rows.length && (
                  <section aria-label="Resumo do agendamento" className="min-w-0 space-y-3 border-t border-border pt-4">
                    <h4 className="font-semibold [overflow-wrap:anywhere]">
                      {media.length === 1 ? "1 Story" : media.length + " Stories"} para @{account?.username}
                    </h4>
                    <ol className="max-h-80 divide-y divide-border overflow-auto">
                      {review.rows.map((row, index) => (
                        <li key={row.id} className="flex items-center gap-3 py-3">
                          <div className="shrink-0 text-center tabular-nums">
                            <p className="text-lg font-semibold">{row.time}</p>
                            <p className="text-xs text-muted-foreground">{row.date.split("-").reverse().join("/")}</p>
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold" title={row.filename}>{index + 1}. {row.filename}</p>
                            <p className="text-xs text-muted-foreground">{row.mode}</p>
                            {row.url && <p className="truncate text-xs" title={row.url}>{row.url}</p>}
                          </div>
                          <button type="button" className={button} onClick={() => editStory(row.id)} aria-label={"Editar " + row.filename}>Editar</button>
                        </li>
                      ))}
                    </ol>
                    {pilotWithLink && <p className="text-xs text-muted-foreground">O Connect envia duas fotos por vez, até 2 MB cada. Horários além de 29 dias ficam na fila deste navegador. Abra esta tela para continuar os envios. A Meta define a posição final do link.</p>}
                    {assistedCount > 0 && <p className="text-sm text-amber-700 dark:text-amber-300">Os itens marcados com “Finalizar na Meta” precisam da sua confirmação lá para serem publicados.</p>}
                  </section>
                )}
                {queuePanel}
                <button type="button" className={button} onClick={() => goToStep(2)}>Voltar à edição</button>
                {!pilotWithLink && media.length === 1 && currentAllowsLink && currentLayout.link?.value.trim() ? (
                  <div className="space-y-2">
                    <p className="text-sm">
                      Confira @{account?.username} no Business Suite. Adicione a foto e a figurinha
                      nativa de link. Confirme a data e o horário no compositor da Meta.
                    </p>
                    {currentLayout.link.title && (
                      <p className="text-sm">Texto da figurinha: {currentLayout.link.title}</p>
                    )}
                    {review && !review.problem && (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          className={button}
                          onClick={() => void downloadPhotoForSuite()}
                        >
                          Baixar foto
                        </button>
                        <button
                          type="button"
                          className={button}
                          onClick={() =>
                            void navigator.clipboard
                              .writeText(normalizeStoryLink(currentLayout.link!.value))
                              .then(() => setNotice("Link da figurinha copiado."))
                              .catch(() => setNotice("Copie o link diretamente do editor."))
                          }
                        >
                          Copiar link
                        </button>
                        <a
                          className={primary}
                          href="https://business.facebook.com/latest/home"
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          Continuar no Business Suite
                        </a>
                      </div>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    className={primary + " min-h-12 w-full text-sm"}
                    onClick={() => void savePlan()}
                    disabled={
                      busy || !review || !!review.problem || alreadyConfirmed || media.length > selectionLimit || !!batchIssue || connectBusy
                    }
                  >
                    {busy ? "Agendando…" : alreadyConfirmed ? "Agendamento confirmado" : assistedCount === media.length ? "Salvar para finalizar na Meta" : assistedCount ? "Agendar e salvar itens manuais" : media.length === 1 ? "Agendar Story" : "Agendar " + media.length + " Stories"}
                  </button>
                )}
                {saveFeedback?.pilot && (!saveFeedback.success || busy || alreadyConfirmed) && (
                  <p
                    tabIndex={-1}
                    className="rounded-md border border-border p-3 text-sm"
                    role={saveFeedback.success ? "status" : "alert"}
                  >
                    {saveFeedback.text}
                  </p>
                )}
              </div>
          )}
        </fieldset>
      )}

      {saveFeedback && !saveFeedback.pilot && (
        <p
          ref={saveStatus}
          tabIndex={-1}
          className="rounded-md border border-border p-3 text-sm"
          role={saveFeedback.success ? "status" : "alert"}
        >
          {saveFeedback.text}
        </p>
      )}
      {saveFeedback?.requiresMeta && !media.length && (
        <div className="flex flex-wrap items-center gap-2">
          {pendingHandoff?.scope === agendaScope && (
            <button
              type="button"
              className={button}
              disabled={connectBusy || busy}
              onClick={() =>
                void deliverSavedProgram(pendingHandoff.programId, pendingHandoff.count)
              }
            >
              Tentar enviar à extensão novamente
            </button>
          )}
          <a
            className={primary}
            href="https://business.facebook.com/latest/home"
            target="_blank"
            rel="noopener noreferrer"
          >
            Abrir Meta Business Suite
          </a>
          <a className={button} href="#story-reminders">
            Acessar a mídia salva
          </a>
        </div>
      )}
      {canEdit && account && (
        <details
          open={!!batchNotice || undefined}
          className="rounded-lg border border-border bg-card p-4"
        >
          <summary className="cursor-pointer text-sm font-semibold">
            Ver programações anteriores
          </summary>
          <InstagramStoryPrograms
            key={`story-program:${workspaceId}:${account.id}`}
            workspaceId={workspaceId}
            accountId={account.id}
            username={account.username}
            timezone={timezone}
            workerActive={workerActive}
            editorOnly
            revision={programRevision}
            batchNotice={batchNotice?.accountId === account.id ? batchNotice : undefined}
            onEnabled={setEnabledPrograms}
            onChange={() => {
              void refresh();
              onSaved();
            }}
          />
        </details>
      )}
      <div className="space-y-3 rounded-lg border border-border bg-card p-5">
        <h3 className="font-semibold">Próximas publicações de Stories</h3>
        {isMetaPilot && activeConnectAgenda?.unavailable && (
          <p className="text-sm text-muted-foreground">
            Recarregue o Mousefy Connect neste navegador para ver os Stories agendados na Meta.
          </p>
        )}
        {automaticStories.length === 0 && connectStories.length === 0 &&
          (!isMetaPilot || (activeConnectAgenda && !activeConnectAgenda.unavailable)) && (
            <p className="text-sm text-muted-foreground">
              Nenhum Story agendado para publicação automática nesta conta.
            </p>
          )}
        {connectStories.map((story) => (
          <div key={story.scheduledAt} className="border-t border-border py-3 text-sm">
            <p className="break-all font-medium">{story.mediaName}</p>
            <p className="text-muted-foreground">
              {formatTime(story.scheduledAt)} · @{account?.username} · Agendado na Meta
            </p>
          </div>
        ))}
        {automaticStories.map((row) => {
          const label: Record<string, string> = {
            scheduled: "Agendado",
            processing: "Processando",
            published: "Publicado",
            failed: "Falhou",
            needs_review: "Revisão necessária",
          };
          return (
            <div key={row.id} className="border-t border-border py-3 text-sm">
              <p>
                {row.scheduled_at && formatTime(row.scheduled_at)} ·{" "}
                {label[row.status] ?? row.status}
              </p>
              <p className="text-muted-foreground">
                {instagramPublishFailureMessage(row.last_error_code) ?? row.last_error_message}
              </p>
            </div>
          );
        })}
      </div>
      <section className="space-y-3 rounded-lg border border-border bg-card p-5" aria-labelledby="stories-published">
        <h3 id="stories-published" className="font-semibold">Stories publicados</h3>
        {publishedStories.length === 0 && (
          <p className="text-sm text-muted-foreground">Nenhuma publicação confirmada nesta conta.</p>
        )}
        {publishedStories.map((story) => (
          <div key={story.id} className="border-t border-border py-3 text-sm">
            @{account?.username} · {formatTime(story.published_at!)} · Publicado no Instagram
          </div>
        ))}
      </section>
      {(!isMetaPilot || saveFeedback?.requiresMeta) && waitingForMeta.length > 0 && (
        <section
          id="story-reminders"
          aria-label="Stories aguardando confirmação na Meta"
          className="space-y-3 rounded-lg border border-border bg-card p-5"
        >
          <p className="text-xs text-muted-foreground">
            Confirme o agendamento no Business Suite e registre o resultado na extensão. A lista é
            atualizada automaticamente.
          </p>
          {waitingForMeta.map((row) => (
            <div
              key={row.id}
              className="flex flex-wrap items-center gap-2 border-t border-border py-3"
            >
              <div className="min-w-48 flex-1 text-sm">
                <p className="break-all font-medium">{row.filename}</p>
                <p className="text-xs text-muted-foreground">
                  {formatTime(row.scheduled_at)} ·{" "}
                  {accounts.find((item) => item.id === row.instagram_account_id)?.username ??
                    "Conta desconectada"}
                </p>
              </div>
              <span className="text-xs">Aguardando confirmação na Meta</span>
              <button type="button" className={button} onClick={() => void openReminder(row)}>
                Abrir foto ou vídeo e figurinhas
              </button>
            </div>
          ))}
        </section>
      )}

      {opened && (
        <div className="grid gap-4 rounded-lg border border-border bg-card p-5 sm:grid-cols-[250px_minmax(0,1fr)]">
          {opened.drive && !opened.preview ? (
            <StoryLinkPosition x={opened.row.sticker_x} y={opened.row.sticker_y} />
          ) : (
            <StoryPreview
              source={opened.preview ?? opened.url}
              mime={opened.previewMime ?? opened.row.mime_type}
              stickers={savedStickers}
            />
          )}
          <div className="space-y-3">
            <h3 className="font-semibold">Publicação no Instagram</h3>
            <p className="text-sm font-medium">
              {accounts.find((item) => item.id === opened.row.instagram_account_id)?.username ??
                "Conta desconectada"}
            </p>
            <p className="text-sm text-muted-foreground">
              Adicione a mídia no Instagram, copie as figurinhas e posicione cada uma como na
              prévia.
            </p>
            <p className="text-sm">
              Público: {opened.row.audience === "close_friends" ? "Amigos Próximos" : "Seu Story"}
            </p>
            {stickerKinds.map((kind) => {
              const item = savedStickers[kind];
              if (!item) return null;
              return (
                <div key={kind} className="rounded-md border border-border p-2 text-sm">
                  <p className="font-medium">{stickerLabels[kind]}</p>
                  <p className="break-all">{item.value}</p>
                  {kind === "link" && item.title && (
                    <p className="text-xs text-muted-foreground">Título: {item.title}</p>
                  )}
                  <button
                    type="button"
                    className={button + " mt-1"}
                    onClick={() => copySticker(kind)}
                  >
                    Copiar {stickerLabels[kind].toLowerCase()}
                  </button>
                </div>
              );
            })}
            <div className="flex flex-wrap gap-2">
              {opened.drive ? (
                <a className={button} href={opened.url} target="_blank" rel="noreferrer">
                  Abrir mídia no Google Drive
                </a>
              ) : (
                <button
                  type="button"
                  className={button}
                  onClick={() =>
                    void storyClient.storage
                      .from(mediaBucket)
                      .download(opened.row.source_path ?? opened.row.storage_path)
                      .then(({ data, error }) => {
                        if (error || !data) setNotice("Não foi possível baixar a mídia.");
                        else saveDownload(data, opened.row.filename);
                      })
                  }
                >
                  Baixar mídia
                </button>
              )}
              <a
                className={button}
                href="https://www.instagram.com/"
                target="_blank"
                rel="noreferrer"
              >
                Abrir Instagram
              </a>
              <button
                type="button"
                className={button}
                onClick={() => {
                  openedRequest.current++;
                  setOpened(null);
                }}
              >
                Fechar prévia
              </button>
            </div>
            {canEdit && opened.row.state === "pending" && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={primary}
                  disabled={busy || isPaused(opened.row)}
                  onClick={() => void resolveReminder(opened.row, "done")}
                >
                  Marcar como publicado
                </button>
                <button
                  type="button"
                  className={button}
                  disabled={busy}
                  onClick={() => void resolveReminder(opened.row, "cancelled")}
                >
                  Cancelar este Story
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
