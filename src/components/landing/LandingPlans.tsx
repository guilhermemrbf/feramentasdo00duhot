import { Check } from "lucide-react";

const plans = [
  {
    name: "Essencial",
    pitch: "Para quem está começando a agendar e medir campanhas.",
    price: "R$ 49,90",
    limits: ["50", "3", "3", "20", "20", "500", "1.000"],
  },
  {
    name: "Crescimento",
    pitch: "Duplique a capacidade de perfis do Essencial.",
    price: "R$ 89,90",
    limits: ["100", "5", "5", "50", "50", "1.500", "3.000"],
  },
  {
    name: "Pro",
    pitch: "Gerencie 50 perfis a mais que no Crescimento.",
    price: "R$ 129,90",
    limits: ["150", "8", "8", "100", "100", "3.500", "7.000"],
  },
  {
    name: "Escala",
    pitch: "Reúna até mil perfis na mesma operação.",
    price: null,
    limits: ["1.000", "15", "15", "300", "300", "10.000", "20.000"],
  },
];

function PlanBenefits({
  limits: [instagram, ads, telegram, pixels, webhooks, stories, queue],
}: {
  limits: string[];
}) {
  const benefits = [
    { label: "Traqueamento do Facebook", note: "Meta Ads e Google Ads" },
    { label: `Até ${ads} contas de anúncio` },
    { label: `${pixels} pixels de conversão` },
    { label: `${webhooks} webhooks de vendas` },
    { label: `Até ${telegram} contas do Telegram`, note: "Telegram Sync" },
    { label: `Até ${instagram} contas do Instagram`, note: "Automatic Post" },
    { label: `${stories} Stories agendados` },
    { label: `${queue} publicações na fila` },
    { label: "Histórico de publicações" },
    {
      label: "Acesso a todas as ferramentas",
      note: "Uso livre dentro dos limites de cada integração",
    },
  ];

  return (
    <ul className="mt-4 grid gap-2.5 border-t border-border pt-4 text-sm">
      {benefits.map(({ label, note }) => (
        <li key={label} className="flex items-start gap-2">
          <Check className="mt-0.5 size-4 shrink-0 text-brand-red" aria-hidden="true" />
          <div>
            <span className="font-medium">{label}</span>
            {note && <span className="block text-xs text-muted-foreground">{note}</span>}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function LandingPlans() {
  return (
    <section
      id="planos"
      aria-labelledby="landing-plans-title"
      className="w-full min-w-0 scroll-mt-24 border-y border-border bg-background px-4 py-10 text-foreground sm:px-6 sm:py-12"
    >
      <div className="mx-auto max-w-6xl">
        <div className="mx-auto mb-6 max-w-2xl text-center sm:mb-8">
          <h2
            id="landing-plans-title"
            className="text-3xl leading-tight font-semibold tracking-tight sm:text-4xl"
          >
            Planos da Mousefy
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-base">
            Escolha um plano pelo volume de contas que você precisa gerenciar.
          </p>
        </div>
        <div
          role="region"
          aria-label="Comparação dos quatro planos"
          tabIndex={0}
          className="grid w-full min-w-0 grid-cols-[repeat(4,minmax(min(86%,15rem),1fr))] gap-3 overflow-x-auto overscroll-x-contain snap-x snap-mandatory pb-3 focus-visible:outline-2 focus-visible:outline-brand-red lg:grid-cols-4"
        >
          {plans.map(({ name, pitch, price, limits }) => (
            <article
              key={name}
              className={`min-w-0 snap-start rounded-2xl border bg-card p-4 shadow-sm shadow-black/10 ${
                name === "Pro"
                  ? "border-brand-red/65 [background-image:linear-gradient(155deg,color-mix(in_srgb,var(--brand-red)_13%,transparent),transparent_40%)]"
                  : "border-border"
              }`}
            >
              <h3 className="text-xl leading-tight font-semibold">{name}</h3>
              <p className="mt-1.5 min-h-10 text-sm leading-5 text-muted-foreground">{pitch}</p>
              <p className="mt-4 font-display text-2xl leading-tight font-bold tracking-tight">
                {price ?? "Consultar valor"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {price ? "A cada 30 dias" : "No painel de assinatura"}
              </p>
              <PlanBenefits limits={limits} />
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
