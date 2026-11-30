export { validPushEndpoint } from "../../supabase/functions/platform-push/push-contract.ts";

export function salesPushPayload(saleId?: string) {
  return {
    title: "Nova venda aprovada",
    body: saleId
      ? "Confira a venda no Dashboard do Mousefy."
      : "Teste de notificação. Nenhuma venda foi registrada.",
    tag: saleId ?? "mousehot-sales-test",
  };
}
