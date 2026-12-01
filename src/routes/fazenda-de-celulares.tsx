import { usePlanAccess } from "@/components/access/PlatformAccessProvider";
import { createFileRoute } from "@tanstack/react-router";
import { Download, MonitorSmartphone } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { downloads } from "@/lib/downloads";

export const Route = createFileRoute("/fazenda-de-celulares")({
  head: () => ({
    meta: [
      { title: "Fazenda de Celulares — Mousefy" },
      {
        name: "description",
        content: "Baixe a Fazenda de Celulares para Windows e gerencie iPhones e celulares Android conectados por USB.",
      },
    ],
  }),
  component: FazendaDeCelulares,
});

function FazendaDeCelulares() {
  const { canExecute, requirePlan } = usePlanAccess();
  const download = downloads.fazendaDeCelulares;
  return (
    <AppShell>
      <main className="mx-auto max-w-3xl px-5 py-8 sm:px-8 sm:py-12">
        <section
          aria-labelledby="fazenda-title"
          className="rounded-lg border border-border bg-card p-6 sm:p-8"
        >
          <div className="tool-icon mb-4 flex size-12 items-center justify-center rounded-md">
            <MonitorSmartphone className="size-6" aria-hidden />
          </div>
          <h1 id="fazenda-title" className="text-2xl font-semibold tracking-tight sm:text-3xl">
            Fazenda de Celulares
          </h1>
          <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground sm:text-base">
            Conecte seus iPhones e celulares Android por USB. Escolha um aparelho para ver e
            controlar na janela do aplicativo.
          </p>
          <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">
            No Android, ative a depuração USB e instale o{" "}
            <a
              className="underline underline-offset-4"
              href="https://developer.android.com/tools/releases/platform-tools"
              target="_blank"
              rel="noreferrer"
            >
              Android SDK Platform-Tools
            </a>{" "}
            pelo Android Studio ou deixe a pasta no PATH do Windows. No iPhone, o controle exige
            iOS 27 ou superior e Modo de Desenvolvedor ativo.
          </p>
          <Button asChild size="lg" className="mt-6 min-h-12 w-full sm:w-auto">
            <a href={canExecute ? download.url : "/assinatura"} onClick={requirePlan} onAuxClick={requirePlan}>
              <Download className="size-5" aria-hidden />
              Baixar instalador para Windows
            </a>
          </Button>
          <p className="mt-3 text-xs text-muted-foreground">
            Windows 10/11 · 64 bits · Versão {download.version}
          </p>
        </section>
      </main>
    </AppShell>
  );
}
