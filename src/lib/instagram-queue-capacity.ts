export type InstagramQueueCapacity = {
  reels: { used: number; limit: number | null };
  stories: { used: number; limit: number | null };
};

export function instagramPlanQueueLimits(accountCapacity: number) {
  return { reels: accountCapacity * 400, stories: accountCapacity * 100 };
}

export const instagramCapacityNumber = new Intl.NumberFormat("pt-BR");

export function instagramQueueQuotaMessage(reason: string | undefined) {
  if (reason === "mousefy_instagram_reels_queue_quota")
    return "Este agendamento ultrapassa o limite da fila de Reels da assinatura. Reduza o lote ou libere espaço na fila antes de agendar.";
  if (reason === "mousefy_instagram_stories_queue_quota")
    return "Este agendamento ultrapassa o limite da fila de Stories da assinatura. Reduza o lote ou libere espaço na fila antes de agendar.";
}
