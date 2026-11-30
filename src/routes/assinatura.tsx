// From Uiverse.io by zanina-yassine - https://uiverse.io/zanina-yassine/angry-shrimp-34
// MIT License, Copyright (c) zanina-yassine (Yassine Zanina)
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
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
  pix_automatico: "Autorize no banco uma vez. Os próximos ciclos são debitados automaticamente.",
  qr_code: "Você confirma um novo pagamento no banco a cada ciclo.",
  credit_card: "A SyncPay cobra automaticamente no cartão a cada ciclo.",
};
const planDetails: Record<
  string,
  { name: string; pitch: string; instagram: string; ads: number; telegram: number }
> = {
  "b51f6f0f-4d23-48c8-a2e7-1037849aa8a9": {
    name: "Essencial",
    pitch: "Centralize as publicações e acompanhe suas primeiras campanhas.",
    instagram: "50",
    ads: 3,
    telegram: 3,
  },
  "26a29855-68aa-4a80-bd53-2200ce44c471": {
    name: "Crescimento",
    pitch: "Ganhe espaço para mais perfis e campanhas conforme sua operação cresce.",
    instagram: "100",
    ads: 5,
    telegram: 5,
  },
  "44aa1915-be2f-4b0c-b386-7b75181c23eb": {
    name: "Pro",
    pitch: "Organize mais perfis e contas de anúncio na rotina de uma equipe.",
    instagram: "150",
    ads: 8,
    telegram: 8,
  },
  "66b2964c-c281-4c8c-b902-ced6d567bcbd": {
    name: "Escala",
    pitch: "Reúna um volume alto de perfis e campanhas na mesma operação.",
    instagram: "1.000",
    ads: 15,
    telegram: 15,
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

function CardFrame({ url, onToken }: { url: string; onToken: (token: string) => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(440);
  const [message, setMessage] = useState("Carregando formulário seguro da SyncPay…");

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setMessage("O formulário demorou para carregar. Você pode tentar novamente ou escolher Pix.");
    }, 10_000);
    const receive = (event: MessageEvent) => {
      if (
        event.origin !== "https://app.syncpayments.com.br" ||
        event.source !== frame.current?.contentWindow
      )
        return;
      const data = event.data;
      if (data?.source !== "syncpay-embed") return;
      if (data.type === "ready") {
        window.clearTimeout(timeout);
        setMessage("");
      }
      if (
        data.type === "resize" &&
        typeof data.height === "number" &&
        Number.isFinite(data.height)
      ) {
        setHeight(Math.max(220, Math.min(900, Math.ceil(data.height))));
      }
      if (
        data.type === "token" &&
        data.method === "card" &&
        typeof data.token === "string" &&
        /^card_token\.[^\s]+$/.test(data.token) &&
        data.token.length <= 8192
      ) {
        onToken(data.token);
      }
      if (data.type === "error") {
        window.clearTimeout(timeout);
        setMessage(
          data.code === "tokenize_failed"
            ? "Confira os dados do cartão e tente novamente no formulário."
            : "O formulário da SyncPay está indisponível. Você pode escolher Pix.",
        );
      }
    };
    if (new URL(url).searchParams.get("parent_origin") !== window.location.origin) {
      window.clearTimeout(timeout);
      setMessage("O cartão está indisponível neste endereço. Você pode escolher Pix.");
      return;
    }
    window.addEventListener("message", receive);
    if (frame.current) frame.current.src = url;
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener("message", receive);
    };
  }, [url, onToken]);

  return (
    <div className="space-y-2">
      {message && (
        <p role="status" className="text-sm text-muted-foreground">
          {message}
        </p>
      )}
      <iframe
        ref={frame}
        title="Formulário de cartão da SyncPay"
        height={height}
        className="w-full border-0"
      />
    </div>
  );
}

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

function SubscriptionDetails({ user }: { user: string }) {
  const access = usePlatformAccess();
  if (access.status === "admin") {
    return (
      <section className={checkoutPanel + " space-y-2"}>
        <h1 className="font-display text-2xl font-semibold">Acesso de administrador</h1>
        <p className="text-sm text-muted-foreground">
          Todas as ferramentas e conexões estão disponíveis sem limite de plano.
        </p>
      </section>
    );
  }
  return <CustomerSubscription user={user} />;
}

function CustomerSubscription({ user }: { user: string }) {
  const access = usePlatformAccess();
  const client = useQueryClient();
  const [plan, setPlan] = useState("");
  const [method, setMethod] = useState<BillingMethod>("pix_automatico");
  const [cardToken, setCardToken] = useState("");
  const [frameVersion, setFrameVersion] = useState(0);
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
  const methods = accepted ?? selected?.methods ?? [];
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
        if (cardToken && !("retrySameAttempt" in data && data.retrySameAttempt)) {
          setCardToken("");
          setFrameVersion((value) => value + 1);
        }
        setMessage(data.error);
        await client.invalidateQueries({ queryKey: ["mousefy-plans", user] });
      } else {
        setCardToken("");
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
    if (busy || !selected || !methods.includes(method) || (method === "credit_card" && !cardToken))
      return;
    setMessage("");
    const form = new FormData(event.currentTarget);
    enrollment.mutate({
      data: {
        plan: selected.token,
        method,
        amount: selected.amount,
        days: selected.days,
        name: String(form.get("name")),
        document: String(form.get("document")),
        ...(method === "credit_card" ? { cardToken, phone: String(form.get("phone")) } : {}),
      },
    });
  }

  if (subscription.isPending) return <p role="status">Consultando a assinatura…</p>;
  if (subscription.isError) return <p role="alert">Não foi possível consultar a assinatura.</p>;

  return (
    <div className="space-y-6">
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
                  <header className="isolate overflow-hidden rounded-2xl border border-border bg-card px-5 py-7 [background-image:radial-gradient(ellipse_at_top_right,color-mix(in_srgb,var(--brand-red)_18%,transparent),transparent_66%)] sm:px-8 sm:py-9">
                    <h1 className="max-w-3xl font-display text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
                      O Mousefy no ritmo da sua operação.
                    </h1>
                    <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground sm:text-base">
                      Agende publicações, acompanhe suas campanhas e cuide das suas contas do
                      Telegram no Mousefy. Escolha pelo número de contas que você precisa conectar.
                    </p>
                  </header>
                  <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    {plans.data.map((entry) => {
                      const details = planDetails[entry.token];
                      const name = details?.name ?? entry.name;
                      const featured = name === "Pro";
                      return (
                        <article
                          key={entry.token}
                          className={`group flex min-w-0 flex-col rounded-2xl border p-4 shadow-lg shadow-black/10 transition-[transform,border-color] duration-200 motion-safe:hover:-translate-y-1 motion-reduce:transition-none sm:p-5 xl:row-span-5 xl:grid xl:grid-rows-subgrid xl:gap-y-0 ${
                            featured
                              ? "border-brand-red/65 bg-card [background-image:linear-gradient(155deg,color-mix(in_srgb,var(--brand-red)_13%,transparent),transparent_40%)]"
                              : "border-border bg-card hover:border-brand-red/45"
                          }`}
                        >
                          <div className="flex flex-1 flex-col xl:block">
                            <h2 className="text-lg font-semibold tracking-tight">{name}</h2>
                            {details && (
                              <p className="mt-1.5 mb-4 text-sm leading-5 text-muted-foreground">
                                {details.pitch}
                              </p>
                            )}
                          </div>
                          <div className="mt-2 xl:mt-0">
                            <p className="whitespace-nowrap font-display text-[clamp(1.6rem,2.3vw,2rem)] leading-tight font-bold tracking-tight tabular-nums">
                              {money(entry.amount)}
                            </p>
                            <p className="mt-1 text-xs text-muted-foreground">
                              A cada {entry.days} dias
                            </p>
                            {entry.methods.includes("credit_card") && (
                              <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                                <CreditCard className="size-4" aria-hidden /> Cartão recorrente
                                disponível
                              </p>
                            )}
                          </div>
                          <div className="mt-4 border-y border-border py-4">
                            {details && <PlanLimits details={details} />}
                          </div>
                          <p className="my-4 flex items-center gap-2 text-xs font-semibold">
                            <CircleCheck aria-hidden className="size-4 shrink-0 text-emerald-400" />
                            Acesso a todas as ferramentas
                          </p>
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
                              setCardToken("");
                              setMethod(entry.methods[0] ?? "pix_automatico");
                              setMessage("");
                            }}
                          >
                            Selecionar plano
                            <ArrowRight
                              aria-hidden
                              className="size-4 shrink-0 transition-transform motion-safe:group-hover:translate-x-0.5 motion-reduce:transition-none"
                            />
                          </button>
                        </article>
                      );
                    })}
                  </div>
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
                  <header className="border-b border-border pb-5">
                    <h1
                      ref={checkoutHeading}
                      tabIndex={-1}
                      className="font-display text-3xl font-semibold tracking-tight focus:outline-none sm:text-4xl"
                    >
                      Finalizar assinatura
                    </h1>
                    <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">
                      Preencha os dados e escolha a forma de pagamento disponível para este plano.
                    </p>
                  </header>
                  <div className="grid gap-5 md:grid-cols-[minmax(0,1.25fr)_minmax(16rem,1fr)] md:items-start">
                    <aside
                      className={
                        checkoutPanel +
                        " min-w-0 space-y-4 border-t-brand-red md:col-start-2 md:row-start-1"
                      }
                      aria-label="Resumo do plano"
                    >
                      <div>
                        <h2 className="text-sm font-medium text-muted-foreground">
                          Resumo do plano
                        </h2>
                        <p className="mt-2 text-xl font-semibold">
                          {selectedDetails?.name ?? selected.name}
                        </p>
                        <p className="mt-1 text-sm text-muted-foreground">
                          <strong className="mr-1 whitespace-nowrap text-2xl font-semibold tracking-tight text-foreground">
                            {money(selected.amount)}
                          </strong>{" "}
                          a cada {selected.days} dias
                        </p>
                      </div>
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
                      <div className="space-y-3">
                        <h2 className="text-base font-semibold">Dados de cobrança</h2>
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
                          A SyncPay recebe seu nome, e-mail e CPF ou CNPJ para processar a cobrança.
                        </p>
                      </div>
                      <fieldset className="grid min-w-0 gap-2" disabled={busy}>
                        <legend className="mb-3 w-full border-t border-border pt-5 text-base font-semibold">
                          Como você quer pagar?
                        </legend>
                        {methods.map((item) => (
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
                                setCardToken("");
                                setMethod(item);
                                setMessage("");
                              }}
                            />
                            <span>
                              <span className="block text-sm font-semibold">{names[item]}</span>
                              <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">
                                {methodDescriptions[item]}
                              </span>
                            </span>
                          </label>
                        ))}
                        {!methods.length && (
                          <p role="status">Nenhuma forma de pagamento disponível.</p>
                        )}
                      </fieldset>
                      {method === "credit_card" && selected.cardFrameUrl && (
                        <div className="space-y-4">
                          <label className="block space-y-1.5 text-sm font-medium">
                            <span>Telefone com DDD</span>
                            <input
                              className={checkoutField}
                              name="phone"
                              type="tel"
                              autoComplete="tel"
                              minLength={10}
                              maxLength={22}
                              required
                              disabled={busy}
                            />
                          </label>
                          <p className="text-sm text-muted-foreground">
                            Ao confirmar, você autoriza {money(selected.amount)} agora e a cada{" "}
                            {selected.days} dias até cancelar.
                          </p>
                          {cardToken ? (
                            <p role="status" className="text-sm font-medium">
                              Cartão preparado pela SyncPay. Confirme a assinatura abaixo.
                            </p>
                          ) : (
                            <CardFrame
                              key={frameVersion}
                              url={selected.cardFrameUrl}
                              onToken={setCardToken}
                            />
                          )}
                        </div>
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
                        disabled={
                          busy ||
                          !methods.includes(method) ||
                          (method === "credit_card" && !cardToken)
                        }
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
                            ? "Confirmando assinatura…"
                            : "Assinar com cartão"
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
