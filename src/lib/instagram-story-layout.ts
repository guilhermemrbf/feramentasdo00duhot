export const storyBatchLimit = 90;
export const connectStoryLimit = 100;
export const stickerKinds = ["link", "mention", "hashtag", "text"] as const;
export type StickerKind = (typeof stickerKinds)[number];
export type Position = { x: number; y: number };
export type StorySticker = Position & { value: string; title?: string };
export type StoryStickers = Partial<Record<StickerKind, StorySticker>>;
export type StoryAudience = "story" | "close_friends";

export const stickerLabels: Record<StickerKind, string> = {
  link: "Link",
  mention: "Menção",
  hashtag: "Hashtag",
  text: "Texto",
};

export const stickerPositions: Record<StickerKind, Position> = {
  link: { x: 50, y: 75 },
  mention: { x: 50, y: 63 },
  hashtag: { x: 50, y: 86 },
  text: { x: 50, y: 25 },
};

export function clampSticker({ x, y }: Position): Position {
  return {
    x: Math.min(85, Math.max(15, Math.round(x))),
    y: Math.min(90, Math.max(10, Math.round(y))),
  };
}

export function stickerText(kind: StickerKind, sticker: StorySticker) {
  if (kind === "link") return sticker.title?.trim() || "Saiba mais";
  const value = sticker.value.trim();
  if (kind === "mention") return "@" + value.replace(/^@/, "");
  if (kind === "hashtag") return "#" + value.replace(/^#/, "");
  return value;
}

/** Accept copied HTTPS links and unambiguous bare domains, without allowing unsafe schemes. */
export function normalizeStoryLink(input: string): string {
  const value = input.replace(/^[\s\u200B-\u200F\u2060\uFEFF]+|[\s\u200B-\u200F\u2060\uFEFF]+$/gu, "");
  const bareDomain = /^(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?(?::\d{1,5})?(?:[/?#]|$)/u;
  const candidate = bareDomain.test(value) ? "https://" + value : value;
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    throw new Error("Informe um link HTTPS completo (ex.: https://t.me/canal).");
  }
  if (!/^https:\/\/[^/\\?#\s]/i.test(candidate) || url.protocol !== "https:" || !url.hostname || url.username || url.password || url.href.length > 2048)
    throw new Error("Informe um link HTTPS válido.");
  return url.href;
}

export function validateStoryStickers(stickers: StoryStickers): StoryStickers {
  const validated: StoryStickers = {};
  for (const kind of stickerKinds) {
    const draft = stickers[kind];
    const value = draft?.value.trim();
    if (!draft || !value) continue;
    if (kind === "link") {
      validated.link = {
        ...clampSticker(draft),
        value: normalizeStoryLink(value),
        title: draft.title?.trim().slice(0, 60),
      };
      continue;
    }
    if (kind === "mention" && !/^@?[A-Za-z0-9._]{1,30}$/.test(value))
      throw new Error("Informe uma menção como @perfil.");
    if (kind === "hashtag" && !/^#?[\p{L}\p{N}_]{1,100}$/u.test(value))
      throw new Error("Informe uma hashtag sem espaços.");
    if (kind === "text" && value.length > 220) throw new Error("Use até 220 caracteres no texto.");
    validated[kind] = { ...clampSticker(draft), value: stickerText(kind, draft) };
  }
  return validated;
}

export function readStoryStickers(
  stored: unknown,
  legacy: {
    link_url: string | null;
    link_title: string | null;
    sticker_x: number;
    sticker_y: number;
  },
): StoryStickers {
  if (!stored || typeof stored !== "object") {
    return legacy.link_url
      ? {
          link: {
            value: legacy.link_url,
            title: legacy.link_title ?? undefined,
            x: legacy.sticker_x,
            y: legacy.sticker_y,
          },
        }
      : {};
  }
  const stickers: StoryStickers = {};
  for (const kind of stickerKinds) {
    const entry = (stored as Record<string, unknown>)[kind];
    if (!entry || typeof entry !== "object") continue;
    const { value, x, y, title } = entry as Partial<StorySticker>;
    if (
      typeof value !== "string" ||
      typeof x !== "number" ||
      typeof y !== "number" ||
      !Number.isFinite(x) ||
      !Number.isFinite(y)
    )
      continue;
    stickers[kind] = {
      ...clampSticker({ x, y }),
      value,
      title: typeof title === "string" ? title : undefined,
    };
  }
  return stickers;
}

export function buildStorySchedule<T>(
  items: readonly T[],
  firstDay: string,
  times: string,
  randomize: boolean,
  random = Math.random,
  firstDayAfter?: string,
  limit = storyBatchLimit,
): Array<{ media: T; date: string; time: string }> {
  if (!items.length || items.length > limit)
    throw new Error("Escolha entre 1 e " + limit + " Stories.");
  const first = new Date(firstDay + "T12:00:00Z");
  if (!Number.isFinite(first.getTime()) || first.toISOString().slice(0, 10) !== firstDay)
    throw new Error("Escolha uma data válida.");
  const slots = times
    .split(",")
    .map((time) => time.trim())
    .sort();
  if (slots.some((time) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)))
    throw new Error("Informe horários no formato 09:00, 18:00.");
  if (new Set(slots).size !== slots.length)
    throw new Error("Escolha horários diferentes para os Stories do mesmo dia.");
  const sequence = [...items];
  if (randomize) {
    for (let i = sequence.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [sequence[i], sequence[j]] = [sequence[j], sequence[i]];
    }
  }
  const firstDaySlots = firstDayAfter ? slots.filter((time) => time > firstDayAfter) : slots;
  return sequence.map((media, index) => {
    if (index < firstDaySlots.length) return { media, date: firstDay, time: firstDaySlots[index] };
    const remaining = index - firstDaySlots.length;
    const date = new Date(first);
    date.setUTCDate(date.getUTCDate() + 1 + Math.floor(remaining / slots.length));
    return { media, date: date.toISOString().slice(0, 10), time: slots[remaining % slots.length] };
  });
}

export function withStoryBatchLink(
  stickers: StoryStickers,
  url: string,
  title?: string,
): StoryStickers {
  const { link, ...other } = stickers;
  return url.trim()
    ? {
        ...other,
        link: { ...stickerPositions.link, ...link, value: url, title: title ?? link?.title },
      }
    : other;
}

export function buildDailyStorySchedule<T>(
  items: readonly T[],
  firstDay: string,
  start: string,
  end: string,
  shuffle: boolean,
  random = Math.random,
  firstDayAfter?: string,
) {
  const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!timePattern.test(start) || !timePattern.test(end) || start > end)
    throw new Error("Escolha um intervalo de horários válido.");

  const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const earliest = toMinutes(start);
  const latest = toMinutes(end);

  // Use the end of the window to decide if there is still a slot on the first day.
  return buildStorySchedule(items, firstDay, end, shuffle, random, firstDayAfter).map((entry) => {
    const minimum =
      entry.date === firstDay && firstDayAfter
        ? Math.max(earliest, toMinutes(firstDayAfter) + 1)
        : earliest;
    const minute = minimum + Math.floor(random() * (latest - minimum + 1));
    const hour = String(Math.floor(minute / 60)).padStart(2, "0");
    const remainder = String(minute % 60).padStart(2, "0");
    return { ...entry, time: hour + ":" + remainder };
  });
}

/** Each Story keeps its own validated layout; the Meta API does not publish interactive stickers. */
export function prepareStoryEditorItem(
  stickers: StoryStickers,
  audience: StoryAudience,
  forceAssisted = false,
) {
  const validated = validateStoryStickers(stickers);
  return {
    stickers: validated,
    audience,
    assisted: forceAssisted || audience === "close_friends" || Object.keys(validated).length > 0,
  };
}

export function storyScheduleOutcome(total: number, manualCount: number) {
  const automaticCount = total - manualCount;
  const primaryLabel =
    manualCount === 0
      ? "Agendar publicação automática"
      : automaticCount === 0
        ? "Salvar só lembretes"
        : "Agendar " +
          automaticCount +
          " automaticamente e salvar " +
          manualCount +
          " como lembrete";
  return { primaryLabel, automaticCount, manualCount };
}

export function defaultStorySelection(items: readonly { assetId: string; available?: boolean }[]) {
  return items.filter((item) => item.available !== false).map((item) => item.assetId);
}
export function adjacentStoryId(
  items: readonly { id: string }[],
  selectedId: string | undefined,
  delta: -1 | 1,
) {
  const index = Math.max(
    0,
    items.findIndex((item) => item.id === selectedId),
  );
  return items[index + delta]?.id ?? null;
}

export const storyDailyIntervalMinutes = 15;

/** Generate the whole batch from one daily start time, preserving its editing order. */
export function buildStoryFrequencySchedule<T>(
  items: readonly T[],
  firstDay: string,
  dailyCount: number,
  startTime: string,
  firstDayAfter?: string,
  withConnect = false,
) {
  if (!Number.isInteger(dailyCount) || dailyCount < 1 || dailyCount > storyBatchLimit)
    throw new Error("Escolha uma quantidade válida de Stories por dia.");
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime))
    throw new Error("Escolha um horário válido.");
  const start = Number(startTime.slice(0, 2)) * 60 + Number(startTime.slice(3));
  const slots = Array.from({ length: Math.min(dailyCount, items.length) }, (_, index) => {
    const minute = start + index * storyDailyIntervalMinutes;
    if (minute >= 1440)
      throw new Error("Escolha um horário mais cedo ou menos Stories por dia para não passar da meia-noite.");
    return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
  });
  if (firstDayAfter && !slots.some((time) => time > firstDayAfter))
    throw new Error("Os horários de hoje já passaram. Escolha um horário mais tarde ou Amanhã.");
  const plan = buildStorySchedule(
    items,
    firstDay,
    slots.join(","),
    false,
    Math.random,
    firstDayAfter,
    withConnect ? connectStoryLimit : storyBatchLimit,
  );
  if (withConnect && Date.parse(plan[plan.length - 1].date) - Date.parse(firstDay) >= 90 * 86_400_000)
    throw new Error("A programação pode ocupar até 90 dias. Aumente a quantidade de Stories por dia.");
  return plan;
}
