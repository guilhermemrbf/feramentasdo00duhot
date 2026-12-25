import { readMouseHotNoticePreferences } from "./mousehot-notice-preferences.ts";
import {
  instagramPublicationPush,
  type PublicationNoticeDetails,
  type PublicationNoticeType,
} from "./instagram-publication-push.ts";
export { validPushEndpoint } from "../../supabase/functions/platform-push/push-contract.ts";

export type SalesPushDetails = {
  amount_cents: number;
  net_cents: number | null;
  product_name: string | null;
};

const validCents = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

export function salesPushPayload(
  saleId?: string,
  sale?: SalesPushDetails,
  metadata?: Record<string, unknown>,
) {
  const preferences = readMouseHotNoticePreferences(metadata);
  const parts: string[] = [];
  if (sale && preferences.salesAmount !== "hidden") {
    const net = preferences.salesAmount === "net";
    if (net && validCents(sale.net_cents)) parts.push(amount.format(sale.net_cents / 100));
    else if (validCents(sale.amount_cents))
      parts.push(amount.format(sale.amount_cents / 100) + (net ? " (bruto)" : ""));
  }
  if (preferences.showProduct && typeof sale?.product_name === "string" && sale.product_name.trim())
    parts.push(sale.product_name.trim().slice(0, 120));
  return {
    title: "💰 Venda Aprovada!",
    body: saleId
      ? parts.join(" · ") || "Toque para conferir no Traqueamento."
      : "R$ 19,90 · Teste de notificação. Nenhuma venda foi registrada.",
    tag: saleId ?? "mousehot-sales-test",
    kind: "sale_approved",
  };
}

export type MousefyNotice =
  | { module: "security"; type: "unusual_admin_login" }
  | {
      module: "automatic_post";
      type:
        | "story_due"
        | "story_done"
        | "story_queue_empty"
        | "reel_queue_empty"
        | "reel_drive_empty"
        | "reconnect"
        | "permission"
        | "reel"
        | "followers"
        | PublicationNoticeType;
      username: string;
      count?: number;
      programId?: string;
      accountId?: string;
      workspaceId?: string;
    } & PublicationNoticeDetails
  | {
      module: "report";
      style: "profit" | "detailed" | "creative";
      hour: number;
      profit: number | null;
      gross: number;
      sales: number;
    };

const integer = new Intl.NumberFormat("pt-BR");
const amount = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function mousefyNoticePayload(id: string, notice: MousefyNotice) {
  const tag = "mousefy-" + id;
  if (notice.module === "security") {
    return {
      title: "Novo acesso administrativo",
      body: "A Mousefy detectou um navegador e uma rede diferentes. Confira se o acesso foi seu.",
      tag,
      kind: "security_login",
    };
  }
  if (notice.module === "automatic_post") {
    const account = "@" + notice.username;
    if (
      notice.type === "publish_done" ||
      notice.type === "publish_failed" ||
      notice.type === "publish_rescheduled" ||
      notice.type === "publish_review"
    ) {
      return instagramPublicationPush(tag, account, notice.type, notice);
    }
    const count = notice.count?.toLocaleString("pt-BR");
    if (
      notice.type === "story_queue_empty" &&
      notice.programId &&
      notice.accountId &&
      notice.workspaceId
    ) {
      return {
        title: "Seu lote de Stories acabou!",
        body: account + " · Repita o lote ou coloque um novo lote de Stories para rodar.",
        tag,
        kind: "automatic_story",
        programId: notice.programId,
        accountId: notice.accountId,
        workspaceId: notice.workspaceId,
        actions: [
          { action: "repeat_story_batch", title: "Repetir lote" },
          { action: "new_story_batch", title: "Novo lote" },
        ],
      };
    }
    const copy = {
      story_due: ["Story no horário 📅", `${account} · Hora de publicar seu Story.`],
      story_done: ["Story publicado ✅", `${account} · Publicação confirmada.`],
      story_queue_empty: [
        "Hora de repor os Stories",
        `${account} ficou sem Stories na fila. Adicione novos Stories ao Automatic Post.`,
      ],
      reel_queue_empty: [
        "Fila de Reels vazia",
        `${account} ficou sem Reels na fila. Agende mais vídeos no Automatic Post.`,
      ],
      reel_drive_empty: [
        "Hora de repor os Reels",
        `${account} ficou sem vídeos disponíveis na pasta vinculada. Adicione mais no Google Drive e atualize a biblioteca.`,
      ],
      reconnect: ["Reconecte sua conta ⚠️", `${account} · Renove o acesso no Automatic Post.`],
      permission: [
        "Permissão de métricas ⚠️",
        `O Mousefy precisa de permissão para consultar as métricas de ${account}.`,
      ],
      reel: [
        "Reel passou de 5 mil 🔥",
        count
          ? `${account} · ${count} visualizações.`
          : `${account} · Veja o Reel no Automatic Post.`,
      ],
      followers: [
        "Marco de seguidores 🎉",
        count
          ? `${account} · ${count} seguidores.`
          : `${account} · Veja a evolução no Automatic Post.`,
      ],
    };
    const [title, body] = copy[notice.type];
    const operationalAlert = notice.type === "permission" || notice.type === "reconnect";
    return {
      title,
      body,
      tag,
      kind: operationalAlert
        ? "automatic_alert"
        : notice.type.startsWith("story_")
          ? "automatic_story"
          : "automatic_post",
    };
  }

  const profit =
    notice.profit === null
      ? "Resultado indisponível. Há vendas sem valor líquido informado."
      : `Resultado parcial após custos registrados: ${amount.format(notice.profit / 100)}.`;
  let body = profit;
  if (notice.style === "detailed") {
    body = `${integer.format(notice.sales)} vendas · Bruto ${amount.format(notice.gross / 100)}. ${profit}`;
  }
  if (notice.style === "creative" && notice.profit !== null && notice.profit > 0) {
    const value = amount.format(notice.profit / 100);
    body =
      notice.hour === 12
        ? `🍽️ Parabéns! No horário do almoço, o resultado parcial já chegou a ${value}.`
        : `🎉 Boa! Seu resultado parcial já chegou a ${value}.`;
  }
  return { title: "Relatório de vendas 📊", body, tag, kind: "tracking_report" };
}
