export type InstagramQueueCapacity = {
  reels: { used: number; limit: number | null };
  stories: { used: number; limit: number | null };
};

export function instagramPlanCycleLimits(accountCapacity: number) {
  return { reels: accountCapacity * 400, stories: accountCapacity * 100 };
}

export const instagramCapacityNumber = new Intl.NumberFormat("pt-BR");

export function instagramQueueQuotaMessage(reason: string | undefined) {
  if (reason === "mousefy_instagram_reels_queue_quota")
    return "Este agendamento ultrapassa o limite de Reels deste ciclo da assinatura. Reduza o lote, cancele um Reel ainda agendado ou aguarde a renovação confirmada.";
  if (reason === "mousefy_instagram_stories_queue_quota")
    return "Este agendamento ultrapassa o limite de Stories deste ciclo da assinatura. Reduza o lote, cancele um Story ainda agendado ou aguarde a renovação confirmada.";
}
