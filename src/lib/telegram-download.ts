export const TELEGRAM_CATEGORIES = {
  photo: "Fotos",
  video: "Vídeos",
  gif: "GIFs e animações",
  audio: "Áudios",
  music: "Músicas",
  voice: "Mensagens de voz",
  document: "Documentos",
  sticker: "Stickers",
  other: "Outros arquivos",
} as const;
export type TelegramCategory = keyof typeof TELEGRAM_CATEGORIES;
export type TelegramConnection = { id: string; name: string; username?: string | null };
export type TelegramSource = {
  id: string;
  title: string;
  username?: string | null;
  kind: "group" | "channel";
  protected: boolean;
  messageCount?: number;
};
export type TelegramJob = {
  id: string;
  source_title: string;
  status: "queued" | "running" | "paused" | "completed" | "failed";
  discovery_done?: boolean;
  scanned: number;
  found: number;
  downloaded: number;
  skipped: number;
  failed: number;
  pending: number;
  bytes: number;
  active_bytes: number;
  current_file?: string | null;
  created_at: string;
  error?: string | null;
};
export type TelegramItem = {
  id: string;
  category: TelegramCategory;
  filename: string;
  status: string;
  bytes: number;
  error?: string | null;
};
export type TelegramForwardMedia = {
  id: number;
  category: TelegramCategory;
  filename: string;
  date: string;
  caption: string;
};
export type TelegramAutomation = {
  id: string;
  source_title: string;
  destination_title: string;
  rules: Record<string, string>;
  status: "active" | "paused" | "attention" | "stopped";
  copied: number;
  edited: number;
  skipped: number;
  error?: string | null;
};
export type TelegramResult = {
  automations?: TelegramAutomation[];
  automation?: TelegramAutomation;
  messages?: TelegramForwardMedia[];
  forwardStatus?: "sent" | "rejected" | "uncertain";
  count?: number;
  available?: boolean;
  connections?: TelegramConnection[];
  jobs?: TelegramJob[];
  login?: "code" | "password" | "connected";
  loginId?: string;
  sources?: TelegramSource[];
  nextCursor?: number | null;
  job?: TelegramJob;
  items?: TelegramItem[];
  url?: string;
};
