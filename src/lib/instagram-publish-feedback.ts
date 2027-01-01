import { instagramQueueQuotaMessage } from "./instagram-queue-capacity.ts";
export function instagramPublishFailureMessage(code: string | null | undefined) {
  if (code === "meta_limit_retries_exhausted")
    return "O limite de tentativas automáticas foi atingido após a Meta limitar as requisições. Confira o histórico e reagende quando o limite normalizar.";
  if (code === "processing_expired") return "O Instagram não concluiu o processamento a tempo. Confira o arquivo antes de reagendar.";
  if (code === "signup_trial_expired") return "O teste terminou sem plano ativo. Confira os planos antes de reagendar.";
  if (code === "preparation_failed") return "A preparação falhou antes do envio. Confira a mídia e a conexão da conta.";
  if (code === "container_already_published") return "O Instagram marcou a mídia como publicada. Confira o perfil antes de repetir.";
  const provider = /^meta_(\d+)_(\d+)_(\d+)$/.exec(code ?? "");
  if (!provider) return undefined;
  const [, status, reason] = provider;
  if (reason === "4") return "A Meta aplicou um limite temporário de requisições ao aplicativo. Aguarde antes de reagendar.";
  if (status === "429" || ["17", "32", "613"].includes(reason))
    return "A Meta atingiu um limite de requisições. Aguarde antes de tentar novamente.";
  if (reason === "190" || status === "401")
    return "A Meta recusou a autorização. Reconecte o Instagram e confira a fila.";
  if (reason === "368") return "A Meta bloqueou esta ação. Confira o Status da conta no Instagram.";
  if (["10", "200"].includes(reason))
    return "A Meta não autorizou esta ação. Confira as permissões e se a conta pode usar esse recurso.";
  if (status === "403") return "A Meta recusou a solicitação. Confira a autorização no Instagram.";
  return `A Meta retornou um erro (HTTP ${status}, código ${reason}). Confira a mídia e a conta no Instagram.`;
}

export function formatInstagramRetryTime(
  nextAttemptAt: string | null | undefined,
  timeZone: string | null | undefined,
) {
  if (!nextAttemptAt || !timeZone) return;
  const date = new Date(nextAttemptAt);
  if (Number.isNaN(date.getTime())) return;
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      timeZone,
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(date);
  } catch {
    return undefined;
  }
}

export function instagramScheduleError(error: unknown, type: "Reel" | "Story") {
  const { code, message } = (error ?? {}) as { code?: string; message?: string };
  const quotaMessage = instagramQueueQuotaMessage(message);
  if (quotaMessage) return quotaMessage;
  // Log database diagnostics without captions, file paths, or other user data.
  const reason = message?.match(
    /^(workspace_access|account_not_connected|review_required|invalid_batch|stories_required|daily_limit_exceeded|reel_media_account_mismatch|invalid_account_media_or_schedule|invalid_story_media|invalid_story_schedule|invalid_story_batch|direct_not_connected|invalid_direct_material|direct_rule_conflict)$/,
  )?.[1];
  console.warn("[Instagram] Falha ao agendar", { type, code, reason });
  if (reason === "workspace_access" || code === "42501")
    return "Você não pode agendar nesta operação. Confira seu acesso.";
  if (reason === "account_not_connected")
    return "A conta foi desconectada. Reconecte o Instagram e tente novamente.";
  if (reason === "stories_required")
    return "Prepare os Stories desta conta antes de ativar os Reels.";
  if (reason === "daily_limit_exceeded")
    return "O lote ultrapassou 10 Reels em pelo menos um dia de uma conta. Publicados, em processamento, agendados e em revisão contam. Cancelados não contam. Reduza a quantidade ou mude a data inicial.";
  if (reason === "reel_media_account_mismatch")
    return "Um vídeo não está vinculado a esta conta. Atualize a biblioteca e gere uma nova prévia.";
  if (reason === "invalid_account_media_or_schedule")
    return "Confira se o vídeo está disponível para esta conta e se o horário ainda está no futuro.";
  if (reason === "direct_not_connected")
    return "Conecte esta mesma conta do Instagram no Direct da Mousefy antes de agendar com entrega de material.";
  if (reason === "invalid_direct_material" || reason === "direct_rule_conflict")
    return "Confira a palavra-chave e o link de cada Reel. O lote não foi salvo.";
  if (reason === "invalid_story_media")
    return "A mídia do Story está indisponível ou em formato incompatível. Use JPEG, MP4 ou MOV.";
  if (reason === "invalid_story_schedule")
    return "O horário do Story precisa estar no futuro. Atualize o horário e tente novamente.";
  if (
    reason === "review_required" ||
    reason === "invalid_batch" ||
    reason === "invalid_story_batch"
  )
    return "Revise a prévia e confirme o agendamento novamente.";
  if (code === "PGRST202")
    return "O servidor ainda não está pronto para salvar este agendamento. Tente novamente em instantes.";
  return `Não foi possível confirmar o agendamento de ${type}. Confira a fila ou tente novamente com esta mesma prévia.`;
}
