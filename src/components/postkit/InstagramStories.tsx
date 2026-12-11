import {
  instagramPublishFailureMessage,
  instagramScheduleError,
} from "@/lib/instagram-publish-feedback";
import { usePlanAccess, usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  InstagramStoryPrograms,
  StoryLinkPosition,
} from "@/components/postkit/InstagramStoryPrograms";
import { InstagramDriveLibrary } from "@/components/postkit/InstagramDriveLibrary";
import { MousefyConnectReceiptInput } from "@/components/postkit/MousefyConnectReceiptInput";
import { DriveStoryPicker } from "@/components/postkit/DriveStoryPicker";
import {
  previewDriveStoryEditor,
  scheduleDriveStoryEditor,
  type DriveStoryMedia,
} from "@/lib/api/instagram-story-editor.functions";
import { WorkspaceSelect } from "@/components/ui/workspace-select";
import {
  buildMousefyConnectBatch,
  buildMousefyConnectProgramBatch,
  isMousefyConnectPhoto,
  readMousefyConnectReceipt,
  type MousefyConnectReport,
} from "@/lib/mousefy-connect-export";
import { requestMousefyConnect } from "@/lib/mousefy-connect-extension";
import { supabase } from "@/integrations/supabase/client";
import { calendarDateInZone, zonedDateTimeToIso } from "@/lib/scheduling";
import type { InstagramStoryReminder as Reminder, PostkitDatabase } from "@/lib/postkit-database";
import {
  ArrowRight,
  Bell,
  CalendarDays,
  CaseSensitive,
  Hash,
  ImagePlus,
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

function escapeCalendar(text: string) {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n|\r/g, "\\n")
    .replace(/([,;])/g, "\\$1");
}

function calendarStamp(iso: string) {
  return new Date(iso)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
}

function exportCalendar(rows: Reminder[], accounts: Account[]) {
  const items = rows.filter(
    (row) => row.state === "pending" && Date.parse(row.scheduled_at) > Date.now(),
  );
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Mousefy//Stories//PT-BR",
    "CALSCALE:GREGORIAN",
  ];
  for (const row of items) {
    const account = accounts.find((item) => item.id === row.instagram_account_id);
    const title = "Publicar Story" + (account ? " em @" + account.username : "");
    lines.push(
      "BEGIN:VEVENT",
      "UID:" + row.id + "@00duhot",
      "DTSTAMP:" + calendarStamp(new Date().toISOString()),
      "DTSTART:" + calendarStamp(row.scheduled_at),
      "SUMMARY:" + escapeCalendar(title),
      "DESCRIPTION:" +
        escapeCalendar(
          row.filename + "\nAbra a aba Stories do Mousefy para preparar a publicação.",
        ),
      "BEGIN:VALARM",
      "TRIGGER:PT0M",
      "ACTION:DISPLAY",
      "DESCRIPTION:" + escapeCalendar(title),
      "END:VALARM",
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR", "");
  const encoder = new TextEncoder();
  const folded = lines.map((line) => {
    let part = "";
    let bytes = 0;
    const parts: string[] = [];
    for (const char of line) {
      const length = encoder.encode(char).length;
      if (bytes + length > 75) {
        parts.push(part);
        part = " ";
        bytes = 1;
      }
      part += char;
      bytes += length;
    }
    parts.push(part);
    return parts.join("\r\n");
  });
  saveDownload(
    new Blob([folded.join("\r\n")], { type: "text/calendar;charset=utf-8" }),
    "00duhot-stories.ics",
  );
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
    <div className="mx-auto w-full max-w-[330px] rounded-[2rem] border-[5px] border-white/15 bg-black p-1">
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
  const [accountId, setAccountId] = useState("");
  const account = accountId ? accounts.find((item) => item.id === accountId) : accounts[0];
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
  const [media, setMedia] = useState<Media[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [layouts, setLayouts] = useState<Record<string, StoryStickers>>({});
  const [audiences, setAudiences] = useState<Record<string, StoryAudience>>({});
  const [stickerKind, setStickerKind] = useState<StickerKind>("link");
  const [advancedStories, setAdvancedStories] = useState(false);
  const [pendingHandoff, setPendingHandoff] = useState<{
    scope: string;
    programId: string;
    count: number;
  }>();
  const [uploadProgress, setUploadProgress] = useState("");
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
  const [plan, setPlan] = useState<Planned[]>([]);
  const [planError, setPlanError] = useState("");
  const planDays = new Set(plan.map((item) => item.date)).size;
  const stickersHeading = useRef<HTMLHeadingElement>(null);
  const scheduleHeading = useRef<HTMLHeadingElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const agendaHeading = useRef<HTMLHeadingElement>(null);
  const [saved, setSaved] = useState<Reminder[]>([]);
  const [automatic, setAutomatic] = useState<
    {
      id: string;
      instagram_account_id: string;
      scheduled_at: string | null;
      status: string;
      last_error_code: string | null;
      last_error_message: string | null;
    }[]
  >([]);
  const [saveFeedback, setSaveFeedback] = useState<{ success: boolean; text: string }>();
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
  const [connectNotice, setConnectNotice] = useState<{ scope: string; text: string }>();
  const [loadError, setLoadError] = useState("");
  const [now, setNow] = useState(0);
  const [busy, setBusy] = useState(false);
  const handledProfile = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!profileAccount || handledProfile.current === profileAccount.request) return;
    handledProfile.current = profileAccount.request;
    if (busy || media.length) {
      setNotice("Finalize o lote de Stories que já está aberto antes de carregar outra ficha.");
      return;
    }
    setAccountId(profileAccount.id);
    setSuggestedLink(profileAccount.productUrl ?? "");

    setNotice("Conta da ficha selecionada. Adicione a mídia para preparar os Stories.");
  }, [profileAccount, busy, media.length]);
  const handledBatch = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (
      !batchNotice ||
      handledBatch.current === batchNotice.programId ||
      !accounts.some((a) => a.id === batchNotice.accountId)
    )
      return;
    if (busy || media.length) {
      setNotice("Finalize o lote aberto antes de acessar a notificação.");
      return;
    }
    handledBatch.current = batchNotice.programId;
    setAccountId(batchNotice.accountId);
    setNotice("Aviso de conclusão de lote. Confira as opções na programação abaixo.");
  }, [batchNotice, accounts, busy, media.length]);
  const [browserAlerts, setBrowserAlerts] = useState(false);
  const urls = useRef(new Set<string>());
  const notified = useRef(new Set<string>());
  const accountSaved = saved.filter(
    (row) => row.workspace_id === workspaceId && row.instagram_account_id === account?.id,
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
  const unreportedStories = accountSaved.filter((row) => !Object.hasOwn(reports, row.id));
  const connectStories = unreportedStories.filter(
    (row) =>
      !isPaused(row) &&
      row.audience === "story" &&
      (row.stickers == null
        ? !!row.link_url
        : typeof row.stickers === "object" &&
          Object.keys(row.stickers).length === 1 &&
          Object.hasOwn(row.stickers, "link")),
  );
  const pendingDue = unreportedStories.filter(
    (row) => row.state === "pending" && !isPaused(row) && Date.parse(row.scheduled_at) <= now,
  );
  const current = media.find((item) => item.id === selectedId) ?? media[0];
  const currentLayout = current ? (layouts[current.id] ?? {}) : {};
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
  const previewSequence = plan.length ? plan.map((entry) => entry.media) : media;
  const previewIndex = previewSequence.findIndex((entry) => entry.id === current?.id);
  const previousStory = adjacentStoryId(previewSequence, current?.id, -1);
  const nextStory = adjacentStoryId(previewSequence, current?.id, 1);
  function advanceStory() {
    if (nextStory) {
      setSelectedId(nextStory);
      return;
    }
    scheduleHeading.current?.focus();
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
        .select("id,instagram_account_id,scheduled_at,status,last_error_code,last_error_message")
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
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 15_000);
    const reload = window.setInterval(() => {
      void refresh();
    }, 60_000);
    return () => {
      window.clearInterval(timer);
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

  useEffect(() => {
    if (
      !browserAlerts ||
      typeof Notification === "undefined" ||
      Notification.permission !== "granted"
    )
      return;
    for (const row of pendingDue) {
      if (notified.current.has(row.id)) continue;
      try {
        new Notification("Story pronto no Mousefy", {
          body: "Abra a agenda para copiar o link e publicar no Instagram.",
          tag: row.id,
        });
        notified.current.add(row.id);
      } catch {
        setBrowserAlerts(false);
        break;
      }
    }
  }, [browserAlerts, pendingDue]);

  function loadDriveMedia(items: DriveStoryMedia[]) {
    if (busy || !account || media.length || !canEdit || !items.length) return;
    if (!advancedStories && items.some((item) => !isMousefyConnectPhoto(item.filename))) {
      setNotice("Use somente fotos JPG ou PNG para agendar com a figurinha de link.");
      return;
    }
    if (items.length > storyBatchLimit) {
      setNotice(
        "Selecione até " + storyBatchLimit + " Stories por lote. Nenhuma mídia foi descartada.",
      );
      return;
    }
    const additions: Media[] = items.map((item) => ({
      id: crypto.randomUUID(),
      assetId: item.assetId,
      file: new File([], item.filename, { type: item.mime }),
      url: "",
      mime: item.mime,
    }));
    setAccountId(account.id);
    setStickerKind("link");
    setMedia(additions);
    setSelectedId(additions[0].id);
    setLayouts(
      suggestedLink.trim()
        ? Object.fromEntries(
            additions.map((item) => [
              item.id,
              { link: { ...stickerPositions.link, value: suggestedLink } },
            ]),
          )
        : {},
    );
    setAudiences({});
    setPlan([]);
    editorRequest.current = undefined;
    setNotice(
      advancedStories
        ? "Mídia carregada. Edite o link e as figurinhas de cada Story e configure os horários."
        : "Arquivos carregados. Adicione o link clicável a cada Story.",
    );
    if (!advancedStories) requestAnimationFrame(() => stickersHeading.current?.focus());
  }

  function moveMedia(index: number, delta: number) {
    const next = [...media];
    const item = next[index];
    const target = next[index + delta];
    if (!item || !target) return;
    next[index] = target;
    next[index + delta] = item;
    setMedia(next);
    setPlan([]);
  }

  function removeMedia(item: Media) {
    URL.revokeObjectURL(item.url);
    urls.current.delete(item.url);
    setMedia((previous) => previous.filter((entry) => entry.id !== item.id));
    setPlan([]);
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
    );
  }

  function generatePlan() {
    setPlanError("");
    try {
      const nextPlan = buildPlan();
      setPlan(nextPlan);
      setSelectedId(nextPlan[0].media.id);
      setNotice("");
      requestAnimationFrame(() => reviewHeading.current?.focus());
    } catch (error) {
      setPlanError(error instanceof Error ? error.message : "Não foi possível montar a sequência.");
    }
  }

  const batchIssue = (() => {
    for (const item of media) {
      if (!advancedStories && !layouts[item.id]?.link?.value.trim())
        return {
          id: item.id,
          kind: "link" as const,
          message: item.file.name + ": adicione o link da figurinha.",
        };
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
  const needsManual = (item: Media) =>
    (audiences[item.id] ?? "story") !== "story" ||
    stickerKinds.some((kind) => layouts[item.id]?.[kind]?.value.trim());
  const scheduleOutcome = storyScheduleOutcome(
    plan.length,
    plan.filter(({ media }) => needsManual(media)).length,
  );
  const canRemoveStickers =
    scheduleOutcome.manualCount > 0 &&
    plan.every(({ media }) => (audiences[media.id] ?? "story") === "story");

  function announce(text: string) {
    setConnectNotice({ scope: receiptKey, text });
  }

  function exportMousefyConnect() {
    if (!connectPilot || !canEdit || !account || busy || loadError) return;
    try {
      const batch = buildMousefyConnectBatch(workspaceId, account, connectStories);
      saveDownload(
        new Blob([JSON.stringify(batch, null, 2)], { type: "application/json;charset=utf-8" }),
        "mousefy-connect-" + account.username + ".json",
      );
      announce("Lote exportado. Importe o JSON no Mousefy Connect e confirme os Stories na Meta.");
    } catch (error) {
      announce(error instanceof Error ? error.message : "Não foi possível exportar a agenda.");
    }
  }

  function saveConnectReceipts(rawReceipts: string[]) {
    if (!account) return 0;
    const next: Record<string, string> = JSON.parse(sessionStorage.getItem(receiptKey) ?? "{}");
    let saved = 0;
    let problem: unknown;
    for (const raw of rawReceipts) {
      try {
        const incoming = readMousefyConnectReceipt(
          raw,
          workspaceId,
          account,
          accountSaved.filter((row) => !isPaused(row)),
        );
        const receipt = JSON.parse(raw);
        for (const item of receipt.items) {
          const previous = next[item.id];
          let published = false;
          if (previous) {
            try {
              published =
                readMousefyConnectReceipt(previous, workspaceId, account, accountSaved)[item.id] ===
                "published-reported";
            } catch {
              // A stale receipt can be replaced by a valid current receipt.
            }
          }
          if (published) continue;
          if (incoming[item.id]) next[item.id] = JSON.stringify({ ...receipt, items: [item] });
        }
        saved++;
      } catch (error) {
        problem = error;
      }
    }
    if (!saved && problem) throw problem;
    sessionStorage.setItem(receiptKey, JSON.stringify(next));
    setConnectReceipts((current) => ({ ...current, [receiptKey]: next }));
    return saved;
  }

  async function syncMousefyConnect(kind: "deliver" | "receipts") {
    if (
      !connectPilot ||
      !canEdit ||
      !account ||
      !user ||
      busy ||
      loadError ||
      connectRequest.current
    )
      return;
    connectRequest.current = true;
    setConnectBusy(true);
    try {
      if (kind === "deliver") {
        const batch = buildMousefyConnectBatch(workspaceId, account, connectStories);
        await requestMousefyConnect({ kind, actorId: user.id, batch });
        announce("Lote enviado à extensão. Confira a conta e programe o Story no Business Suite.");
      } else {
        const receipts = await requestMousefyConnect<unknown[]>({
          kind,
          actorId: user.id,
          workspaceId,
          accountId: account.id,
          username: account.username,
        });
        if (latestAgenda.current !== agendaScope) return;
        const imported = saveConnectReceipts(receipts.map((receipt) => JSON.stringify(receipt)));
        announce(
          imported
            ? imported + " confirmação(ões) do operador encontradas para @" + account.username + "."
            : "A extensão ainda não tem confirmações para esta conta.",
        );
      }
    } catch (error) {
      announce(
        error instanceof Error ? error.message : "Não foi possível comunicar com a extensão.",
      );
    } finally {
      connectRequest.current = false;
      setConnectBusy(false);
    }
  }

  async function importMousefyConnectReceipt(file: File) {
    if (!connectPilot || !canEdit || !account || loadError) return;
    try {
      if (file.size > 500_000) throw new Error("O comprovante é grande demais.");
      const raw = await file.text();
      if (latestAgenda.current !== agendaScope) return;
      saveConnectReceipts([raw]);
      announce("Retorno da Mousefy Connect registrado nesta aba.");
    } catch (error) {
      announce(
        error instanceof SyntaxError
          ? "Use o arquivo JSON exportado pela Mousefy Connect."
          : error instanceof Error
            ? error.message
            : "Não foi possível registrar o retorno.",
      );
    }
  }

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
        data ?? [],
      );
      await requestMousefyConnect({ kind: "deliver", actorId: user.id, batch });
      if (latestAgenda.current !== agendaScope) return;
      setPendingHandoff(undefined);
      setSaveFeedback({
        success: true,
        text: "Lote enviado ao Mousefy Connect. No Business Suite, selecione a mídia, adicione a figurinha de link e confirme o agendamento.",
      });
    } catch (error) {
      if (latestAgenda.current !== agendaScope) return;
      setPendingHandoff({ scope: agendaScope, programId, count });
      setSaveFeedback({
        success: false,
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

  async function savePlan(mode: "automatic" | "reminder", guided = false) {
    if (!requirePlan() || !canEdit || !account || invalidBatchLink || saveLock.current) return;
    saveLock.current = true;
    setBusy(true);
    setSaveFeedback(undefined);
    setNotice("");
    try {
      const draft = guided ? buildPlan() : plan;
      if (!draft.length) return;
      const items = draft.map(({ media: item, date, time }) => ({
        assetId: item.assetId,
        scheduledAt: zonedDateTimeToIso(date, time, timezone),
        stickers: prepareStoryEditorItem(layouts[item.id] ?? {}, audiences[item.id] ?? "story")
          .stickers,
        audience: audiences[item.id] ?? "story",
      }));
      if (
        items.some(
          (row, i) =>
            Date.parse(row.scheduledAt) <= Date.now() ||
            (i > 0 && row.scheduledAt <= items[i - 1].scheduledAt),
        )
      )
        throw Error("Os horários precisam estar no futuro e em ordem crescente.");
      if (guided)
        buildMousefyConnectBatch(
          workspaceId,
          account,
          draft.map(({ media: item }, index) => ({
            id: item.id,
            workspace_id: workspaceId,
            instagram_account_id: account.id,
            filename: item.file.name,
            scheduled_at: items[index].scheduledAt,
            state: "pending",
            audience: "story",
            stickers: items[index].stickers,
            link_url: null,
            link_title: null,
            sticker_x: 50,
            sticker_y: 75,
          })),
        );
      const fingerprint = JSON.stringify({ items, mode, accountId: account.id });
      if (editorRequest.current?.fingerprint !== fingerprint)
        editorRequest.current = { id: crypto.randomUUID(), fingerprint };
      const programId = editorRequest.current.id;
      const result = await scheduleDriveStoryEditor({
        data: {
          workspaceId,
          accountId: account.id,
          programId,
          items,
          forceAssisted: mode === "reminder",
        },
      });
      if (latestAgenda.current !== agendaScope) return;
      editorRequest.current = undefined;
      setMedia([]);
      setLayouts({});
      setAudiences({});
      setSuggestedLink("");
      setPlan([]);
      setSelectedId("");
      setProgramRevision((n) => n + 1);
      onSaved();
      if (guided) {
        setSaveFeedback({
          success: true,
          text: "Lote salvo. Finalize o agendamento com a figurinha de link no Meta Business Suite.",
        });
        if (connectPilot && user) await deliverSavedProgram(programId, draft.length);
        void refresh();
        requestAnimationFrame(() => saveStatus.current?.focus());
        return;
      }
      await refresh();
      const { automaticCount, manualCount } = storyScheduleOutcome(result.count, result.assisted);
      const feedback = [];
      if (automaticCount)
        feedback.push(
          automaticCount === 1
            ? "1 Story entrou na fila de publicação automática."
            : automaticCount + " Stories entraram na fila de publicação automática.",
        );
      if (manualCount)
        feedback.push(
          manualCount === 1
            ? "1 lembrete salvo. A publicação desse Story precisa ser concluída no Instagram ou na Meta."
            : manualCount +
                " lembretes salvos. Esses Stories precisam ser publicados pelo Instagram ou pela Meta.",
        );
      setSaveFeedback({ success: true, text: feedback.join(" ") });
      requestAnimationFrame(() => agendaHeading.current?.focus());
    } catch (error) {
      setSaveFeedback({
        success: false,
        text: error instanceof Error ? error.message : instagramScheduleError(error, "Story"),
      });
    } finally {
      saveLock.current = false;
      setUploadProgress("");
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
          ? "Não foi possível atualizar o lembrete."
          : data?.length
            ? "Agenda atualizada."
            : "Este lembrete já foi atualizado.",
      );
      await refresh();
      setOpened(null);
    } catch {
      setNotice("Não foi possível confirmar a atualização. Confira a agenda.");
    } finally {
      setBusy(false);
    }
  }

  async function enableAlerts() {
    if (!requirePlan()) return;
    if (typeof Notification === "undefined") {
      setNotice(
        "Este navegador não oferece avisos nesta página. Use a exportação para o calendário.",
      );
      return;
    }
    try {
      const allowed = (await Notification.requestPermission()) === "granted";
      setBrowserAlerts(allowed);
      setNotice(
        allowed
          ? "Avisos ativos enquanto o Mousefy estiver aberto."
          : "O navegador não autorizou os avisos. Use a exportação para o calendário.",
      );
    } catch {
      setNotice("Use a exportação para receber lembretes no calendário.");
    }
  }

  return (
    <section className="mt-6 space-y-4" aria-label="Stories">
      <div className="rounded-lg border border-border bg-card p-5">
        <h2 className="font-display text-lg font-semibold">Preparar e agendar Stories</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {advancedStories
            ? "Conecte uma pasta do Google Drive para programar Stories para esta conta."
            : "Importe fotos do Drive, adicione a figurinha de link e finalize o agendamento na Meta."}
        </p>
        {canEdit && (
          <button
            type="button"
            className={button + " mt-3"}
            disabled={busy || !!media.length}
            onClick={() => setAdvancedStories((value) => !value)}
          >
            {advancedStories ? "Voltar para Stories com link" : "Outras opções de Stories"}
          </button>
        )}
        {advancedStories && (
          <div className="mt-3 flex gap-3 rounded-lg border border-fuchsia-500/25 bg-fuchsia-500/5 p-3">
            <Bell className="mt-0.5 size-4 shrink-0 text-fuchsia-300" />
            <div>
              <p className="text-sm font-semibold text-fuchsia-200">
                Escolha publicação automática ou lembrete
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                Fotos e vídeos compatíveis podem ser publicados automaticamente. Para figurinhas ou
                Amigos Próximos, use um lembrete e finalize no Instagram.
              </p>
            </div>
          </div>
        )}
        {pendingDue.length > 0 && (
          <p className="mt-3 rounded-md bg-primary/10 p-3 text-sm" role="status">
            {pendingDue.length === 1
              ? "1 Story está no horário de postar."
              : `${pendingDue.length} Stories estão no horário de postar.`}
          </p>
        )}
        {loadError && <p className="mt-3 text-sm text-amber-500">{loadError}</p>}
        {notice && (
          <p className="mt-3 text-sm text-brand-red" role="status">
            {notice}
          </p>
        )}
        {!!accounts.length && (
          <button type="button" className={primary + " mt-3"} onClick={onConnect}>
            Conectar outra conta para Stories
          </button>
        )}
        {!accounts.length && (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <p className="text-sm text-muted-foreground">
              Conecte uma conta para escolher onde vai publicar.
            </p>
            <button type="button" className={primary} onClick={onConnect}>
              Conectar conta
            </button>
          </div>
        )}
      </div>

      {canEdit && !!accounts.length && (
        <div className="rounded-xl border border-border bg-card px-4 py-3">
          <label className="block max-w-md text-sm font-semibold">
            Em qual conta você vai publicar?
            <WorkspaceSelect
              label="Em qual conta você vai publicar?"
              className="mt-1"
              value={account?.id ?? ""}
              placeholder="Selecione uma conta conectada"
              options={accounts.map((item) => ({ value: item.id, label: `@${item.username}` }))}
              disabled={busy || !!media.length}
              onValueChange={(value) => {
                setAccountId(value);
                setSaveFeedback(undefined);
                setSuggestedLink("");

                setPlan([]);
              }}
            />
          </label>
          <p className="mt-2 text-xs text-muted-foreground">
            A pasta do Google Drive e a programação abaixo pertencem à conta selecionada.
          </p>
        </div>
      )}
      {canEdit && account && (
        <div id="story-drive-library" className="space-y-2">
          {!advancedStories && <h3 className="font-semibold">1. Importar do Google Drive</h3>}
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
        <details
          open={advancedStories || !!batchNotice}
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
      {canEdit && account && (
        <DriveStoryPicker
          photosOnly={!advancedStories}
          key={`story-library:${workspaceId}:${account.id}`}
          workspaceId={workspaceId}
          accountId={account.id}
          revision={driveRevision}
          disabled={busy || !!media.length}
          onChoose={loadDriveMedia}
        />
      )}
      {canEdit && !!media.length && (
        <fieldset disabled={busy || !account || !!loadError} className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-[minmax(280px,0.85fr)_minmax(0,1fr)]">
            <div className="space-y-4 rounded-lg border border-border bg-card p-5 lg:col-start-2 lg:row-start-1">
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <ImagePlus className="size-4 text-sky-300" />{" "}
                {advancedStories ? "1. Fotos e vídeos do lote" : "Arquivos selecionados"}
              </h3>
              {media.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  {media.length} de {storyBatchLimit} Stories. Clique no arquivo para editar. Use as
                  setas para mudar a ordem.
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
                      onClick={() => setSelectedId(item.id)}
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
              {!!media.length && (
                <button
                  type="button"
                  className={button}
                  onClick={() => stickersHeading.current?.focus()}
                >
                  Ir para as figurinhas <ArrowRight className="size-3.5" />
                </button>
              )}
            </div>
            <div className="order-first self-start rounded-lg border border-border bg-card p-5 lg:sticky lg:top-4 lg:col-start-1 lg:row-start-1 lg:row-end-3">
              <h3 className="mb-3 text-center text-sm font-semibold">Prévia no celular</h3>
              <StoryPreview
                source={current?.url}
                mime={current?.previewMime ?? current?.mime}
                stickers={currentLayout}
                onSelect={advancedStories ? setStickerKind : () => setStickerKind("link")}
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
                Arraste cada figurinha na prévia para definir a posição.
              </p>
              {current && (
                <div className="mt-3 flex items-center justify-between gap-2 text-xs">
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
            <div className="space-y-4 rounded-lg border border-border bg-card p-5 lg:col-start-2 lg:row-start-2">
              <div className="space-y-3 rounded-xl border border-fuchsia-500/25 bg-fuchsia-500/5 p-4">
                <h3
                  ref={stickersHeading}
                  tabIndex={-1}
                  className="flex scroll-mt-6 items-center gap-2 text-sm font-semibold"
                >
                  <Link2 className="size-4 text-fuchsia-300" />{" "}
                  {advancedStories ? "2. Link e figurinhas" : "2. Editar e adicionar o link"}
                </h3>
                <p className="text-xs text-muted-foreground">
                  Selecione o Story na lista para editar o link e a posição da figurinha.
                </p>
                {advancedStories && (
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
                              ? "bg-fuchsia-500/15 font-bold text-fuchsia-200"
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
                )}
                {stickerKind === "link" && (
                  <>
                    <label className="block text-sm font-semibold">
                      {advancedStories ? "Link deste Story" : "Link obrigatório deste Story"}
                      <input
                        aria-required={!advancedStories}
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
                          maxLength={advancedStories ? 60 : 25}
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
                      Adicione a figurinha nativa de Link no Business Suite para as pessoas poderem
                      tocar nela.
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
                            if (item.id === current?.id) continue;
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
                          stickerLabels[stickerKind] + " aplicado a todos os Stories do lote.",
                        );
                      }}
                    >
                      {advancedStories
                        ? "Usar esta figurinha em todos"
                        : "Usar este link em todos os Stories"}
                    </button>
                  </div>
                )}
              </div>
              {advancedStories && (
                <div>
                  <h3 className="text-sm font-semibold">Quem vai ver este Story?</h3>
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
                </div>
              )}
              {advancedStories && !!media.length && (
                <button
                  type="button"
                  className={button}
                  onClick={() => scheduleHeading.current?.focus()}
                >
                  Ir para dias e horários <ArrowRight className="size-3.5" />
                </button>
              )}
              <div className="space-y-3 rounded-xl border border-border p-4">
                <h3
                  ref={scheduleHeading}
                  tabIndex={-1}
                  className="flex scroll-mt-6 items-center gap-2 text-sm font-semibold"
                >
                  <CalendarDays className="size-4 text-brand-red" />{" "}
                  {advancedStories ? "3. Frequência do lote" : "3. Agendar na Meta"}
                </h3>
                <p className="text-xs text-muted-foreground">
                  Escolha quantos Stories entram por dia. A Mousefy distribui o lote em dias
                  seguidos.
                </p>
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
                            setPlan([]);
                            setPlanError("");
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
                        className="field mt-1"
                        value={storiesPerDay}
                        disabled={busy}
                        onChange={(event) => {
                          setDailyCount(Number(event.target.value));
                          setPlan([]);
                          setPlanError("");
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
                          setPlan([]);
                          setPlanError("");
                        }}
                      />
                    </label>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    A sequência segue a ordem do lote. Se houver mais de um Story por dia, os
                    seguintes serão agendados a cada {storyDailyIntervalMinutes} minutos a partir do
                    horário escolhido. Se começar hoje, somente os horários ainda disponíveis serão
                    usados.
                  </p>
                </div>
                <p className="text-xs text-muted-foreground">Fuso do agendamento: {timezone}.</p>
                {planError && (
                  <p role="alert" className="text-sm text-amber-300">
                    {planError}
                  </p>
                )}
                {!advancedStories && batchIssue && (
                  <p className="text-sm text-amber-300">{batchIssue.message}</p>
                )}
                {!advancedStories && (
                  <p className="text-xs text-muted-foreground">
                    Depois de salvar, confirme os horários e adicione a figurinha de link no Meta
                    Business Suite.
                  </p>
                )}
                <button
                  type="button"
                  className={primary}
                  onClick={advancedStories ? generatePlan : () => void savePlan("reminder", true)}
                  disabled={!media.length || (!advancedStories && (!!batchIssue || connectBusy))}
                >
                  {advancedStories
                    ? "Ver a agenda antes de salvar"
                    : busy
                      ? "Preparando…"
                      : "Preparar agendamento na Meta"}
                </button>
              </div>
            </div>
          </div>
          {advancedStories && plan.length > 0 && (
            <div className="space-y-3 rounded-lg border border-border bg-card p-5">
              <h3 ref={reviewHeading} tabIndex={-1} className="scroll-mt-6 font-semibold">
                4. Confira a agenda de @{account?.username}
              </h3>
              <p className="text-xs text-muted-foreground">
                {plan.length === 1 ? "1 Story" : plan.length + " Stories"} em{" "}
                {planDays === 1 ? "1 dia" : planDays + " dias"} · Fuso: {timezone}.
              </p>
              <ol className="divide-y divide-border">
                {plan.map((item, i) => (
                  <li
                    key={item.media.id}
                    className="grid items-center gap-2 py-2 sm:grid-cols-[minmax(0,1fr)_auto]"
                  >
                    <button
                      type="button"
                      className="truncate text-left text-sm hover:underline"
                      onClick={() => {
                        setSelectedId(item.media.id);
                        stickersHeading.current?.focus();
                      }}
                    >
                      {i + 1}. {item.media.file.name}
                    </button>
                    <span className="text-sm tabular-nums text-muted-foreground">
                      {item.date.split("-").reverse().join("/")} às {item.time} ·{" "}
                      {needsManual(item.media) ? "Publicação manual" : "Publicação automática"}
                    </span>
                  </li>
                ))}
              </ol>
              {batchIssue && (
                <div className="flex flex-wrap items-center gap-2">
                  <p role="alert" className="text-sm text-amber-300">
                    {batchIssue.message}
                  </p>
                  <button
                    type="button"
                    className={button}
                    onClick={() => {
                      setSelectedId(batchIssue.id);
                      setStickerKind(batchIssue.kind);
                      stickersHeading.current?.focus();
                    }}
                  >
                    Corrigir Story
                  </button>
                </div>
              )}
              {scheduleOutcome.manualCount > 0 && (
                <div className="space-y-2 rounded-md border border-border p-3 text-sm">
                  <p className="font-semibold">
                    Figurinhas e Amigos Próximos exigem publicação manual
                  </p>
                  <p className="text-muted-foreground">
                    A Meta permite que a Mousefy publique Stories comuns automaticamente. Para
                    manter a figurinha de link, programe o Story no Meta Business Suite. O lembrete
                    apenas avisa no horário.
                  </p>
                  <a
                    className="inline-block underline"
                    href="https://business.facebook.com/latest/home"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Abrir Meta Business Suite
                  </a>
                  {canRemoveStickers && (
                    <button
                      type="button"
                      className={button}
                      disabled={busy || !canEdit}
                      onClick={() => setLayouts({})}
                    >
                      Remover figurinhas do lote para publicar automaticamente
                    </button>
                  )}
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={primary}
                  disabled={busy || !canEdit || !!invalidBatchLink}
                  onClick={() =>
                    void savePlan(scheduleOutcome.automaticCount ? "automatic" : "reminder")
                  }
                >
                  {busy ? uploadProgress || "Salvando…" : scheduleOutcome.primaryLabel}
                </button>
                {scheduleOutcome.automaticCount > 0 && (
                  <button
                    type="button"
                    className={button}
                    disabled={busy || !canEdit || !!invalidBatchLink}
                    onClick={() => void savePlan("reminder")}
                  >
                    Agendar lembretes
                  </button>
                )}
              </div>
            </div>
          )}
        </fieldset>
      )}

      {saveFeedback && (
        <p
          ref={saveStatus}
          tabIndex={-1}
          className="rounded-md border border-border p-3 text-sm"
          role={saveFeedback.success ? "status" : "alert"}
        >
          {saveFeedback.text}
        </p>
      )}
      {!advancedStories && saveFeedback && !media.length && (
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
      <div className="space-y-3 rounded-lg border border-border bg-card p-5">
        <h3 className="font-semibold">Publicação automática</h3>
        {automatic.filter((row) => row.instagram_account_id === account?.id).length === 0 && (
          <p className="text-sm text-muted-foreground">
            Nenhum Story agendado para publicação automática nesta conta.
          </p>
        )}
        {automatic
          .filter((row) => row.instagram_account_id === account?.id)
          .map((row) => {
            const label: Record<string, string> = {
              scheduled: "Agendado",
              processing: "Processando",
              published: "Publicado",
              failed: "Falhou",
              needs_review: "Revisão necessária",
              cancelled: "Cancelado",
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
      <div className="space-y-3 rounded-lg border border-border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3
            id="story-reminders"
            ref={agendaHeading}
            tabIndex={-1}
            className="scroll-mt-6 font-semibold"
          >
            Seus lembretes de Stories
          </h3>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={button}
              disabled={browserAlerts}
              onClick={() => void enableAlerts()}
            >
              {browserAlerts ? "Avisos no navegador ativos" : "Ativar avisos no navegador"}
            </button>
            <button
              type="button"
              className={button}
              disabled={
                !unreportedStories.some(
                  (row) =>
                    row.state === "pending" &&
                    !row.story_schedule_id &&
                    Date.parse(row.scheduled_at) > now,
                )
              }
              onClick={() =>
                exportCalendar(
                  unreportedStories.filter((row) => !row.story_schedule_id),
                  accounts,
                )
              }
            >
              Baixar para meu calendário
            </button>
            {connectPilot && account && (
              <>
                <button
                  type="button"
                  className={button}
                  disabled={
                    !canEdit ||
                    !account ||
                    busy ||
                    !!loadError ||
                    !connectStories.some(
                      (row) => row.state === "pending" && Date.parse(row.scheduled_at) > now,
                    )
                  }
                  onClick={exportMousefyConnect}
                >
                  Exportar para Mousefy Connect
                </button>
                <button
                  type="button"
                  className={primary}
                  disabled={
                    !canEdit ||
                    busy ||
                    connectBusy ||
                    !!loadError ||
                    !connectStories.some(
                      (row) => row.state === "pending" && Date.parse(row.scheduled_at) > now,
                    )
                  }
                  onClick={() => void syncMousefyConnect("deliver")}
                >
                  Enviar lote à extensão
                </button>
                <button
                  type="button"
                  className={button}
                  disabled={!canEdit || busy || connectBusy || !!loadError || !accountSaved.length}
                  onClick={() => void syncMousefyConnect("receipts")}
                >
                  Buscar confirmações da extensão
                </button>
                {canEdit && account && (
                  <MousefyConnectReceiptInput
                    className={button}
                    disabled={busy || !!loadError || !accountSaved.length}
                    onImport={importMousefyConnectReceipt}
                  />
                )}
              </>
            )}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Os avisos do navegador funcionam com o site aberto. Importe o arquivo no seu calendário
          para receber avisos dos lembretes avulsos com o site fechado.
        </p>
        {connectPilot && canEdit && account && (
          <p className="text-xs text-muted-foreground">
            Mousefy Connect · Piloto para @{account.username}. Envie os lembretes futuros com link à
            extensão, programe no Business Suite e busque as confirmações nesta aba.{" "}
            <a className="underline" href="/mousefy-connect/Mousefy-Connect-0.3.0.zip" download>
              Baixar extensão para Chrome
            </a>
          </p>
        )}
        {connectPilot && connectNotice?.scope === receiptKey && (
          <p role="status" className="text-xs text-muted-foreground">
            {connectNotice.text}
          </p>
        )}
        {!accountSaved.length && (
          <p className="text-sm text-muted-foreground">
            Os Stories aparecem aqui quando você salva os lembretes.
          </p>
        )}
        {accountSaved.map((row) => (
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
            <span className="text-xs">
              {row.state === "done"
                ? "Marcado como publicado"
                : row.state === "cancelled"
                  ? "Cancelado"
                  : reports[row.id] === "published-reported"
                    ? "Publicação informada pelo operador"
                    : reports[row.id] === "scheduled-reported"
                      ? "Agendamento na Meta informado pelo operador"
                      : isPaused(row)
                        ? "Pausado"
                        : Date.parse(row.scheduled_at) <= now
                          ? "Aguardando publicação manual"
                          : "Lembrete agendado"}
            </span>
            <button type="button" className={button} onClick={() => void openReminder(row)}>
              Abrir foto ou vídeo e figurinhas
            </button>
          </div>
        ))}
      </div>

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
                  Cancelar lembrete
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
