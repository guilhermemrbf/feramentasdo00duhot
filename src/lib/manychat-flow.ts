export type DirectMode = "follow" | "buttons" | "direct" | "legacy";
export type FlowStepId =
  | "post"
  | "comment"
  | "opening"
  | "check"
  | "follow"
  | "delivery"
  | "question"
  | "invite";
export type FlowStep = { id: FlowStepId; title: string; detail: string; x: number; y: number };

export function buildDirectFlow({
  publication,
  keyword,
  mode,
  buttonTitles,
  followup = false,
  invite = true,
}: {
  publication: string;
  keyword: string;
  mode: DirectMode;
  buttonTitles: string[];
  followup?: boolean;
  invite?: boolean;
}) {
  const delivery = buttonTitles.filter(Boolean).join(" · ") || "Link do material deste Reel";
  const nodes: FlowStep[] = [
    { id: "post", title: "Publicação", detail: publication, x: 20, y: 50 },
    {
      id: "comment",
      title: "Comentário",
      detail: keyword.trim() || "Defina a palavra-chave",
      x: 260,
      y: 50,
    },
    {
      id: "opening",
      title: "Primeira mensagem",
      detail: mode === "follow" ? "Convida a tocar em Quero receber" : "Mensagem no Direct",
      x: 500,
      y: 50,
    },
    {
      id: "delivery",
      title: "Entregar material",
      detail: delivery,
      x: mode === "follow" ? 980 : 740,
      y: 50,
    },
  ];
  const edges: { source: FlowStepId; target: FlowStepId; label?: string; retry?: boolean }[] = [
    { source: "post", target: "comment" },
    { source: "comment", target: "opening" },
  ];
  if (mode === "follow") {
    nodes.push(
      { id: "check", title: "Verificar seguidor", detail: "Consulta à Meta", x: 740, y: 50 },
      {
        id: "follow",
        title: "Pedir para seguir",
        detail: "Abrir perfil e Já segui",
        x: 740,
        y: 242,
      },
    );
    edges.push(
      { source: "opening", target: "check", label: "Quero receber" },
      { source: "check", target: "delivery", label: "Segue" },
      { source: "check", target: "follow", label: "Ainda não segue" },
      { source: "follow", target: "check", label: "Já segui", retry: true },
    );
  } else {
    edges.push({
      source: "opening",
      target: "delivery",
      label:
        mode === "buttons" ? "Após confirmação" : mode === "legacy" ? "Após resposta" : undefined,
    });
  }
  if (followup && (mode === "follow" || mode === "buttons")) {
    const x = mode === "follow" ? 1220 : 980;
    nodes.push({
      id: "question",
      title: "Após 30 min",
      detail: "E aí, tudo bem? Conseguiu acessar o material? Se precisar de ajuda, me chama aqui.",
      x,
      y: 50,
    });
    edges.push({ source: "delivery", target: "question" });
    if (invite) {
      nodes.push({
        id: "invite",
        title: "Após mais 2 h",
        detail:
          "Quer receber prompt grátis, trocar ideia, tirar dúvida e receber mais conteúdos? Entre no nosso grupo do WhatsApp.",
        x: x + 270,
        y: 50,
      });
      edges.push({ source: "question", target: "invite", label: "Com ou sem resposta" });
    }
  }
  return { nodes, edges };
}
