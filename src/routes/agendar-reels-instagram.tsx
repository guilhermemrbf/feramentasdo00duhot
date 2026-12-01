import { createFileRoute } from "@tanstack/react-router";
import { PublicFeaturePage } from "@/components/landing/PublicFeaturePage";
import { publicPageHead } from "@/lib/public-seo";
import { siteOrigin } from "@/lib/site-origin";

const path = "/agendar-reels-instagram";

export const Route = createFileRoute("/agendar-reels-instagram")({
  head: () => publicPageHead(path, siteOrigin),
  component: Instagram,
});

function Instagram() {
  return (
    <PublicFeaturePage
      path={path}
      title="Agende Reels para várias contas do Instagram"
      sections={[
        {
          title: "Conecte uma conta profissional",
          text: "Na área Automatic Post, siga o assistente de conexão e autorize o acesso no Instagram ou Facebook. A disponibilidade depende do tipo de conta e das permissões concedidas na Meta.",
        },
        {
          title: "Da biblioteca à fila de publicação",
          text: "Envie os vídeos, escolha os perfis, revise as legendas e marque os horários. A fila mostra o que foi programado. No Histórico, confira o que o Instagram confirmou e quais publicações precisam de atenção.",
        },
        {
          title: "Organize Stories",
          text: "Prepare o conteúdo, as figurinhas e os lembretes de publicação. Quando o seu fluxo exigir conclusão no Instagram, finalize a postagem no aplicativo.",
        },
        {
          title: "Acompanhe resultados por perfil",
          text: "Veja seguidores e desempenho de publicações quando a Meta disponibilizar as métricas para a conta autorizada. Use Alertas e análises para entender falhas ou permissões pendentes.",
        },
      ]}
    />
  );
}
