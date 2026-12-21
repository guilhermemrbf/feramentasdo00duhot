import { useState } from "react";
import { BookOpen, Copy } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

const browsers = [
  { id: "chrome", name: "Google Chrome", address: "chrome://extensions", status: "Chrome 120+" },
  { id: "edge", name: "Microsoft Edge", address: "edge://extensions", status: "Chromium" },
  { id: "brave", name: "Brave", address: "brave://extensions", status: "Chromium" },
  { id: "opera", name: "Opera", address: "opera://extensions", status: "Chromium" },
  { id: "gx", name: "Opera GX", address: "opera://extensions", status: "Chromium" },
  {
    id: "vivaldi",
    name: "Vivaldi",
    address: "vivaldi://extensions",
    status: "Ainda não homologado",
  },
  {
    id: "firefox",
    name: "Firefox",
    address: "about:debugging#/runtime/this-firefox",
    status: "Teste temporário · 140+",
  },
  { id: "safari", name: "Safari", address: "", status: "Sem pacote disponível" },
] as const;

type Browser = (typeof browsers)[number];
type Tool = "downloader" | "telegram" | "connect";
type Step = {
  title: string;
  text: string;
  visual: "zip" | "address" | "developer" | "load" | "ready" | "usage";
  image?: string;
  labels: [string, string];
};

const tools = {
  downloader: {
    title: "Mousefy Downloader",
    usage:
      "Abra ou recarregue um perfil no Instagram ou TikTok. Clique em Ver mídias, marque itens que você tem autorização para baixar e clique em Baixar seleção.",
    labels: ["Ver mídias", "Baixar seleção"],
  },
  telegram: {
    title: "Mousefy Telegram Downloader",
    usage:
      "Abra a extensão no menu de extensões. Selecione uma pasta exportada pelo Telegram Desktop ou escolha mídias avulsas. Filtre e marque os arquivos desejados para salvar o ZIP.",
    labels: ["Selecionar pasta exportada", "Escolher mídias avulsas"],
  },
  connect: {
    title: "Mousefy Connect",
    usage:
      "Abra o Mousefy Connect e clique em Autorizar acesso ao Business Suite uma vez. Recarregue a Mousefy, escolha o Instagram conectado em Stories e importe a pasta do Drive. Para fotos com link, mantenha a sessão da Meta ativa no mesmo navegador.",
    labels: ["Automatic Post", "Business Suite"],
  },
} satisfies Record<Tool, { title: string; usage: string; labels: [string, string] }>;

function tutorialSteps(browser: Browser, tool: Tool): Step[] {
  const firefox = browser.id === "firefox";
  const config = tools[tool];
  const unpackLabel = browser.id === "edge" ? "Carregar sem pacote" : "Carregar sem compactação";
  const capturedBrowser = browser.id === "chrome" || browser.id === "edge" ? browser.id : null;
  return [
    {
      title: "Baixe o pacote correto",
      text: firefox
        ? "Na área da extensão, baixe o ZIP de teste para Firefox. Mantenha o ZIP inteiro; ele será selecionado diretamente na próxima etapa."
        : "Na área da extensão, baixe o ZIP para Chromium e extraia seu conteúdo em uma pasta permanente. Abra a pasta e confira se contém manifest.json.",
      visual: "zip",
      labels: [
        firefox ? "ZIP para Firefox" : "ZIP para Chromium",
        firefox ? "Arquivo .zip" : "Pasta com manifest.json",
      ],
    },
    {
      title: "Abra a página de extensões",
      text: `Abra uma nova aba no ${browser.name}, cole o endereço abaixo na barra de endereços e pressione Enter.`,
      visual: "address",
      labels: [browser.address, "Enter"],
    },
    {
      title: firefox ? "Selecione Este Firefox" : "Ative o modo do desenvolvedor",
      text: firefox
        ? "Na tela de depuração, use Este Firefox e procure a opção Carregar extensão temporária."
        : "Na página de extensões, localize e ligue Modo do desenvolvedor. A posição pode variar de acordo com o navegador e a versão.",
      visual: "developer",
      image: capturedBrowser ? `/tutorial-extensoes/${capturedBrowser}-1.png` : undefined,
      labels: firefox
        ? ["Este Firefox", "Carregar extensão temporária"]
        : ["Modo do desenvolvedor", "Ativado"],
    },
    {
      title: firefox ? "Selecione o ZIP" : "Carregue a pasta extraída",
      text: firefox
        ? "Clique em Carregar extensão temporária e selecione o ZIP de teste baixado. Após reiniciar o Firefox, será necessário carregar novamente."
        : `Clique em ${unpackLabel} (Load unpacked), selecione a pasta que contém manifest.json e confirme. Desative versões anteriores da mesma extensão se estiver atualizando.`,
      visual: "load",
      image: capturedBrowser ? `/tutorial-extensoes/${capturedBrowser}-2.png` : undefined,
      labels: firefox
        ? ["Carregar extensão temporária", "Arquivo .zip"]
        : [unpackLabel, "manifest.json"],
    },
    {
      title: "Confira a instalação",
      text: `Confira se ${config.title} aparece na lista de extensões. Autorize apenas os sites necessários quando o navegador solicitar.`,
      visual: "ready",
      labels: [config.title, firefox ? "Extensão temporária" : "Ativada"],
    },
    {
      title: "Comece a usar",
      text:
        tool === "telegram" && (browser.id === "opera" || browser.id === "gx")
          ? "Abra a extensão no menu de extensões e use Escolher mídias avulsas. A seleção de uma pasta inteira não foi concluída no teste deste navegador. Filtre e marque arquivos para salvar o ZIP."
          : config.usage,
      visual: "usage",
      labels: config.labels,
    },
  ];
}

function StepVisual({ step }: { step: Step }) {
  return (
    <figure className="overflow-hidden rounded-lg border border-border bg-muted/30">
      {step.image ? (
        <img src={step.image} alt={step.title} className="block w-full" loading="lazy" />
      ) : (
        <>
          <svg
            viewBox="0 0 480 145"
            width="480"
            height="145"
            className="h-auto w-full"
            role="img"
            aria-label={`Diagrama: ${step.labels.join(" – ")}`}
          >
            <rect x="10" y="10" width="460" height="125" rx="9" fill="#f8fafc" stroke="#94a3b8" />
            <path d="M10 39h460" stroke="#cbd5e1" />
            <circle cx="24" cy="24" r="3" fill="#ef4444" />
            <circle cx="36" cy="24" r="3" fill="#eab308" />
            <circle cx="48" cy="24" r="3" fill="#22c55e" />
            <rect
              x="28"
              y="50"
              width="424"
              height="35"
              rx="5"
              fill="#dbeafe"
              stroke="#2563eb"
              strokeWidth="2"
            />
            <text x="240" y="72" fill="#1e3a8a" fontSize="12" fontWeight="600" textAnchor="middle">
              {step.labels[0]}
            </text>
            <path d="M240 87v8m-5-2 5 5 5-5" fill="none" stroke="#15803d" strokeWidth="2" />
            <rect x="88" y="99" width="304" height="26" rx="5" fill="#dcfce7" stroke="#15803d" />
            <text x="240" y="116" fill="#14532d" fontSize="12" fontWeight="600" textAnchor="middle">
              {step.labels[1]}
            </text>
          </svg>
          <figcaption className="px-3 pb-2 text-xs text-muted-foreground">
            Ilustração orientativa · a aparência pode variar.
          </figcaption>
        </>
      )}
    </figure>
  );
}

export function ExtensionTutorial({ tool, className }: { tool: Tool; className?: string }) {
  const [browserId, setBrowserId] = useState<Browser["id"]>("chrome");
  const [copyStatus, setCopyStatus] = useState("");
  const browser = browsers.find(({ id }) => id === browserId) ?? browsers[0];
  const steps = browser.id === "safari" ? [] : tutorialSteps(browser, tool);
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-green-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-green-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-600",
            className,
          )}
        >
          <BookOpen className="size-4" aria-hidden /> Ver tutorial
        </button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] w-[calc(100%-1rem)] max-w-3xl overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle>Como instalar {tools[tool].title}</DialogTitle>
          <DialogDescription>
            Selecione o navegador que você usa no computador e siga as etapas.
          </DialogDescription>
        </DialogHeader>
        <fieldset className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <legend className="mb-2 text-sm font-semibold">Seu navegador</legend>
          {browsers.map((item) => (
            <label
              key={item.id}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-lg border p-2 text-sm focus-within:ring-2 focus-within:ring-ring",
                item.id === browserId ? "border-green-600 bg-green-600/10" : "border-border",
              )}
            >
              <input
                type="radio"
                name={`browser-${tool}`}
                className="accent-green-700"
                checked={item.id === browserId}
                onChange={() => {
                  setBrowserId(item.id);
                  setCopyStatus("");
                }}
              />
              <span>
                {item.name}
                <small className="block text-xs text-muted-foreground">{item.status}</small>
              </span>
            </label>
          ))}
        </fieldset>
        {browser.id === "safari" ? (
          <p className="rounded-lg border border-border p-4 text-sm">
            O Safari ainda não tem uma extensão Mousefy assinada e disponível para instalação. Use
            um dos navegadores de computador compatíveis acima.
          </p>
        ) : (
          <>
            {browser.id === "vivaldi" && (
              <p className="rounded-lg border border-amber-500/40 p-3 text-sm">
                O caminho abaixo é experimental. A instalação e o funcionamento no Vivaldi ainda
                precisam de homologação.
              </p>
            )}
            <ol className="space-y-4">
              {steps.map((step, index) => (
                <li
                  key={`${browser.id}-${step.title}`}
                  className="space-y-2 rounded-xl border border-border p-3"
                >
                  <h3 className="font-semibold">
                    <span className="mr-2 text-green-700 dark:text-green-400">{index + 1}.</span>
                    {step.title}
                  </h3>
                  <p className="text-sm leading-6 text-muted-foreground">{step.text}</p>
                  {step.visual === "address" && (
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="select-all break-all rounded bg-muted p-2 text-sm">
                        {browser.address}
                      </code>
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-xs"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(browser.address);
                            setCopyStatus("Endereço copiado.");
                          } catch {
                            setCopyStatus("Selecione e copie o endereço acima.");
                          }
                        }}
                      >
                        <Copy className="size-3" aria-hidden /> Copiar endereço
                      </button>
                      <span role="status" className="text-xs text-muted-foreground">
                        {copyStatus}
                      </span>
                    </div>
                  )}
                  <StepVisual step={step} />
                </li>
              ))}
            </ol>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
