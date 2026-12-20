// From Uiverse.io by zanina-yassine - https://uiverse.io/zanina-yassine/angry-shrimp-34
// MIT License, Copyright (c) zanina-yassine (Yassine Zanina)
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleCheck,
  Copy,
  CreditCard,
  Instagram,
  LoaderCircle,
  LockKeyhole,
  ScanLine,
  Send,
  TrendingUp,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { BRAND_MARK, BRAND_NAME } from "@/lib/brand";
import { PublicBrand } from "@/components/access/LaunchPage";
import { usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import {
  changeMousefySubscription,
  enrollMousefy,
  getMousefyCharges,
  getMousefyPlans,
  getMousefySubscription,
} from "@/lib/api/syncpay.functions";

export const Route = createFileRoute("/assinatura")({
  head: () => ({
    meta: [{ title: "Assinatura | Mousefy" }, { name: "robots", content: "noindex" }],
  }),
  component: SubscriptionPage,
});

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const date = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" });
const money = (amount: unknown) =>
  amount != null && Number.isFinite(Number(amount)) ? currency.format(Number(amount)) : "—";
const day = (value?: string | null) =>
  value && Number.isFinite(Date.parse(value))
    ? /^\d{4}-\d{2}-\d{2}$/.test(value)
      ? value.split("-").reverse().join("/")
      : date.format(new Date(value))
    : "—";
const names = {
  pix_automatico: "Pix Automático",
  qr_code: "Pix Copia e Cola",
  credit_card: "Cartão de crédito",
} as const;
type BillingMethod = keyof typeof names;
const methodDescriptions: Record<BillingMethod, string> = {
  pix_automatico: "Autorize uma vez no banco. Os próximos pagamentos acontecem automaticamente.",
  qr_code: "Gere um código Pix e pague no app do banco. Repita a cada vencimento.",
  credit_card: "Pague no checkout da SyncPay e renove automaticamente no cartão.",
};
const methodIcons = { qr_code: ScanLine, pix_automatico: ScanLine, credit_card: CreditCard };
const methodOrder: BillingMethod[] = ["qr_code", "pix_automatico", "credit_card"];
const planDetails: Record<
  string,
  {
    name: string;
    pitch: string;
    instagram: string;
    ads: number;
    telegram: number;
    pixels: number;
    webhooks: number;
    stories: string;
    queue: string;
  }
> = {
  "b51f6f0f-4d23-48c8-a2e7-1037849aa8a9": {
    name: "Essencial",
    pitch: "Para quem está começando a agendar e medir campanhas.",
    instagram: "50",
    ads: 3,
    telegram: 3,
    pixels: 20,
    webhooks: 20,
    stories: "500",
    queue: "1.000",
  },
  "26a29855-68aa-4a80-bd53-2200ce44c471": {
    name: "Crescimento",
    pitch: "Duplique a capacidade de perfis do Essencial.",
    instagram: "100",
    ads: 5,
    telegram: 5,
    pixels: 50,
    webhooks: 50,
    stories: "1.500",
    queue: "3.000",
  },
  "44aa1915-be2f-4b0c-b386-7b75181c23eb": {
    name: "Pro",
    pitch: "Gerencie 50 perfis a mais que no Crescimento.",
    instagram: "150",
    ads: 8,
    telegram: 8,
    pixels: 100,
    webhooks: 100,
    stories: "3.500",
    queue: "7.000",
  },
  "66b2964c-c281-4c8c-b902-ced6d567bcbd": {
    name: "Escala",
    pitch: "Reúna até mil perfis na mesma operação.",
    instagram: "1.000",
    ads: 15,
    telegram: 15,
    pixels: 300,
    webhooks: 300,
    stories: "10.000",
    queue: "20.000",
  },
};
type Action = "cancel" | "suspend" | "reactivate";
const paymentLabels: Record<string, string> = {
  aguardando: "Aguardando o primeiro pagamento",
  em_dia: "Pagamento em dia",
  pendente: "Pagamento pendente",
  bloqueado: "Acesso da assinatura suspenso",
};
const button = "saas-button saas-button-outline";
const primary = "saas-button saas-button-primary";
const field = "w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground";
const checkoutField =
  "h-12 w-full rounded-xl border border-border bg-background/75 px-3.5 text-base text-foreground transition-colors placeholder:text-muted-foreground focus:border-brand-red focus:outline-none focus:ring-2 focus:ring-brand-red/25 disabled:opacity-60 motion-reduce:transition-none sm:text-sm";
const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-red";
const checkoutPanel =
  "rounded-2xl border border-border bg-card p-4 shadow-lg shadow-black/10 sm:p-6";

function PlanLimits({ details }: { details: (typeof planDetails)[string] }) {
  return (
    <dl className="grid gap-3 text-sm">
      <div className="grid grid-cols-[1rem_1fr] gap-x-2.5">
        <Instagram aria-hidden className="row-span-2 mt-0.5 size-4 text-brand-red" />
        <dt className="text-xs text-muted-foreground">Automatic Post</dt>
        <dd className="font-medium">Até {details.instagram} contas do Instagram</dd>
      </div>
      <div className="grid grid-cols-[1rem_1fr] gap-x-2.5">
        <TrendingUp aria-hidden className="row-span-3 mt-0.5 size-4 text-brand-red" />
        <dt className="text-xs text-muted-foreground">Traqueamento avançado</dt>
        <dd className="font-medium">Até {details.ads} contas de anúncio</dd>
        <dd className="text-xs text-muted-foreground">Meta Ads e Google Ads</dd>
      </div>
      <div className="grid grid-cols-[1rem_1fr] gap-x-2.5">
        <Send aria-hidden className="row-span-2 mt-0.5 size-4 text-brand-red" />
        <dt className="text-xs text-muted-foreground">Telegram Sync</dt>
        <dd className="font-medium">Até {details.telegram} contas do Telegram</dd>
      </div>
    </dl>
  );
}

function PaymentInstructions({
  payment,
  method,
}: {
  payment: { code?: string; image?: string; expiresAt?: string };
  method: BillingMethod;
}) {
  const [copy, setCopy] = useState("");
  const automatic = method === "pix_automatico";
  return (
    <div className={checkoutPanel + " mx-auto grid max-w-2xl gap-5 sm:gap-6"}>
      <div className="text-center">
        <ScanLine aria-hidden className="mx-auto mb-3 size-6 text-brand-red" />
        <h3 className="text-lg font-semibold">
          {automatic ? "Autorize no app do seu banco" : "Pague no app do seu banco"}
        </h3>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">
          {payment.image
            ? "No app do banco, abra o Pix e escaneie o QR Code com a câmera."
            : payment.code
              ? "Copie o código e cole na área Pix do seu banco."
              : "O QR Code ainda está indisponível. Atualize a assinatura e tente novamente."}
          {automatic &&
            payment.image &&
            " Confira os dados e confirme a autorização do Pix Automático."}
        </p>
      </div>
      {payment.image && (
        <img
          className="mx-auto aspect-square w-full max-w-72 rounded-xl bg-white object-contain p-3 ring-4 ring-border"
          width={320}
          height={320}
          alt="QR Code do pagamento Pix"
          src={payment.image}
          referrerPolicy="no-referrer"
        />
      )}
      <div className="mx-auto w-full min-w-0 max-w-md space-y-4">
        {payment.code && (
          <div className="space-y-2">
            <label className="block space-y-2 text-sm font-medium">
              <span>Pix Copia e Cola</span>
              <input
                className={checkoutField + " font-mono text-xs"}
                readOnly
                value={payment.code}
                onFocus={(event) => event.target.select()}
              />
            </label>
            <button
              type="button"
              className={primary + " w-full justify-center! " + focusRing}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(payment.code ?? "");
                  setCopy("Código copiado.");
                } catch {
                  setCopy("Selecione e copie o código acima.");
                }
              }}
            >
              <Copy className="size-4" aria-hidden /> Copiar código Pix
            </button>
            <p className="text-sm text-muted-foreground" role="status">
              {copy}
            </p>
          </div>
        )}
        {payment.expiresAt && (
          <p className="text-sm text-muted-foreground">Pix válido até {day(payment.expiresAt)}.</p>
        )}
      </div>
    </div>
  );
}

function SubscriptionPage() {
  const access = usePlatformAccess();
  if (access.user) {
    return (
      <AppShell>
        <main className="mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-10">
          <div>
            {access.isLoading ? (
              <p role="status">Carregando sua conta…</p>
            ) : access.status === "unverified" ? (
              <p>Confirme seu e-mail para assinar.</p>
            ) : access.isError ? (
              <p role="alert">Não foi possível verificar sua conta. Tente novamente.</p>
            ) : (
              <SubscriptionDetails key={access.user.id} user={access.user.id} />
            )}
          </div>
        </main>
      </AppShell>
    );
  }
  return (
    <div className="launch-site">
      <header className="launch-top launch-wrap launch-top-static">
        <PublicBrand />
      </header>
      <main className="mx-auto max-w-2xl px-5 py-12">
        <h1 className="mb-6 text-3xl font-semibold">Assinatura do Mousefy</h1>
        {access.isLoading ? (
          <p role="status">Carregando sua conta…</p>
        ) : (
          <Link to="/" hash="acesso" className={primary}>
            Entrar ou criar conta
          </Link>
        )}
      </main>
    </div>
  );
}

type AvailablePlan = Awaited<ReturnType<typeof getMousefyPlans>>[number];

function PlanBenefits({ details }: { details: (typeof planDetails)[string] | undefined }) {
  const benefits: { label: string; note?: string; emphasis?: boolean }[] = [
    { label: "Traqueamento do Facebook", note: "Meta Ads e Google Ads" },
    ...(details ? [{ label: `Até ${details.ads} contas de anúncio`, emphasis: true }] : []),

    ...(details
      ? [
          { label: `${details.pixels} pixels de conversão`, emphasis: true },
          { label: `${details.webhooks} webhooks de vendas`, emphasis: true },
          {
            label: `Até ${details.telegram} contas do Telegram`,
            note: "Telegram Sync",
            emphasis: true,
          },
          {
            label: `Até ${details.instagram} contas do Instagram`,
            note: "Automatic Post",
            emphasis: true,
          },
          { label: `${details.stories} Stories agendados`, emphasis: true },
          { label: `${details.queue} publicações na fila`, emphasis: true },
        ]
      : []),
    { label: "Histórico de publicações" },
    {
      label: "Acesso a todas as ferramentas",
      note: "Uso livre dentro dos limites de cada integração",
    },
  ];
  return (
    <ul className="plan-benefits">
      {benefits.map(({ label, note, emphasis }) => (
        <li key={label}>
          <Check aria-hidden size={17} strokeWidth={2.5} />
          <div>
            {emphasis ? <strong>{label}</strong> : <span>{label}</span>}
            {note && <small>{note}</small>}
          </div>
        </li>
      ))}
    </ul>
  );
}

function PlanComparison({
  entries,
  renderAction,
}: {
  entries: AvailablePlan[];
  renderAction?: (entry: AvailablePlan, name: string, featured: boolean) => ReactNode;
}) {
  return (
    <div className="space-y-6">
      <header className="operate-heading">
        <div>
          <h1>Compare os planos</h1>
          <p>
            Escolha pelo número de contas que sua equipe usa. Todos os planos incluem as ferramentas
            da Mousefy.
          </p>
        </div>
      </header>
      <div className="plan-grid grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {entries.map((entry) => {
          const details = planDetails[entry.token];
          const name = details?.name ?? entry.name;
          const featured = name === "Pro";
          return (
            <article
              key={entry.token}
              className={`plan-option group relative flex min-w-0 flex-col rounded-2xl border p-4 shadow-lg shadow-black/10 transition-[transform,border-color] duration-200 motion-safe:hover:-translate-y-1 motion-reduce:transition-none sm:p-5 xl:row-span-4 xl:grid xl:grid-rows-subgrid xl:gap-y-0 ${
                featured
                  ? "border-brand-red/65 bg-card [background-image:linear-gradient(155deg,color-mix(in_srgb,var(--brand-red)_13%,transparent),transparent_40%)]"
                  : "border-border bg-card hover:border-brand-red/45"
              }`}
            >
              <div className="flex flex-1 flex-col xl:block">
                {featured && <span className="plan-highlight">Para equipes</span>}
                <h2 className="text-2xl font-semibold tracking-tight">{name}</h2>
                {details && (
                  <p className="mt-1.5 mb-4 text-sm leading-5 text-muted-foreground">
                    {details.pitch}
                  </p>
                )}
              </div>
              <div className="mt-2 xl:mt-0">
                <p className="plan-price font-display leading-tight font-bold">
                  {money(entry.amount)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">A cada {entry.days} dias</p>
                {entry.methods.includes("credit_card") && (
                  <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                    <CreditCard className="size-4" aria-hidden /> Cartão recorrente disponível
                  </p>
                )}
              </div>
              <PlanBenefits details={details} />
              {renderAction?.(entry, name, featured)}
            </article>
          );
        })}
      </div>
    </div>
  );
}

function AdminPlans({ user }: { user: string }) {
  const plans = useQuery({
    queryKey: ["mousefy-plans", user],
    queryFn: () => getMousefyPlans(),
    staleTime: 60_000,
  });
  return (
    <div className="space-y-6">
      <p className="flex items-center gap-3 text-sm text-muted-foreground">
        <CircleCheck aria-hidden className="size-5 shrink-0 text-success" />
        Acesso de administrador. Todas as ferramentas e conexões estão disponíveis sem limite de
        plano.
      </p>
      {plans.isPending ? (
        <p role="status">Consultando os planos…</p>
      ) : plans.data?.length ? (
        <PlanComparison entries={plans.data} />
      ) : (
        <p role="status">A comparação de planos está indisponível no momento.</p>
      )}
    </div>
  );
}

function SubscriptionDetails({ user }: { user: string }) {
  const access = usePlatformAccess();
  if (access.status === "admin") return <AdminPlans user={user} />;
  return <CustomerSubscription user={user} />;
}

function CustomerSubscription({ user }: { user: string }) {
  const access = usePlatformAccess();
  const client = useQueryClient();
  const [plan, setPlan] = useState("");
  const [method, setMethod] = useState<BillingMethod>("pix_automatico");
  const [accepted, setAccepted] = useState<BillingMethod[]>();
  const [message, setMessage] = useState("");
  const [action, setAction] = useState<Action>();
  const [reason, setReason] = useState("");
  const subscriptionKey = ["mousefy-subscription", user];
  const subscription = useQuery({
    queryKey: subscriptionKey,
    queryFn: () => getMousefySubscription(),
    refetchInterval: 12_000,
  });
  const current = subscription.data;
  const canEnroll =
    access.status !== "denied" && (!current || current.closed || !current.hasSubscription);
  const plans = useQuery({
    queryKey: ["mousefy-plans", user],
    queryFn: () => getMousefyPlans(),
    enabled: subscription.isSuccess && canEnroll,
    staleTime: 60_000,
  });
  const canPayRenewal =
    !!current?.hasSubscription &&
    !current.closed &&
    current.method === "qr_code" &&
    current.paymentStatus !== "aguardando";
  const renewal = useQuery({
    queryKey: ["mousefy-renewal", user, current?.paymentStatus, current?.nextChargeAt],
    queryFn: async () => {
      let page = 1;
      let lastPage: number;
      do {
        const result = await getMousefyCharges({ data: page++ });
        const payable = result.charges.find(({ payment }) => payment?.image || payment?.code);
        if (payable?.payment) return payable;
        lastPage = result.lastPage;
      } while (page <= lastPage);
      return null;
    },
    enabled: canPayRenewal,
    staleTime: 30_000,
  });
  const selected = plans.data?.find((entry) => entry.token === plan);
  const selectedDetails = selected && planDetails[selected.token];
  const checkoutHeading = useRef<HTMLHeadingElement>(null);
  const planButtons = useRef<Record<string, HTMLButtonElement | null>>({});
  const returnPlan = useRef("");
  const awaitingPayment =
    !!current?.hasSubscription && !current.closed && current.paymentStatus === "aguardando";
  const availableMethods = accepted ?? selected?.methods ?? [];
  const methods = methodOrder.filter((item) => availableMethods.includes(item));
  const showingCheckout = !!selected && canEnroll;
  useEffect(() => {
    if (showingCheckout || awaitingPayment) {
      checkoutHeading.current?.focus();
    } else if (returnPlan.current) {
      planButtons.current[returnPlan.current]?.focus();
      returnPlan.current = "";
    }
  }, [showingCheckout, awaitingPayment]);
  const refresh = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: subscriptionKey }),
      client.invalidateQueries({ queryKey: ["mousefy-renewal", user] }),
      access.refresh(),
    ]);
  };
  const enrollment = useMutation({
    mutationFn: enrollMousefy,
    onSuccess: async (data) => {
      if ("error" in data && data.error) {
        if ("acceptedMethods" in data && data.acceptedMethods) {
          setAccepted(data.acceptedMethods);
          setMethod(data.acceptedMethods[0] ?? "pix_automatico");
        }
        setMessage(data.error);
        await client.invalidateQueries({ queryKey: ["mousefy-plans", user] });
      } else {
        if ("checkoutUrl" in data && data.checkoutUrl) {
          window.location.assign(data.checkoutUrl);
          return;
        }
        if ("subscription" in data && data.subscription?.hasSubscription) {
          client.setQueryData(subscriptionKey, data.subscription);
        }
        await refresh();
      }
    },
    onError: () =>
      setMessage("Não foi possível concluir a adesão. Confira os dados e tente novamente."),
  });
  const change = useMutation({
    mutationFn: changeMousefySubscription,
    onSuccess: async () => {
      setAction(undefined);
      setReason("");
      await refresh();
    },
    onError: () =>
      setMessage("Não foi possível concluir a alteração. Tente a mesma operação novamente."),
  });
  const busy = enrollment.isPending || change.isPending;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !selected || !methods.includes(method)) return;
    setMessage("");
    const form = new FormData(event.currentTarget);
    enrollment.mutate({
      data: {
        plan: selected.token,
        amount: selected.amount,
        days: selected.days,
        ...(method === "credit_card"
          ? { method }
          : {
              method,
              name: String(form.get("name")),
              document: String(form.get("document")),
              abandonHostedCheckout: form.has("abandon-hosted-checkout"),
            }),
      },
    });
  }

  if (subscription.isPending) return <p role="status">Consultando a assinatura…</p>;
  if (subscription.isError) return <p role="alert">Não foi possível consultar a assinatura.</p>;

  return (
    <div className="space-y-6">
      {access.status === "free" && access.expiresAt && (
        <section className={checkoutPanel + " space-y-2"} aria-label="Fim do acesso de teste">
          <h2 className="text-lg font-semibold">
            {Date.parse(access.expiresAt) <= Date.now() + access.offsetMs
              ? "Seu período grátis terminou"
              : "Seu acesso de teste foi encerrado"}
          </h2>
          <p className="text-sm text-muted-foreground">
            Você pode continuar navegando pelo painel. Escolha um plano para voltar a usar as ferramentas.
          </p>
        </section>
      )}
      {current?.hasSubscription && (
        <section className={checkoutPanel + " space-y-5"} aria-label="Estado da assinatura">
          <h2
            className="text-xl font-semibold focus:outline-none sm:text-2xl"
            ref={awaitingPayment ? checkoutHeading : undefined}
            tabIndex={awaitingPayment ? -1 : undefined}
          >
            {current.closed
              ? current.status === "cancelled"
                ? "Assinatura cancelada"
                : "Assinatura encerrada"
              : current.status === "suspended"
                ? current.manuallySuspended
                  ? "Assinatura pausada"
                  : "Assinatura suspensa pela SyncPay"
                : (paymentLabels[current.paymentStatus] ?? "Processando")}
          </h2>
          <p className="text-sm text-muted-foreground">
            {names[current.method]}
            {current.nextChargeAt && " · Vencimento: " + day(current.nextChargeAt)}
            {current.method === "credit_card" &&
              !current.closed &&
              " · Renovação automática no cartão"}
          </p>
          {current.paymentStatus === "pendente" && !current.closed && (
            <p>
              O acesso pode continuar durante os sete dias corridos após o vencimento, no horário de
              São Paulo.
            </p>
          )}
          {awaitingPayment && (
            <div className="space-y-4">
              {current.method === "credit_card" ? (
                <p role="status">
                  {current.payment?.cardDeclined
                    ? "O cartão foi recusado. Confira o estado da assinatura antes de fazer outra adesão."
                    : "Estamos aguardando a confirmação do cartão pela SyncPay."}
                </p>
              ) : (
                <PaymentInstructions
                  key={current.payment?.code}
                  payment={current.payment ?? {}}
                  method={current.method}
                />
              )}
              <p
                role="status"
                className="flex items-center justify-center gap-2 text-sm text-muted-foreground"
              >
                <LoaderCircle aria-hidden className="size-4 shrink-0 motion-safe:animate-spin" />
                Vamos atualizar esta tela assim que o pagamento for confirmado.
              </p>
            </div>
          )}
          {canPayRenewal && renewal.data?.payment && (
            <div className="space-y-3">
              <p className="text-center text-sm font-semibold">
                Pix da renovação · {money(renewal.data.amount)}
              </p>
              <PaymentInstructions
                key={renewal.data.payment.code}
                payment={renewal.data.payment}
                method="qr_code"
              />
            </div>
          )}
          {canPayRenewal && renewal.isError && (
            <p role="alert">Não foi possível consultar o Pix da renovação. Tente atualizar.</p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button} onClick={() => void refresh()}>
              Atualizar
            </button>
            {access.status === "approved" && (
              <Link className={primary} to="/painel">
                Abrir painel
              </Link>
            )}
            {!current.closed && (
              <>
                <button
                  type="button"
                  className={button}
                  disabled={busy}
                  onClick={() => {
                    setMessage("");
                    setAction(current.status === "suspended" ? "reactivate" : "suspend");
                  }}
                >
                  {current.status === "suspended" ? "Retomar" : "Pausar"}
                </button>
                <button
                  type="button"
                  className={button}
                  disabled={busy}
                  onClick={() => {
                    setMessage("");
                    setAction("cancel");
                  }}
                >
                  Cancelar assinatura
                </button>
              </>
            )}
          </div>
          {action && !current.closed && (
            <form
              className="space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                setMessage("");
                change.mutate({ data: action === "cancel" ? { action, reason } : { action } });
              }}
            >
              <p>
                {action === "cancel"
                  ? "O cancelamento encerra esta assinatura e a cobrança recorrente."
                  : action === "suspend"
                    ? "A pausa suspende o acesso da assinatura."
                    : "Ao retomar, os ciclos de cobrança voltam a seguir o plano."}
              </p>
              {action === "cancel" && (
                <label className="block space-y-1">
                  <span>Motivo do cancelamento</span>
                  <input
                    className={field}
                    required
                    minLength={3}
                    maxLength={250}
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                  />
                </label>
              )}
              <div className="flex flex-wrap gap-2">
                <button className={primary} disabled={busy}>
                  Confirmar{" "}
                  {action === "cancel"
                    ? "cancelamento"
                    : action === "suspend"
                      ? "pausa"
                      : "retomada"}
                </button>
                <button
                  type="button"
                  className={button}
                  disabled={busy}
                  onClick={() => setAction(undefined)}
                >
                  Voltar
                </button>
              </div>
            </form>
          )}
        </section>
      )}
      {current?.hostedPlan && (
        <p role="status" className={checkoutPanel}>
          Você iniciou um checkout na SyncPay. Se já pagou, aguarde a confirmação. Se ainda não
          pagou, você pode escolher outro plano ou mudar a forma de pagamento.
        </p>
      )}
      {canEnroll && (
        <section className="space-y-4" aria-label="Planos">
          {plans.isPending ? (
            <p role="status">Consultando os planos…</p>
          ) : plans.isError ? (
            <p role="alert">Os planos estão temporariamente indisponíveis.</p>
          ) : !plans.data.length ? (
            <p>Nenhum plano disponível para adesão agora.</p>
          ) : (
            <form className="space-y-4" onSubmit={submit}>
              {!selected ? (
                <>
                  <PlanComparison
                    entries={plans.data}
                    renderAction={(entry, name, featured) => (
                      <button
                        ref={(node) => {
                          planButtons.current[entry.token] = node;
                        }}
                        type="button"
                        disabled={busy}
                        aria-label={`Selecionar plano ${name} — ${money(entry.amount)}`}
                        className={`inline-flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm font-semibold transition-colors disabled:opacity-50 motion-reduce:transition-none ${focusRing} ${
                          featured
                            ? "border-transparent bg-primary text-primary-foreground hover:bg-primary/85"
                            : "border-border bg-background/75 hover:border-brand-red/55 hover:text-brand-red"
                        }`}
                        onClick={() => {
                          setPlan(entry.token);
                          setAccepted(undefined);
                          setMethod(
                            current?.hostedPlan && entry.methods.includes("credit_card")
                              ? "credit_card"
                              : (entry.methods[0] ?? "pix_automatico"),
                          );
                          setMessage("");
                        }}
                      >
                        Selecionar plano
                        <ArrowRight
                          aria-hidden
                          className="size-4 shrink-0 transition-transform motion-safe:group-hover:translate-x-0.5 motion-reduce:transition-none"
                        />
                      </button>
                    )}
                  />
                  <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <LockKeyhole aria-hidden className="size-4 shrink-0 text-brand-red" />
                    Seu acesso é liberado após a confirmação do primeiro pagamento.
                  </p>
                </>
              ) : (
                <div className="mx-auto max-w-5xl space-y-5">
                  <button
                    type="button"
                    className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-2 text-sm font-medium text-muted-foreground hover:text-foreground disabled:opacity-50 ${focusRing}`}
                    disabled={busy}
                    onClick={() => {
                      returnPlan.current = plan;
                      setPlan("");
                      setAccepted(undefined);
                      setMessage("");
                    }}
                  >
                    <ArrowLeft className="size-4" aria-hidden /> Voltar aos planos
                  </button>
                  <header className="pb-2">
                    <h1
                      ref={checkoutHeading}
                      tabIndex={-1}
                      className="font-display text-3xl font-semibold tracking-tight focus:outline-none sm:text-4xl"
                    >
                      Finalizar assinatura
                    </h1>
                    <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">
                      Escolha como pagar e comece a usar todas as ferramentas assim que o pagamento
                      for confirmado.
                    </p>
                  </header>
                  <div className="grid gap-5 md:grid-cols-[minmax(0,1.35fr)_minmax(17rem,1fr)] md:items-start">
                    <aside
                      className={
                        "min-w-0 space-y-5 rounded-2xl border border-border bg-card p-5 sm:p-6 md:sticky md:top-6 md:col-start-2 md:row-start-1"
                      }
                      aria-label="Resumo do plano"
                    >
                      <div className="flex items-center gap-3 border-b border-border pb-5">
                        <img
                          src={BRAND_MARK}
                          alt=""
                          width={44}
                          height={44}
                          className="size-11 rounded-xl"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-muted-foreground">{BRAND_NAME}</p>
                          <h2 className="font-display text-xl leading-tight font-semibold">
                            {selectedDetails?.name ?? selected.name}
                          </h2>
                        </div>
                      </div>
                      <dl>
                        <dt className="text-sm text-muted-foreground">Valor da assinatura</dt>
                        <dd className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-1">
                          <strong className="font-display text-3xl font-semibold tracking-tight tabular-nums">
                            {money(selected.amount)}
                          </strong>
                          <span className="text-sm text-muted-foreground">
                            a cada {selected.days} dias
                          </span>
                        </dd>
                      </dl>
                      <p className="flex items-center gap-2 border-t border-border pt-4 text-sm font-medium">
                        <CircleCheck aria-hidden className="size-4 shrink-0 text-emerald-400" />
                        Acesso a todas as ferramentas
                      </p>
                      {selectedDetails && (
                        <div className="hidden md:block">
                          <PlanLimits details={selectedDetails} />
                        </div>
                      )}
                      <p className="flex items-start gap-2 border-t border-border pt-4 text-xs leading-5 text-muted-foreground">
                        <LockKeyhole
                          className="mt-0.5 size-4 shrink-0 text-brand-red"
                          aria-hidden
                        />
                        O acesso é liberado quando o primeiro pagamento for confirmado.
                      </p>
                    </aside>
                    <section
                      className={
                        checkoutPanel + " flex min-w-0 flex-col gap-6 md:col-start-1 md:row-start-1"
                      }
                      aria-label="Dados e forma de pagamento"
                    >
                      <fieldset className="grid min-w-0 gap-2" disabled={busy}>
                        <legend className="mb-3 w-full border-t border-border pt-5 text-base font-semibold">
                          Como você quer pagar?
                        </legend>
                        {methods.map((item) => {
                          const Icon = methodIcons[item];
                          return (
                            <label
                              key={item}
                              className="flex min-h-14 cursor-pointer items-start gap-3 rounded-xl border border-border bg-background/75 p-3 transition-colors hover:border-brand-red/45 has-checked:border-brand-red/80 has-checked:bg-brand-red/7 has-disabled:cursor-not-allowed motion-reduce:transition-none"
                            >
                              <input
                                type="radio"
                                name="billing-method"
                                className={`mt-1 size-4 shrink-0 accent-primary ${focusRing}`}
                                checked={method === item}
                                onChange={() => {
                                  setMethod(item);
                                  setMessage("");
                                }}
                              />
                              <Icon className="mt-0.5 size-5 shrink-0 text-brand-red" aria-hidden />
                              <span className="min-w-0">
                                <span className="block text-sm font-semibold">{names[item]}</span>
                                <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">
                                  {methodDescriptions[item]}
                                </span>
                              </span>
                            </label>
                          );
                        })}
                        {!methods.length && (
                          <p role="status">Nenhuma forma de pagamento disponível.</p>
                        )}
                      </fieldset>
                      {method !== "credit_card" && methods.includes(method) && (
                        <div className="space-y-3">
                          <h2 className="text-base font-semibold">Dados de cobrança</h2>
                          <p className="text-sm text-muted-foreground">
                            Use os dados da pessoa ou empresa responsável pelo pagamento.
                          </p>
                          <div className="grid gap-4">
                            <label className="block space-y-1.5 text-sm font-medium">
                              <span>Nome completo ou razão social</span>
                              <input
                                className={checkoutField}
                                name="name"
                                minLength={3}
                                maxLength={150}
                                required
                                autoComplete="name"
                                disabled={busy}
                              />
                            </label>
                            <label className="block space-y-1.5 text-sm font-medium">
                              <span>CPF ou CNPJ</span>
                              <input
                                className={checkoutField}
                                name="document"
                                inputMode="numeric"
                                minLength={11}
                                maxLength={18}
                                required
                                aria-describedby="mousefy-document-hint"
                                autoComplete="off"
                                disabled={busy}
                              />
                            </label>
                          </div>
                          <p
                            className="text-xs leading-5 text-muted-foreground"
                            id="mousefy-document-hint"
                          >
                            A SyncPay usa esses dados para processar o pagamento e vincular a
                            assinatura à sua conta.
                          </p>
                        </div>
                      )}
                      {method === "credit_card" && methods.includes(method) && (
                        <div className="flex items-start gap-2.5 rounded-xl border border-border bg-background/60 p-3">
                          <LockKeyhole
                            className="mt-0.5 size-4 shrink-0 text-brand-red"
                            aria-hidden
                          />
                          <p className="text-sm leading-5 text-muted-foreground">
                            Na SyncPay, selecione o plano de {money(selected.amount)} e preencha
                            seus dados uma única vez. Use o e-mail da sua conta Mousefy
                            <strong className="block break-all font-medium text-foreground">
                              {access.user?.email}
                            </strong>
                          </p>
                        </div>
                      )}
                      {current?.hostedPlan &&
                        method !== "credit_card" &&
                        methods.includes(method) && (
                          <label className="flex items-start gap-3 rounded-xl border border-border p-3 text-sm">
                            <input
                              type="checkbox"
                              required
                              name="abandon-hosted-checkout"
                              className={`mt-1 size-4 shrink-0 accent-primary ${focusRing}`}
                              disabled={busy}
                            />
                            <span>
                              Confirmo que ainda não paguei na SyncPay e vou fechar a página de
                              cartão antes de gerar o Pix.
                            </span>
                          </label>
                        )}
                      {message && (
                        <p
                          role="alert"
                          className="rounded-xl border border-brand-red/30 bg-brand-red/8 p-3 text-sm text-brand-red"
                        >
                          {message}
                        </p>
                      )}
                      <button
                        type="submit"
                        className={`${primary} min-h-13! w-full justify-center! gap-2 ${focusRing}`}
                        disabled={busy || !methods.includes(method)}
                      >
                        {busy ? (
                          <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden />
                        ) : method === "credit_card" ? (
                          <CreditCard className="size-4" aria-hidden />
                        ) : (
                          <ScanLine className="size-4" aria-hidden />
                        )}
                        {method === "credit_card"
                          ? busy
                            ? "Abrindo a SyncPay…"
                            : "Pagar com cartão"
                          : busy
                            ? "Gerando Pix…"
                            : "Gerar Pix"}
                      </button>
                    </section>
                  </div>
                </div>
              )}
            </form>
          )}
        </section>
      )}
      {access.status === "denied" && !current?.hasSubscription && (
        <p>Seu cadastro está indisponível para adesão.</p>
      )}
      {message && !selected && <p role="alert">{message}</p>}
    </div>
  );
}
