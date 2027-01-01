import { Link } from "@tanstack/react-router";
import { BRAND_MARK, BRAND_NAME, BRAND_SLOGAN } from "@/lib/brand";
import {
  Wallet,
  TrendingUp,
  Percent,
  RotateCcw,
  Eye,
  Instagram,
  CalendarDays,
  Send,
  GitBranch,
  MonitorSmartphone,
  Play,
  Pause,
  LayoutDashboard,
  AtSign,
  ChartNoAxesCombined,
  Hash,
  ImageIcon,
  Link2,
  MousePointer2,
  PenLine,
  ReceiptText,
  Route as RouteIcon,
  ShieldCheck,
  ArrowRight,
  ArrowUpRight,
  Menu,
  X,
  Clapperboard,
  Globe,
  Gift,
  Plus,
  BookOpen,
  Clock3,
} from "lucide-react";
import { motion, MotionConfig, useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { AccessForm, type FormMode } from "@/components/access/AccessForm";
import { usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { findTool, TOOL_CATALOG } from "@/lib/tool-catalog";
import { Mascot } from "./Mascot";
import { Reveal, Eyebrow } from "./fx";
import { MiniChatSection } from "./MiniChatSection";
import { RoiCalculator } from "./Interactive";
import { LandingPlans } from "./LandingPlans";
import { HeroVideo } from "./HeroVideo";
import { OperationComparison } from "./OperationComparison";
import { DashboardMetrics } from "@/components/DashboardMetrics";
import "./storefront.css";

const previewOnly = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY === "fixture-anon";
const links = [
  ["planos", "Planos"],
  ["como", "Como funciona"],
  ["ferramentas", "Recursos"],
  ["parceiros", "Parceiros"],
  ["guia", "Guias"],
  ["faq", "FAQ"],
];
const steps = [
  ["Conecte seu Instagram", "Escolha o perfil profissional e autorize o acesso pela Meta."],
  ["Prepare os posts", "Importe os vídeos do Drive e escolha a capa e a legenda de cada Reel."],
  [
    "Marque os horários",
    "Escolha quando cada post vai ao ar. Depois, confira o histórico por perfil.",
  ],
];
const views = [
  {
    icon: Clapperboard,
    name: "Reels",
    title: "Seu Reel das 9h pode ficar pronto hoje.",
    body: "Deixe cada vídeo com a capa e a legenda certas. Com a publicação automática ligada, a Mousefy posta no horário que você marcou.",
  },
  {
    icon: Clock3,
    name: "Stories",
    title: "Do Story direto pra sua oferta.",
    body: "Coloque o link na foto, confira a prévia e escolha o horário. Dá pra organizar a sequência do dia inteiro.",
  },
  {
    icon: ChartNoAxesCombined,
    name: "Traqueamento",
    title: "Descubra qual campanha trouxe a venda.",
    body: "Conecte o checkout e veja quanto entrou por campanha. O painel também separa as vendas que ficaram sem origem identificada.",
  },
];
const short: Record<string, string> = {
  controlHub: "Conecte celulares por USB ao PC com Windows e escolha a tela que quer acompanhar.",
  tempMail: "Use um e-mail temporário quando precisar receber uma mensagem avulsa.",
  telegram:
    "Atualize links e copie o histórico dos canais e grupos que você administra pelo Windows.",
  downloader: "Salve seus vídeos e fotos do Instagram ou TikTok no computador.",
  images: "Transforme fotos e vídeos em links públicos pra enviar ou colocar numa página.",
  pages: "Junte nome, descrição e fotos do perfil num prompt pra montar sua página.",
  metadata: "Remova dados embutidos em fotos e vídeos direto no navegador.",
  creatives:
    "Coloque sua marca em vários arquivos de uma vez. Você decide a posição e a transparência.",
  preview: "Quer mostrar só um pedacinho? Desfoque ou pixelize a prévia antes de enviar.",
  intelligence:
    "Compare perfis e descubra quais assuntos vale a pena testar nos seus próximos vídeos.",
  funnels: "Desenhe os passos que seu cliente percorre do primeiro contato até a compra.",
};
const tour = [
  {
    name: "Painel",
    icon: LayoutDashboard,
    detail: "Confira as visualizações, as vendas e as próximas publicações.",
  },
  {
    name: "Reels",
    icon: Clapperboard,
    detail: "O próximo Reel do estúdio já está na fila. Veja o perfil e o horário.",
  },
  {
    name: "Stories",
    icon: Clock3,
    detail: "A loja tem um Story agendado. Cada perfil segue a própria agenda.",
  },
];
const toolsLoop = [
  [Clapperboard, "Automatic Post", "#reels"],
  [Link2, "Stories com link", "#stories"],
  [Send, "Mousefy Direct", "#minichat"],
  [ChartNoAxesCombined, "Traqueamento avançado", "#vendas"],
  [Instagram, "Instagram Intelligence", "#ferramentas-extra"],
  [GitBranch, "Funil visual", "#ferramentas-extra"],
  [MonitorSmartphone, "Fazenda de celulares", "#comparar-dispositivos"],
  [MousePointer2, "Telegram Sync", "#comparar-canais"],
] as const;
function ToolsLoop() {
  const [paused, pause] = useState(false);
  return (
    <div className="mf-belt">
      <div className="mf-track" data-paused={paused}>
        {[0, 1].map((i) => (
          <div key={i} aria-hidden={i === 1}>
            {toolsLoop.map(([Icon, name, url]) => (
              <a
                key={name}
                tabIndex={i ? -1 : 0}
                href={url}
                onClick={() => {
                  if (url === "#ferramentas-extra")
                    document.querySelector("details#ferramentas-extra")?.setAttribute("open", "");
                }}
              >
                <Icon />
                {name}
              </a>
            ))}
          </div>
        ))}
      </div>
      <button
        onClick={() => pause(!paused)}
        aria-label={paused ? "Retomar faixa de ferramentas" : "Pausar faixa de ferramentas"}
      >
        {paused ? <Play size={16} /> : <Pause size={16} />}
      </button>
    </div>
  );
}
const sampleMetrics = [
  [Wallet, "Faturamento", "R$ 24.870,00", "text-sky-400"],
  [TrendingUp, "Lucro", "R$ 22.935,00", "text-emerald-400"],
  [Percent, "Taxas e descontos", "R$ 1.935,00", "text-amber-400"],
  [RotateCcw, "Vendas reembolsadas", "0", "text-rose-400"],
  [Eye, "Visualizações de Reels", "58.200", "text-rose-400"],
  [Clapperboard, "Reels publicados", "24", "text-emerald-400"],
  [Instagram, "Contas ativas", "2", "text-violet-400"],
  [CalendarDays, "Posts na fila", "2", "text-sky-400"],
] as const;
function PanelTour() {
  const ref = useRef<HTMLElement>(null);
  const visible = useInView(ref, { amount: 0.22 });
  const reduced = useReducedMotion();
  const [scene, setScene] = useState(0);
  const [paused, setPaused] = useState<boolean | null>(null);
  const playing = paused === null ? reduced === false : !paused;
  useEffect(() => {
    if (!visible || !playing) return;
    const timer = window.setTimeout(() => setScene((i) => (i + 1) % tour.length), 5400);
    return () => window.clearTimeout(timer);
  }, [scene, playing, visible]);
  return (
    <section
      ref={ref}
      className="mf-tour"
      id="painel-demo"
      aria-label="Demonstração do painel com dados de exemplo"
    >
      <div className="tour-bar">
        <span>
          Mousefy <b>/</b> Demonstração
        </span>
        {tour.map(({ name, icon: Icon }, i) => (
          <button
            key={name}
            aria-pressed={i === scene}
            onClick={() => {
              setScene(i);
              setPaused(true);
            }}
          >
            <Icon size={16} />
            {name}
            {scene === i && playing && visible && <i />}
          </button>
        ))}
        <button
          aria-label={playing ? "Pausar demonstração" : "Reproduzir demonstração"}
          onClick={() => setPaused(playing)}
        >
          {playing ? <Pause size={17} /> : <Play size={17} />}
        </button>
      </div>
      <div className="tour-screen" data-step={scene}>
        <div className="mf-board">
          <div className="mf-board-heading">
            <img src={BRAND_MARK} width={32} height={32} alt="" />
            Indicadores da operação <small>Dados de exemplo</small>
          </div>
          <DashboardMetrics
            metrics={sampleMetrics.map(([icon, label, value, iconColor]) => ({
              icon,
              label,
              value,
              iconColor,
              hint: "",
            }))}
          />
          <div className="mf-queues">
            {tour.slice(1).map(({ name, icon: Icon }, idx) => (
              <div key={name} data-active={scene === idx + 1}>
                <strong>
                  <Icon size={17} />
                  {name}
                </strong>
                <div>
                  <time>{idx ? "15:00" : "09:00"}</time>
                  <span>
                    {idx ? "@loja.exemplo" : "@estudio.exemplo"}
                    <small>{idx ? "colecao-de-verao.png" : "bastidores-do-estudio.mp4"}</small>
                  </span>
                  <b>Agendado</b>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="tour-note">
        <strong>{tour[scene].detail}</strong>
        <small>Prévia do painel</small>
      </div>
    </section>
  );
}
const featureIds = ["reels", "stories", "vendas"];
function Showcase() {
  const [active, select] = useState(0);
  useEffect(() => {
    const sync = () => {
      const hash = location.hash.slice(1);
      const i = hash === "rastreamento" ? 2 : featureIds.indexOf(hash);
      if (i >= 0) {
        select(i);
        requestAnimationFrame(() => document.getElementById("ferramentas")?.scrollIntoView());
      }
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  return (
    <section className="mf-wrap mf-block" id="ferramentas">
      <div className="mf-feature-select" role="group" aria-label="Escolha uma ferramenta">
        {views.map(({ icon: Icon, name }, i) => (
          <button
            key={name}
            aria-controls={featureIds[i]}
            aria-pressed={active === i}
            onClick={() => {
              select(i);
              if (featureIds.includes(location.hash.slice(1)))
                history.replaceState(history.state, "", "#" + featureIds[i]);
            }}
          >
            <Icon size={17} />
            {name}
          </button>
        ))}
      </div>
      {views.map(({ name, title, body }, i) => (
        <section key={name} className="mf-scene" id={featureIds[i]} hidden={active !== i}>
          <Reveal>
            <div className="mf-heading">
              <h2>{title}</h2>
              <p>{body}</p>
            </div>
          </Reveal>
          <div className="mf-panel">
            {active === i &&
              (i === 0 ? <ReelsMock /> : i === 1 ? <StoriesMock /> : <TrackingFeature />)}
          </div>
        </section>
      ))}
      <MiniChatSection />
      <details className="mf-more" id="ferramentas-extra">
        <summary>
          Ver mais ferramentas da Mousefy <Plus />
        </summary>
        <div>
          {TOOL_CATALOG.filter((t) => short[t.id]).map((t) => (
            <article key={t.id}>
              <h3>{t.name}</h3>
              <p>{short[t.id]}</p>
            </article>
          ))}
        </div>
      </details>
    </section>
  );
}
function Partners() {
  const { user } = usePlatformAccess();
  return (
    <section id="parceiros" className="mf-wrap mf-pair mf-block">
      <article>
        <Globe />
        <h2>App parceiro</h2>
        <p>
          Cuida de vários clientes? Com o Incogniton, cada um tem seu próprio perfil de navegador,
          com os logins separados.
        </p>
        <a
          href="https://incogniton.com/pt-br/download-incogniton/"
          target="_blank"
          rel="noopener noreferrer"
        >
          Baixar Incogniton <ArrowUpRight />
        </a>
      </article>
      <article>
        <Gift />
        <h2>Indique e ganhe</h2>
        <p>
          Convide seus amigos pelo seu link. A cada 5 novos assinantes que pagarem a primeira
          mensalidade, você ganha 30 dias do plano Escala. Já assina? O bônus fica guardado
          até sua assinatura terminar.
        </p>
        {user ? (
          <Link to="/configuracoes" hash="indicacoes">
            Ver meu link <ArrowRight />
          </Link>
        ) : (
          <a data-login="true" href="#acesso">
            Entrar para pegar meu link <ArrowRight />
          </a>
        )}
      </article>
    </section>
  );
}
export function OrganicLanding() {
  const [allFaq, showAll] = useState(false);
  const [open, toggle] = useState(false);
  const [mode, setMode] = useState<FormMode>("register");
  return (
    <MotionConfig reducedMotion="user">
      <div
        className="organic-landing mf-home"
        onClick={(e) => {
          const link = (e.target as Element).closest("a");
          if (!link) return;
          toggle(false);
          if (link.hash === "#calculadora")
            document.querySelector("details#calculadora")?.setAttribute("open", "");
          if (link.getAttribute("href") === "#acesso")
            setMode(link.dataset.login ? "password" : "register");
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") toggle(false);
        }}
      >
        <a className="skip-link" href="#conteudo">
          Pular para o conteúdo
        </a>
        <header className="mf-top">
          <div className="mf-wrap">
            <a className="mf-brand" href="#conteudo">
              <img src={BRAND_MARK} alt="" width="36" height="36" />
              <span>
                Mouse<b>fy</b>
              </span>
            </a>
            <nav aria-label="Navegação principal" id="mf-links" data-open={open}>
              {links.map(([id, title]) => (
                <a key={id} href={"#" + id}>
                  {title}
                </a>
              ))}
            </nav>
            <a
              className="mf-login"
              data-login="true"
              href={previewOnly ? "https://mousefy.online/#acesso" : "#acesso"}
            >
              Entrar
            </a>
            <a className="mf-btn" href="#acesso">
              Testar grátis
            </a>
            <button
              aria-expanded={open}
              aria-controls="mf-links"
              aria-label={open ? "Fechar menu" : "Abrir menu"}
              onClick={() => toggle(!open)}
            >
              {open ? <X /> : <Menu />}
            </button>
          </div>
        </header>
        <main id="conteudo" tabIndex={-1}>
          <div className="mf-stage">
            <section className="mf-wrap mf-intro" id="inicio">
              <div className="mf-lead">
                <h1>
                  Agende seus Reels
                  <br />e Stories <em>de uma vez.</em>
                </h1>
                <p>
                  Importe seus vídeos do Drive, programe Stories com link e acompanhe no painel o
                  que está na fila e o que já saiu em cada perfil.
                </p>
                <div className="mf-actions">
                  <a className="mf-btn" href="#acesso">
                    Testar 3 dias grátis <ArrowRight size={19} />
                  </a>
                  <a href="#painel-demo">
                    <Play size={16} fill="currentColor" />
                    Ver o painel em ação
                  </a>
                </div>
                <small>O teste termina sem cobrança automática.</small>
              </div>
              <HeroVideo />
            </section>
            <PanelTour />
          </div>
          <ToolsLoop />
          <section className="mf-wrap mf-steps" id="como">
            <h2>Como funciona</h2>
            <ol>
              {steps.map(([title, body], i) => (
                <li key={title}>
                  <b>0{i + 1}</b>
                  <div>
                    <h3>{title}</h3>
                    <p>{body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>
          <OperationComparison />
          <Showcase />
          <LandingPlans />
          <div className="mf-extras">
            <Partners />
            <section className="mf-wrap mf-guide" id="guia">
              <BookOpen />
              <div>
                <h2>Guia do primeiro Reel</h2>
                <p>Do perfil conectado ao primeiro horário na agenda.</p>
              </div>
              <Link to="/agendar-reels-instagram">
                Abrir guia <ArrowRight />
              </Link>
            </section>
          </div>
          <section className="mf-wrap mf-block mf-faq" id="faq">
            <h2>Dúvidas frequentes</h2>
            <div>
              {faqs.slice(0, allFaq ? undefined : 4).map(([q, a]) => (
                <details key={q}>
                  <summary>
                    {q}
                    <Plus />
                  </summary>
                  <p>{a}</p>
                </details>
              ))}
              <button
                className="mf-faq-more"
                aria-expanded={allFaq}
                onClick={() => showAll(!allFaq)}
              >
                {allFaq ? "Mostrar menos" : "Ver todas as dúvidas"}
              </button>
            </div>
          </section>
          <details id="calculadora" className="mf-wrap mf-more">
            <summary>
              Quanto tempo você gasta postando à mão? <Plus />
            </summary>
            <RoiCalculator />
          </details>
          <section
            id="acesso"
            tabIndex={-1}
            aria-labelledby="organic-access-title"
            className="relative overflow-hidden py-10 md:py-14"
          >
            <div className="absolute inset-0 organic-fill-hot opacity-15" />
            <div className="relative mx-auto grid max-w-[1100px] items-center gap-12 px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <Reveal className="mf-login-copy">
                <div className="mb-7 flex flex-col items-center lg:items-start">
                  <Mascot size={200} />
                  <p className="mt-3 text-sm text-muted-foreground">Dê um toque no rato</p>
                </div>
                <Eyebrow>3 dias grátis para novas contas</Eyebrow>
                <h2
                  id="organic-access-title"
                  className="mt-5 text-[clamp(2.4rem,5vw,4.2rem)] font-extrabold leading-[1]"
                >
                  Sua próxima operação começa com{" "}
                  <span className="text-gradient-hot">mais controle.</span>
                </h2>
                <p className="mt-4 mb-8 text-lg text-muted-foreground">
                  Crie sua conta para organizar publicações e acompanhar as vendas da sua operação
                  no mesmo painel.
                </p>
              </Reveal>
              <div className="organic-access">
                {previewOnly && (
                  <div className="mf-preview-access">
                    Prévia local. Para entrar ou criar uma conta, use o site oficial.
                    <a href="https://mousefy.online/#acesso">
                      Acessar mousefy.online <ArrowUpRight size={16} />
                    </a>
                  </div>
                )}
                <div inert={previewOnly || undefined}>
                  <AccessForm selectedMode={mode} onModeChange={setMode} />
                </div>
                <p className="mt-3 text-sm text-muted-foreground">
                  Após os 3 dias, você pode continuar navegando pelo painel. Para usar as
                  ferramentas, escolha um plano.
                </p>
                <nav
                  aria-label="Informações legais"
                  className="mt-3 flex flex-wrap gap-4 text-sm text-muted-foreground"
                >
                  <Link to="/privacidade" className="hover:underline">
                    Privacidade
                  </Link>
                  <Link to="/exclusao-de-dados" className="hover:underline">
                    Exclusão de dados
                  </Link>
                </nav>
              </div>
            </div>
          </section>
        </main>
        <footer className="mf-wrap">
          <span>
            © 2026 {BRAND_NAME} · {BRAND_SLOGAN}
          </span>
          <Link to="/traqueamento-avancado">Traqueamento avançado</Link>
          <Link to="/planos">Planos</Link>
          <Link to="/privacidade">Privacidade</Link>
          <a href="/termos-de-uso.html">Termos de uso do TikTok na Mousefy</a>
          <Link to="/exclusao-de-dados">Exclusão de dados</Link>
        </footer>
      </div>
    </MotionConfig>
  );
}

const trackingSteps = [
  { icon: MousePointer2, title: "Clique na campanha", detail: "Identifica a origem da visita" },
  { icon: ReceiptText, title: "Pagamento aprovado", detail: "Confirma a venda recebida" },
  {
    icon: ChartNoAxesCombined,
    title: "Receita por campanha",
    detail: "Exibe as vendas atribuídas",
  },
];

function TrackingFeature() {
  const frame = useRef<HTMLDivElement>(null);
  const player = useRef<HTMLVideoElement>(null);
  const inView = useInView(frame, { amount: 0.6 });
  const hasEntered = useInView(frame, { amount: 0.6, once: true });
  const reduceMotion = useReducedMotion();
  const tracking = findTool("/vendas");

  useEffect(() => {
    const video = player.current;
    if (!video || reduceMotion !== false || !inView) return;
    const sync = () => {
      if (document.hidden) video.pause();
      else if (!video.ended) void video.play().catch(() => {});
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      document.removeEventListener("visibilitychange", sync);
      video.pause();
    };
  }, [hasEntered, inView, reduceMotion]);

  if (!tracking) return null;

  return (
    <div id="rastreamento" className="mb-5 scroll-mt-24">
      <Reveal className="landing-tracking-feature brand-stage">
        <div>
          <span className="landing-tracking-icon" aria-hidden="true">
            <RouteIcon size={22} strokeWidth={1.75} />
          </span>
          <h3 className="mt-4 text-2xl font-bold sm:text-3xl">Rastreamento avançado de vendas</h3>
          <p className="mt-3 max-w-xl text-base leading-relaxed text-muted-foreground">
            {tracking.summary}
          </p>
          <div ref={frame} className="tracking-motion" aria-hidden="true">
            {hasEntered && reduceMotion === false ? (
              <video
                ref={player}
                muted
                playsInline
                preload="none"
                poster="/brand/tracking-flow.webp"
                src="/brand/tracking-flow.mp4"
              />
            ) : (
              <img
                src="/brand/tracking-flow.webp"
                alt="Fluxo de rastreamento da origem do clique até a venda"
                width={720}
                height={405}
                loading="lazy"
              />
            )}
          </div>
        </div>
        <ol className="landing-tracking-steps" aria-label="Como o Mousefy atribui uma venda">
          {trackingSteps.map(({ icon: Icon, title, detail }) => (
            <li key={title}>
              <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
              <div>
                <strong>{title}</strong>
                <span>{detail}</span>
              </div>
            </li>
          ))}
        </ol>
      </Reveal>
    </div>
  );
}

function StoriesMock() {
  const reduce = useReducedMotion();
  const stories = [
    { t: "08:00 · Bom dia", s: "Figurinha de link" },
    { t: "12:00 · Prévia do conteúdo", s: "Menção marcada" },
    { t: "18:00 · Chamada pro link", s: "Link e hashtag" },
    { t: "21:00 · Último Story", s: "Hashtag do perfil" },
  ];
  const stickers = [
    { icon: Link2, l: "Link", x: "12%", y: "30%" },
    { icon: AtSign, l: "Menção", x: "52%", y: "48%" },
    { icon: Hash, l: "Hashtag", x: "18%", y: "64%" },
  ];
  return (
    <div className="grid items-center gap-10 md:grid-cols-2">
      <Reveal>
        <div className="flex justify-center gap-4">
          {[0, 1, 2].map((i) => (
            <motion.div
              key={i}
              animate={reduce ? undefined : { y: [0, i % 2 ? 12 : -12, 0] }}
              transition={{ duration: 4 + i, repeat: Infinity, ease: "easeInOut" }}
              className="relative aspect-[9/16] w-28 overflow-hidden rounded-3xl border border-border bg-card p-2 sm:w-36"
            >
              <div className="flex gap-1">
                {[0, 1, 2].map((k) => (
                  <div key={k} className="h-1 flex-1 overflow-hidden rounded bg-muted">
                    <motion.div
                      className="h-full bg-foreground"
                      animate={{ width: reduce ? "100%" : ["0%", "100%"] }}
                      transition={
                        reduce
                          ? { duration: 0 }
                          : { duration: 3, delay: k * 3, repeat: Infinity, repeatDelay: 6 }
                      }
                    />
                  </div>
                ))}
              </div>
              <div className="mt-2 flex items-center gap-1.5">
                <img src="/brand/organic-mascot.webp" alt="" className="h-5 w-5 rounded-full" />
                <span className="text-[10px] font-bold">@perfil_0{i + 1}</span>
              </div>
              {stickers.map((st, k) => (
                <motion.div
                  key={st.l}
                  className="absolute flex items-center gap-1 rounded-full bg-foreground/90 px-1.5 py-0.5 text-[8px] font-bold text-background shadow sm:text-[9px]"
                  style={{ left: st.x, top: st.y }}
                  initial={reduce ? false : { scale: 0, rotate: -20 }}
                  animate={
                    reduce ? undefined : { scale: [0, 1.15, 1], rotate: 0, opacity: [0, 1, 1, 0] }
                  }
                  transition={{
                    duration: 2.2,
                    delay: 1 + k * 2.2 + i * 0.5,
                    repeat: Infinity,
                    repeatDelay: 4.4,
                    times: [0, 0.15, 0.85, 1],
                  }}
                >
                  <st.icon className="size-3" aria-hidden="true" />
                  {st.l}
                </motion.div>
              ))}
              <div className="absolute inset-x-2 bottom-3 rounded-xl organic-fill-hot p-2 text-center text-[10px] font-bold text-primary-foreground">
                Prévia
              </div>
            </motion.div>
          ))}
        </div>
      </Reveal>
      <div className="space-y-3">
        {stories.map((t, i) => (
          <Reveal key={t.t} delay={i * 0.08}>
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4">
              <div>
                <span className="font-semibold">{t.t}</span>
                <p className="mt-1 text-xs font-bold text-primary">{t.s}</p>
              </div>
              <span className="shrink-0 rounded-full bg-primary/15 px-3 py-1 text-xs font-bold text-primary">
                Prévia
              </span>
            </div>
          </Reveal>
        ))}
        <Reveal delay={0.35}>
          <p className="pt-1 text-sm text-muted-foreground">
            Para agendar uma foto com um link e público padrão, autorize a extensão Mousefy Connect
            e mantenha a sessão da Meta ativa. Em outros formatos, pode ser preciso finalizar no
            Business Suite.
          </p>
        </Reveal>
      </div>
    </div>
  );
}

function ReelsMock() {
  const reduce = useReducedMotion();
  const feats = [
    { icon: ImageIcon, t: "Capa do Reel", d: "Escolha a capa que aparece no feed de cada perfil." },
    { icon: PenLine, t: "Legenda", d: "Texto pronto por conta, sem copiar e colar na mão." },
    { icon: Hash, t: "Hashtags", d: "Conjuntos de hashtags por nicho, aplicados no agendamento." },
    { icon: ShieldCheck, t: "Mais segurança", d: "Publicação com a autorização oficial da Meta." },
  ];
  return (
    <div className="grid items-center gap-10 md:grid-cols-2">
      <div className="order-2 space-y-3 md:order-1">
        {feats.map(({ icon: Icon, t, d }, i) => (
          <Reveal key={t} delay={i * 0.08}>
            <div className="flex items-start gap-4 rounded-2xl border border-border bg-card p-4">
              <span className="text-2xl">
                <Icon className="size-6 text-primary" aria-hidden="true" />
              </span>
              <div>
                <p className="font-bold">{t}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">{d}</p>
              </div>
            </div>
          </Reveal>
        ))}
      </div>
      <Reveal className="order-1 md:order-2">
        <div className="mx-auto w-64">
          <motion.div
            animate={reduce ? undefined : { y: [0, -10, 0] }}
            transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }}
            className="relative overflow-hidden rounded-[2rem] border border-border bg-card shadow-glow"
          >
            <div className="relative aspect-[9/16] organic-reel-shade p-3">
              <motion.div
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.6 }}
                className="absolute top-3 right-3 rounded-full bg-foreground/90 px-2.5 py-1 text-[10px] font-bold text-background"
              >
                <ImageIcon className="mr-1 inline size-3" aria-hidden="true" /> Capa definida
              </motion.div>
              <div className="mt-8 flex items-center gap-1.5">
                <img src="/brand/organic-mascot.webp" alt="" className="h-6 w-6 rounded-full" />
                <span className="text-[11px] font-bold">@perfil_01</span>
              </div>
              <div className="absolute inset-x-3 bottom-3 space-y-2">
                <motion.p
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: 1 }}
                  className="rounded-xl bg-background/70 p-2 text-[10px] font-semibold backdrop-blur"
                >
                  Legenda: 3 erros que travam sua operação no orgânico…
                </motion.p>
                <div className="flex flex-wrap gap-1">
                  {["#trafegoorganico", "#rendadigital", "#mousefy"].map((h, k) => (
                    <motion.span
                      key={h}
                      initial={{ scale: 0 }}
                      animate={{ scale: 1 }}
                      transition={{ delay: 1.3 + k * 0.15, type: "spring", stiffness: 300 }}
                      className="rounded-full bg-primary/20 px-2 py-0.5 text-[9px] font-bold text-primary"
                    >
                      {h}
                    </motion.span>
                  ))}
                </div>
                <div className="rounded-xl organic-fill-hot p-2 text-center text-[10px] font-bold text-primary-foreground">
                  Reel agendado · 18:00 ✓
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      </Reveal>
    </div>
  );
}

const faqs = [
  [
    "Posso entregar um material diferente em cada Reel?",
    "Sim. Ao agendar, escolha a palavra-chave e o link de cada vídeo. Depois da publicação, o Mousefy Direct identifica o Reel comentado e inicia a conversa no Direct. Você pode pedir que a pessoa siga o perfil e configurar uma mensagem de acompanhamento.",
  ],
  ["Quanto custa?", "Entre na sua conta para consultar os planos recorrentes e assinar com Pix."],
  [
    "A criação de contas é automática mesmo?",
    "Você cria a conta no Instagram e depois conecta o perfil profissional ao Mousefy para organizar o conteúdo.",
  ],
  [
    "O Automatic Post publica Stories sozinho?",
    "O Mousefy publica Reels da fila quando a publicação automática está ativa. Nos Stories, revise a programação e confira se o seu perfil exige alguma etapa manual na Meta.",
  ],
  [
    "Como funciona a Fazenda de Celulares?",
    "Conecte iPhones compatíveis via USB a um computador Windows. A janela exibe um aparelho por vez. Para controle por mouse e teclado, use iOS 27 ou mais recente com o Modo de Desenvolvedor ativo.",
  ],
  [
    "Funciona para agência e vários clientes?",
    "Você organiza contas profissionais autorizadas, com bibliotecas e agendas por perfil. As condições para agências ainda estão em definição.",
  ],
  [
    "Meus dados e perfis ficam seguros?",
    "A conexão do Instagram usa a autorização oficial da Meta e o preparo de mídia acontece no seu navegador.",
  ],
  [
    "Preciso de conta profissional no Instagram?",
    "Sim, para programar publicações no Automatic Post. As ferramentas de preparo funcionam sem conectar perfil.",
  ],
  [
    "Meus vídeos do Google Drive precisam ficar públicos?",
    "Não. A pasta continua privada: compartilhe com a identidade indicada pelo Mousefy e vincule à biblioteca da conta.",
  ],
  [
    "Como funciona o convite de teste?",
    "Você não precisa de convite para testar por 3 dias. Se recebeu um convite especial, abra o link e entre com o e-mail indicado para ativá-lo.",
  ],
  [
    "Como funcionam os 3 dias grátis?",
    "O teste começa no cadastro e dura 72 horas. Não há cobrança automática ao final. Depois, você pode continuar navegando pelo painel. Para usar as ferramentas, escolha um plano.",
  ],
];
