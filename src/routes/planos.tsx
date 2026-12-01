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
          title: "Explore no Free",
          text: "Crie sua conta para navegar pelo painel e conhecer as ferramentas. Um plano ativo libera o uso das ferramentas e as conexões incluídas.",
        },
        {
          title: "Escolha pelo volume da operação",
          text: "Essencial, Crescimento, Pro e Escala dão acesso às ferramentas da Mousefy. As cotas de perfis de Instagram, contas de anúncios e contas de Telegram variam com o plano.",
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
