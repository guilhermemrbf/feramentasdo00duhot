import { socialGuides } from "./tutorials-social.ts";
import { salesGuides } from "./tutorials-sales.ts";
import { toolGuides } from "./tutorials-tools.ts";

export type Guide = { title: string; intro: string; steps: string[]; tip: string };
export const guides: Record<string, Guide> = {
  "/painel": {
    title: "Leia seu painel",
    intro: "Acompanhe vendas e publicações no mesmo período.",
    steps: [
      "Escolha o período que quer conferir no painel.",
      "Confira as vendas registradas e compare os indicadores com o período anterior, quando disponível.",
      "No resumo do Automatic Post, confira as contas e a fila. Abra o histórico para verificar os itens publicados.",
    ],
    tip: "Se faltarem dados, confirme o período, a conexão do gateway e o perfil selecionado.",
  },
  "/ferramentas": {
    title: "Encontre uma ferramenta",
    intro: "Localize uma tarefa por nome ou use seus atalhos.",
    steps: [
      "Digite uma palavra na busca, como Stories, vendas ou Telegram.",
      "Abra o cartão desejado ou marque a estrela para salvá-lo.",
      "Use Favoritas ou Recentes para reencontrar a ferramenta.",
    ],
    tip: "Você pode salvar até nove favoritas. Limpe a busca para ver a lista inteira.",
  },
  ...socialGuides,
  ...salesGuides,
  ...toolGuides,
  "/conector-mcp": {
    title: "Conecte sua IA à Mousefy",
    intro: "Autorize uma ferramenta de IA a consultar sua operação.",
    steps: [
      "Em Conectar com OAuth, clique em Copiar endereço.",
      "No cliente de IA compatível, adicione um conector MCP remoto e cole o endereço.",
      "Abra a autorização, entre na Mousefy e confira a operação e as permissões antes de permitir o acesso.",
      "Peça à IA que consulte o status dos Reels. Confira a operação em Conexões autorizadas.",
    ],
    tip: "Use Revogar acesso quando deixar de usar o cliente. Nunca cole sua senha ou código de acesso na conversa.",
  },
  "/configuracoes": {
    title: "Ajuste sua conta",
    intro: "Confira seu perfil, suas preferências e suas conexões.",
    steps: [
      "Abra Conta e dashboard e confira o perfil conectado.",
      "Escolha o período que deseja usar no painel e confira o resultado na página inicial.",
      "Use Integrações para revisar suas conexões e Suporte para pedir ajuda.",
    ],
    tip: "Em computadores compartilhados, encerre a sessão em Privacidade e sessão.",
  },
  "/assinatura": {
    title: "Consulte seu plano",
    intro: "Veja o acesso da sua conta e as opções disponíveis.",
    steps: [
      "Entre com a conta que vai usar a assinatura.",
      "Confira o plano, o preço e o período de cobrança.",
      "Se quiser assinar, escolha o meio de pagamento e confira as condições antes de confirmar.",
      "Após o pagamento, volte a Planos e confira o estado da assinatura.",
    ],
    tip: "Se o pagamento estiver pendente, confira o comprovante e fale com o suporte antes de repetir a cobrança.",
  },
  "/aprovacoes": {
    title: "Gerencie convites",
    intro: "Acompanhe os acessos de teste da sua operação.",
    steps: [
      "Abra Convites de teste com uma conta de administração.",
      "Confira o destinatário e escolha a duração do teste.",
      "Gere um link individual e compartilhe apenas com o convidado.",
    ],
    tip: "Confira os convites existentes antes de gerar outro link.",
  },
};
export function sectionFor(key: string) {
  if (key.startsWith("/automacao-instagram") || key === "/piloto-tiktok") return "Automatic Post";
  if (key.startsWith("/vendas") || key === "/traqueamento-avancado") return "Traqueamento avançado";
  if (["/painel", "/assinatura", "/configuracoes", "/aprovacoes", "/conector-mcp"].includes(key))
    return "Conta e painel";
  return "Ferramentas";
}
export function guideFor(key: string | undefined, admin: boolean) {
  if (!key || !Object.hasOwn(guides, key) || (key === "/aprovacoes" && !admin)) return;
  return guides[key];
}
export function destination(key: string) {
  if (!Object.hasOwn(guides, key)) return "/ferramentas";
  if (key === "/piloto-tiktok") return key;
  const network = key.match(/^\/automacao-instagram\?provider=(tiktok|youtube)&section=/)?.[1];
  if (network === "tiktok") return "/piloto-tiktok#" + key.split("&section=")[1];
  if (key === "/traqueamento-avancado") return "/vendas";
  if (key === "/hot-profiles") return "/hot-profiles?mode=local";
  if (key === "/automacao-instagram?tab=setup") return "/automacao-instagram?tab=nova-conta";
  return key;
}
