import { createFileRoute } from "@tanstack/react-router";
import { Download } from "lucide-react";
import { AppShell, PageIntro } from "@/components/AppShell";
import { ToolPackageDownload } from "@/components/ToolPackageDownload";
import { buttonVariants } from "@/components/ui/button";
import { downloads } from "@/lib/downloads";

export const Route = createFileRoute("/telegram-downloader")({
  head: () => ({
    meta: [
      { title: "Mousefy Telegram Downloader" },
      {
        name: "description",
        content: "Salve mídias exportadas do Telegram em arquivos avulsos ou ZIP no Google Chrome.",
      },
    ],
  }),
  component: TelegramDownloader,
});

function TelegramDownloader() {
  return (
    <AppShell>
      <main className="mx-auto max-w-4xl space-y-7 p-5 sm:p-8">
        <PageIntro
          eyebrow="Extensão para Chrome"
          title="Mousefy Telegram Downloader"
          description="Organize uma exportação do Telegram e salve as mídias que você escolher, individualmente ou em um ZIP."
        />
        <section
          aria-labelledby="download-title"
          className="flex flex-col gap-5 rounded-xl border border-border bg-card p-5 sm:flex-row sm:items-center sm:justify-between sm:p-7"
        >
          <div>
            <h2 id="download-title" className="text-lg font-semibold">
              Instalar no Chrome
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Versão {downloads.telegramDownloader.version} · Chrome 120 ou mais recente
            </p>
          </div>
          <ToolPackageDownload
            tool="telegramDownloader"
            className={buttonVariants({ className: "min-h-11 w-full sm:w-auto" })}
          >
            <Download className="size-4" aria-hidden />
            Baixar extensão (.zip)
          </ToolPackageDownload>
        </section>
        <section aria-labelledby="instructions-title">
          <h2 id="instructions-title" className="mb-3 text-lg font-semibold">
            Como usar
          </h2>
          <ol className="list-decimal space-y-3 pl-5 text-sm leading-6 text-muted-foreground">
            <li>
              Extraia o ZIP. Em <strong>chrome://extensions</strong>, ative o Modo do desenvolvedor
              e use <strong>Carregar sem compactação</strong> na pasta com o{" "}
              <code>manifest.json</code>.
            </li>
            <li>
              No Telegram Desktop, abra a conversa e use{" "}
              <strong>Exportar histórico da conversa</strong> para escolher o período e as mídias.
            </li>
            <li>
              Abra a extensão no Chrome, selecione a pasta exportada e escolha os arquivos para
              salvar.
            </li>
          </ol>
        </section>
      </main>
    </AppShell>
  );
}
