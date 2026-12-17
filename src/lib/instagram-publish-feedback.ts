export function instagramPublishFailureMessage(code: string | null | undefined) {
  const provider = /^meta_(\d+)_(\d+)_(\d+)$/.exec(code ?? "");
  if (!provider) return undefined;
  const [, status, reason] = provider;
  if (reason === "190" || status === "401")
    return "A Meta recusou a autorização. Reconecte o Instagram e confira a fila.";
  if (["10", "200"].includes(reason) || status === "403")
    return "A Meta não permitiu publicar nessa conta. Confira o tipo da conta e as permissões de publicação.";
  if (status === "429" || ["4", "17", "32", "613"].includes(reason))
    return "O Instagram atingiu um limite de publicação. Confira a conta antes de tentar novamente.";
  return `A Meta retornou um erro (HTTP ${status}, código ${reason}). Confira a mídia e a conta no Instagram.`;
}

export function instagramScheduleError(error: unknown, type: "Reel" | "Story") {
  const { code, message } = (error ?? {}) as { code?: string; message?: string };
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
    return "Esta conta já tem Reels nesses dias. Confira o limite de 10 por dia na fila.";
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
