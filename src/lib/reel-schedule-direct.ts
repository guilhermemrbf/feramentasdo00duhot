import { safeManychatLink } from "./manychat-rules.ts";

export type ReelDirectButton = { title: string; url: string };
export type ReelDirectFlow = {
  keyword: string;
  openingMessage: string;
  deliveryText: string;
  buttons: ReelDirectButton[];
};

export function createReelDirectFlow(): ReelDirectFlow {
  return {
    keyword: "",
    openingMessage: "Quer o material deste Reel? Toque em Quero receber.",
    deliveryText: "🔐 Aqui está o material que você pediu!",
    buttons: [{ title: "Abrir material", url: "" }],
  };
}

export function reelDirectKeyword(value: string) {
  const keyword = value.trim();
  return keyword && keyword.normalize("NFKC").length <= 80 ? keyword : null;
}

export function reelDirectLink(value: string) {
  const url = safeManychatLink(value);
  return url && url.length <= 870 && !url.includes("@") ? url : null;
}

export function parseReelDirectFlow(flow: ReelDirectFlow) {
  const keyword = reelDirectKeyword(flow.keyword);
  if (!keyword) {
    return { error: "Preencha a palavra-chave do fluxo do Direct com até 80 caracteres." } as const;
  }
  const openingMessage = flow.openingMessage.trim();
  const deliveryText = flow.deliveryText.trim();
  if (!openingMessage || openingMessage.length > 900 || !deliveryText || deliveryText.length > 640) {
    return { error: "Preencha a primeira mensagem e a mensagem de entrega do Direct." } as const;
  }
  const buttons = flow.buttons.map((button) => ({
    title: button.title.trim(),
    url: reelDirectLink(button.url),
  }));
  if (
    buttons.length < 1 ||
    buttons.length > 3 ||
    buttons.some(({ title, url }) => !title || title.length > 20 || !url)
  ) {
    return { error: "Preencha os botões do Direct com título de até 20 caracteres e link HTTPS." } as const;
  }
  if (new Set(buttons.map(({ url }) => url)).size !== buttons.length) {
    return { error: "Use um link diferente em cada botão do Direct." } as const;
  }
  return {
    payload: {
      keyword,
      url: buttons[0].url!,
      opening_message: openingMessage,
      delivery_text: deliveryText,
      buttons: buttons.map(({ title, url }) => ({ title, url: url! })),
    },
  } as const;
}
