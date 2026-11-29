import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requirePlatformAccess } from "@/integrations/supabase/platform-middleware";
import {
  TELEGRAM_CATEGORIES,
  type TelegramCategory,
  type TelegramResult,
} from "@/lib/telegram-download";

const id = z.string().uuid();
const cursor = z.number().int().nonnegative().max(2_147_483_647).optional();
const keys = Object.keys(TELEGRAM_CATEGORIES) as [TelegramCategory, ...TelegramCategory[]];
const peer = z.string().regex(/^-\d{1,19}$/);
const link = z.string().trim().min(1).max(2048).url().startsWith("https://");
const command = z.discriminatedUnion("action", [
  z.object({ action: z.literal("overview") }),
  z.object({ action: z.literal("begin_login"), phone: z.string().regex(/^\+[1-9]\d{7,14}$/) }),
  z.object({ action: z.literal("verify_login"), loginId: id, code: z.string().regex(/^\d{4,8}$/) }),
  z.object({
    action: z.literal("verify_password"),
    loginId: id,
    password: z.string().min(1).max(256),
  }),
  z.object({ action: z.literal("disconnect"), connectionId: id }),
  z.object({ action: z.literal("sources"), connectionId: id, cursor }),
  z.object({
    action: z.literal("create"),
    connectionId: id,
    sourceId: z.string().regex(/^-\d{1,19}$/),
    categories: z.array(z.enum(keys)).min(1).max(keys.length),
    days: z.union([z.literal(0), z.literal(7), z.literal(30), z.literal(90)]),
    messageLimit: z.number().int().min(1).max(1_000_000).optional(),
  }),
  z.object({ action: z.literal("pause"), jobId: id }),
  z.object({ action: z.literal("resume"), jobId: id }),
  z.object({ action: z.literal("retry"), jobId: id }),
  z.object({ action: z.literal("details"), jobId: id, cursor }),
  z.object({
    action: z.literal("forward_preview"),
    connectionId: id,
    sourceId: z.string().regex(/^-\d{1,19}$/),
    cursor,
  }),
  z.object({
    action: z.literal("forward_send"),
    connectionId: id,
    requestId: id,
    sourceId: z.string().regex(/^-\d{1,19}$/),
    destinationId: z.string().regex(/^-\d{1,19}$/),
    messageIds: z.array(z.number().int().min(1).max(2_147_483_647)).min(1).max(100),
    hideAuthor: z.boolean(),
    confirmed: z.literal(true),
  }),
  z.object({ action: z.literal("automation_list"), connectionId: id }),
  z.object({
    action: z.literal("automation_create"),
    connectionId: id,
    sourceId: peer,
    destinationId: peer,
    confirmed: z.literal(true),
    linkRules: z.array(z.object({ original: link, replacement: link })).max(10),
  }),
  z.object({
    action: z.literal("automation_control"),
    connectionId: id,
    automationId: id,
    control: z.enum(["pause", "resume", "stop"]),
  }),
  z.object({ action: z.literal("ticket"), jobId: id, itemId: id.optional() }),
]);
export type TelegramCommand = z.infer<typeof command>;

export const telegramDownload = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(command)
  .handler(async ({ data }): Promise<TelegramResult> => {
    const base = process.env.TELEGRAM_SYNC_SERVICE_URL;
    const key = process.env.TELEGRAM_DOWNLOAD_GATEWAY_SECRET;
    if (!base || !key) {
      if (data.action === "overview") return { available: false, connections: [], jobs: [] };
      throw new Error("O download do Telegram ainda não está disponível.");
    }
    const origin = new URL(base);
    if (origin.protocol !== "https:" && origin.hostname !== "127.0.0.1") {
      throw new Error("O download do Telegram está temporariamente indisponível.");
    }
    const authorization = getRequest().headers.get("authorization");
    if (!authorization) throw new Error("Entre na sua conta para continuar.");
    const response = await fetch(new URL("/download-command", origin), {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(25_000),
      headers: { authorization, "Content-Type": "application/json", "X-Mousefy-Gateway": key },
      body: JSON.stringify(data),
    }).catch(() => null);
    if (!response) throw new Error("O serviço do Telegram não respondeu. Tente novamente.");
    const payload = (await response.json().catch(() => null)) as
      | (TelegramResult & { detail?: string; ticket?: string })
      | null;
    if (!response.ok || !payload) {
      throw new Error(
        typeof payload?.detail === "string"
          ? payload.detail
          : "Não foi possível concluir a operação do Telegram.",
      );
    }
    if (payload.ticket && /^[A-Za-z0-9_-]+=*$/.test(payload.ticket)) {
      return { url: new URL("/download-file/" + payload.ticket, origin).href };
    }
    return payload;
  });
