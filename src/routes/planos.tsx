import { createFileRoute, Link } from "@tanstack/react-router";
import { PublicFeaturePage } from "@/components/landing/PublicFeaturePage";
import { publicPageHead } from "@/lib/public-seo";
import { siteOrigin } from "@/lib/site-origin";

const path = "/planos";

export const Route = createFileRoute("/planos")({
  head: () => publicPageHead(path, siteOrigin),
  component: Plans,
});

function Plans() {
  return (
    <PublicFeaturePage
      path={path}
      title="Planos e preços da Mousefy"
      sections={[
        {
          title: "Teste por 3 dias grátis",
          text: "Crie uma conta para testar as ferramentas por 3 dias grátis. Ao fim do teste, você pode continuar navegando pelo painel. Um plano ativo libera o uso das ferramentas e das conexões incluídas.",
        },
        {
          title: "Escolha pelo volume da operação",
          text: "O Automatic Post permite conectar até 50 contas do Instagram no Essencial, 100 no Crescimento, 150 no Pro e 1.000 no Escala.",
        },
        {
          title: "Capacidade de agendamento",
          text: "A assinatura tem filas independentes de Reels e Stories. A capacidade de contas do plano é multiplicada por 400 para Reels e por 100 para Stories. O uso soma todos os espaços da assinatura.",
        },
        {
          title: "Acompanhe campanhas e vendas",
          text: "Todos os planos pagos incluem traqueamento do Facebook, pixels, webhooks e ferramentas de mídia. Os limites de contas de anúncios e do Telegram variam por plano.",
        },
        {
          title: "Veja os valores e formas de pagamento",
          text: "A página de assinatura mostra os preços e métodos disponíveis para cada plano. O acesso é liberado após a confirmação do primeiro pagamento.",
        },
      ]}
    >
      <Link
        to="/assinatura"
        className="mt-6 inline-flex min-h-11 items-center rounded-xl border border-border px-5 py-2 font-semibold hover:bg-card"
      >
        Comparar valores e limites
      </Link>
    </PublicFeaturePage>
  );
}
