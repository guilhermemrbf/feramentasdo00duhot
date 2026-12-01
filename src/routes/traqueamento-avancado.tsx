import { createFileRoute } from "@tanstack/react-router";
import { PublicFeaturePage } from "@/components/landing/PublicFeaturePage";
import { publicPageHead } from "@/lib/public-seo";
import { siteOrigin } from "@/lib/site-origin";

const path = "/traqueamento-avancado";

export const Route = createFileRoute("/traqueamento-avancado")({
  head: () => publicPageHead(path, siteOrigin),
  component: Tracking,
});

function Tracking() {
  return (
    <PublicFeaturePage
      path={path}
      title="Traqueamento de vendas para campanhas pagas"
      sections={[
        {
          title: "Acompanhe campanhas e investimento",
          text: "Conecte suas contas autorizadas de Meta Ads e Google Ads. No Hub Meta, consulte campanhas, conjuntos e anúncios separadamente e filtre pelo período da análise.",
        },
        {
          title: "Identifique a origem da venda com UTMs",
          text: "Use parâmetros de campanha nos links de anúncios e conecte o checkout pelo fluxo de atribuição. Quando o pedido não puder ser vinculado à origem, ele permanece identificado como venda sem atribuição.",
        },
        {
          title: "Conecte gateways, pixel e API de conversões",
          text: "Configure o webhook na gateway compatível e confira os eventos recebidos. O envio à Meta pelo fluxo da API de Conversões depende do pixel configurado e dos dados de atribuição disponíveis.",
        },
        {
          title: "Leia os dados de cobrança da Meta",
          text: "Consulte o valor devido e o gasto acumulado quando a Meta disponibilizar esses dados. A Mousefy usa os dados disponíveis para estimar possíveis cobranças e apresentar alertas no painel.",
        },
      ]}
    />
  );
}
