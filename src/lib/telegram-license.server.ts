import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const db = supabaseAdmin as unknown as SupabaseClient;
const licensePattern = /^mfy_tg_[A-Za-z0-9_-]{43}$/;
export const telegramIdPattern = /^[1-9][0-9]{0,18}$/;
const digest = (license: string) => createHash("sha256").update(license).digest("hex");

type LicenseOverview = { limit: number | null; issued: boolean; accounts: string[] };

export async function manageTelegramLicense(
  user: string,
  input: { action: "status" | "issue" | "release"; telegramId?: string },
) {
  const license =
    input.action === "issue" ? "mfy_tg_" + randomBytes(32).toString("base64url") : null;
  const { data, error } = await db.rpc("mousefy_manage_telegram_license", {
    p_user: user,
    p_action: input.action,
    p_digest: license ? digest(license) : null,
    p_telegram_id: input.telegramId ?? null,
  });
  if (error || !data) throw new Error("Não foi possível consultar a licença do Telegram Sync.");
  const overview = data as LicenseOverview;
  if (!Array.isArray(overview.accounts) || typeof overview.issued !== "boolean" ||
      (overview.limit !== null && !Number.isInteger(overview.limit))) {
    throw new Error("Não foi possível consultar a licença do Telegram Sync.");
  }
  return { ...overview, license: overview.limit === 0 ? null : license };
}

const json = (body: object, status: number) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function checkTelegramLicense(request: Request) {
  if (!request.body) return json({ error: "Informe uma licença do Mousefy." }, 400);
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let body = "";
  let input: { license?: unknown; telegramId?: unknown; register?: unknown } | null;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 1024) {
        await reader.cancel();
        return json({ error: "Solicitação inválida." }, 413);
      }
      body += decoder.decode(value, { stream: true });
    }
    input = JSON.parse(body + decoder.decode());
  } catch {
    return json({ error: "Solicitação inválida." }, 400);
  }
  if (
    typeof input?.license !== "string" ||
    !licensePattern.test(input.license) ||
    (input.telegramId !== undefined &&
      (typeof input.telegramId !== "string" || !telegramIdPattern.test(input.telegramId))) ||
    (input.register !== undefined && typeof input.register !== "boolean")
  ) {
    return json({ error: "Confira o código da licença no Mousefy." }, 400);
  }

  const { data, error } = await db.rpc("mousefy_telegram_license", {
    p_digest: digest(input.license),
    p_telegram_id: input.telegramId ?? null,
    p_register: input.register === true,
  });
  if (error) return json({ error: "Não foi possível validar a licença. Tente novamente." }, 503);
  switch (data) {
    case "ok":
      return json({ ok: true }, 200);
    case "invalid":
      return json({ error: "Licença inválida ou substituída. Gere um código no Mousefy." }, 401);
    case "inactive":
      return json({ error: "Assine um plano ativo no Mousefy para usar o Telegram Sync." }, 403);
    case "quota":
      return json(
        { error: "Limite de contas do Telegram atingido. Confira sua licença no Mousefy." },
        409,
      );
    case "unregistered":
      return json(
        { error: "Esta conta não está vinculada. Ative a licença novamente para vinculá-la." },
        409,
      );
    default:
      return json({ error: "Não foi possível validar a licença. Tente novamente." }, 503);
  }
}
