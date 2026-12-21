import { ExtensionTutorial } from "@/components/ExtensionTutorial";
import { FirefoxPackage } from "@/components/FirefoxPackage";
import { ToolPackageDownload } from "@/components/ToolPackageDownload";
import { createFileRoute } from "@tanstack/react-router";
import { CheckCircle2, Chrome, Download, FolderOpen, Puzzle } from "lucide-react";
import { AppShell, PageIntro } from "@/components/AppShell";
import { buttonVariants } from "@/components/ui/button";
import { downloads } from "@/lib/downloads";

export const Route = createFileRoute("/mouse-hot-downloader")({
  head: () => ({
    meta: [
      { title: "Mousefy Downloader" },
      {
        name: "description",
        content: "Instale a extensão para baixar fotos, vídeos e Reels no computador.",
      },
    ],
  }),
  component: MouseHotDownloader,
});

const steps = [
  {
    icon: FolderOpen,
    title: "Extraia o ZIP",
    text: "Abra o ZIP baixado e extraia a pasta da extensão para um lugar fácil de encontrar.",
  },
  {
    icon: Puzzle,
    title: "Instale no navegador",
    text: "Abra a página de extensões pelo menu do navegador, ative o Modo do desenvolvedor e clique em Carregar sem compactação. Selecione a pasta com o arquivo manifest.json.",
  },
  {
    icon: CheckCircle2,
    title: "Escolha o que baixar",
    text: "Recarregue um perfil no Instagram ou TikTok. Clique em Ver mídias no canto da página. Marque os itens e clique em Baixar seleção.",
  },
] as const;

function MouseHotDownloader() {
  const { version } = downloads.mouseHotDownloader;

  return (
    <AppShell>
      <main className="mx-auto max-w-5xl space-y-7 p-5 sm:p-8">
        <PageIntro
          eyebrow="EXTENSÃO PARA COMPUTADOR"
          title="Mousefy Downloader"
          description="Baixe fotos, vídeos e Reels do Instagram e do TikTok direto para o computador."
        />
        <section
          aria-label="Download da extensão"
          className="flex flex-col gap-5 rounded-2xl border border-primary/30 bg-card p-5 sm:flex-row sm:items-center sm:justify-between sm:p-7"
        >
          <div className="flex items-start gap-4">
            <Chrome className="size-7 shrink-0 text-brand-red" aria-hidden />
            <div>
              <h2 className="text-lg font-semibold">Instalar a extensão</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Versão {version} · Chrome 120+, Edge, Brave, Opera e Opera GX · Computador
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <ExtensionTutorial tool="downloader" />
            <ToolPackageDownload
              tool="downloader"
              className={buttonVariants({ className: "min-h-11 w-full shrink-0 sm:w-auto" })}
            >
              <Download className="size-4" aria-hidden />
              Baixar para Chromium (.zip)
            </ToolPackageDownload>
          </div>
        </section>
        <FirefoxPackage tool="downloaderFirefox" />
        <section aria-labelledby="install-title">
          <h2 id="install-title" className="mb-3 text-lg font-semibold">
            Como instalar e usar
          </h2>
          <ol className="grid gap-3 sm:grid-cols-3">
            {steps.map(({ icon: Icon, title, text }, index) => (
              <li key={title} className="rounded-xl border border-border bg-card p-4">
                <Icon className="mb-3 size-5 text-brand-red" aria-hidden />
                <h3 className="text-sm font-semibold">
                  {index + 1}. {title}
                </h3>
                <p className="mt-2 break-words text-sm leading-6 text-muted-foreground">{text}</p>
              </li>
            ))}
          </ol>
        </section>
        <div className="rounded-xl border border-border bg-card p-4 text-sm leading-6 text-muted-foreground">
          <p>
            <strong className="text-foreground">Onde ficam os arquivos?</strong> Em Downloads →
            Mouse Hot, o nome da pasta preservado da versão anterior. Os arquivos são baixados um
            por vez.
          </p>
          <p className="mt-2">
            <strong className="text-foreground">Já tem uma versão anterior?</strong> Desative-a na
            tela de extensões antes de carregar a nova pasta.
          </p>
        </div>
      </main>
    </AppShell>
  );
}
