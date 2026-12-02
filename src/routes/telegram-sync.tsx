import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { manageMousefyTelegramLicense } from "@/lib/api/telegram-license.functions";
import { usePlanAccess, usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { downloads } from "@/lib/downloads";
import { createFileRoute } from "@tanstack/react-router";
import { Archive, ArrowRight, Download, Laptop, Link2, Repeat2, Send } from "lucide-react";
import { AppShell } from "@/components/AppShell";

export const Route = createFileRoute("/telegram-sync")({
  head: () => ({
    meta: [
      { property: "og:title", content: "Telegram Sync — Mousefy" },
      {
        property: "og:description",
        content:
          "Compacte mídias do Telegram no Chrome e gerencie suas operações no aplicativo Windows.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { title: "Telegram Sync — Mousefy" },
      {
        name: "description",
        content:
          "Compacte mídias do Telegram no Chrome e gerencie suas operações no aplicativo Windows.",
      },
    ],
  }),
  component: TelegramSync,
});
const { url: download, release } = downloads.telegramSync;

function TelegramSync() {
  const { user } = usePlatformAccess();
  return (
    <AppShell>
      <main className="mx-auto max-w-6xl space-y-7 p-5 sm:p-8">
        <header className="space-y-2">
          <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">
            Telegram Sync
          </h1>
          <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
            Salve mídias exportadas em um ZIP ou abra as operações do Telegram Sync no Windows.
          </p>
        </header>
        <section className="flex flex-wrap items-start gap-4 rounded-2xl border border-border bg-card p-5 sm:p-6">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-secondary text-brand-red">
            <Archive className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1 space-y-3">
            <h2 className="font-display text-xl font-semibold">Mídias em ZIP no Chrome</h2>
            <p className="max-w-xl text-sm leading-6 text-muted-foreground">
              Exporte o histórico pelo Telegram Desktop, escolha a pasta na extensão e confira os
              vídeos, fotos e outros arquivos antes de salvar o ZIP. A extensão é gratuita e
              funciona localmente.
            </p>
            <a
              href="/telegram-sync-chrome.zip"
              download="TelegramSync-Chrome.zip"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
            >
              <Download className="size-4" aria-hidden="true" /> Baixar extensão
            </a>
            <p className="text-xs leading-5 text-muted-foreground">
              Extraia o ZIP e selecione a pasta em Extensões → Carregar sem compactação no Chrome.
            </p>
          </div>
        </section>
        <WindowsEditor key={user?.id} />
      </main>
    </AppShell>
  );
}

function WindowsEditor() {
  const { canExecute, requirePlan } = usePlanAccess();
  return (
    <details open className="rounded-2xl border border-border bg-card p-4 sm:p-6">
      <summary className="w-fit cursor-pointer rounded font-semibold outline-offset-4 focus-visible:outline-2 focus-visible:outline-ring">
        Operações no Windows e licença
      </summary>
      <div className="mt-5 space-y-6">
        <section className="rounded-2xl border border-primary/25 bg-card p-6 sm:p-8">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-start">
            <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-brand-red">
              <Laptop className="size-7" />
            </span>
            <div className="flex-1 space-y-4">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full bg-primary/10 px-3 py-1 text-brand-red">
                  Windows 10 / 11 · 64 bits
                </span>
                <span className="rounded-full bg-secondary px-3 py-1 text-muted-foreground">
                  Versão {downloads.telegramSync.version}
                </span>
              </div>
              <h2 className="font-display text-2xl font-semibold">Telegram Sync para Windows</h2>
              <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
                Encaminhe publicações, edite links ou automatize cópias entre grupos e canais. As
                operações usam a conta conectada no aplicativo. Mantenha o computador ligado e o
                Telegram Sync aberto durante a automação.
              </p>
              <a
                href={canExecute ? download : "/assinatura"}
                onClick={requirePlan}
                onAuxClick={requirePlan}
                className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground transition hover:opacity-90"
              >
                <Download className="size-4" /> Baixar para Windows
              </a>
              <p className="text-xs leading-5 text-muted-foreground">
                O ZIP inclui o executável e as instruções.{" "}
                <a
                  className="underline underline-offset-4"
                  href={canExecute ? release : "/assinatura"}
                  onClick={requirePlan}
                  onAuxClick={requirePlan}
                  target="_blank"
                  rel="noreferrer"
                >
                  Ver versão e integridade do arquivo
                </a>
                .
              </p>
            </div>
          </div>
        </section>
        <TelegramLicense />
        <section className="grid gap-4 sm:grid-cols-3">
          {[
            {
              icon: Link2,
              title: "Editar links",
              text: "Revise os novos destinos antes de editar. O aplicativo mantém um backup local dos textos originais.",
            },
            {
              icon: Send,
              title: "Encaminhar publicações",
              text: "Escolha uma origem acessível e um destino onde sua conta pode publicar. Revise os itens antes de enviar.",
            },
            {
              icon: Repeat2,
              title: "Automatizar cópias",
              text: "Copie novas publicações entre conversas e, se quiser, troque links ao enviar para o destino.",
            },
          ].map(({ icon: Icon, title, text }) => (
            <article key={title} className="space-y-3 rounded-2xl border border-border bg-card p-5">
              <Icon className="size-5 text-brand-red" />
              <h3 className="font-semibold">{title}</h3>
              <p className="text-sm leading-6 text-muted-foreground">{text}</p>
            </article>
          ))}
        </section>
        <section className="space-y-5 rounded-2xl border border-border bg-card p-6">
          <h2 className="font-display text-xl font-semibold">Comece em quatro passos</h2>
          <ol className="space-y-4">
            {[
              [
                "Abra o aplicativo",
                "Extraia o ZIP, abra TelegramSync.exe e informe o código da licença do Mousefy.",
              ],
              [
                "Conecte sua conta",
                "Obtenha seu API ID e API Hash em my.telegram.org. Conecte sua conta no aplicativo com seu telefone, código e, se solicitada, senha de duas etapas.",
              ],
              [
                "Escolha seu canal e analise",
                "Em Editar links, escolha uma conversa, informe o novo link HTTPS e veja quais posts a sua conta pode editar.",
              ],
              [
                "Confira e aplique",
                "Revise o antes e depois. Clique em Aplicar todos os links e confirme para editar todos os posts pendentes da análise. A seleção e os filtros servem para conferir a lista.",
              ],
            ].map(([title, text], index) => (
              <li key={title} className="flex gap-3">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-brand-red">
                  {index + 1}
                </span>
                <div>
                  <h3 className="text-sm font-semibold">{title}</h3>
                  <p className="mt-1 text-sm leading-6 text-muted-foreground">{text}</p>
                </div>
              </li>
            ))}
          </ol>
          <a
            href="https://my.telegram.org"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 text-sm text-brand-red underline underline-offset-4"
          >
            Abrir portal oficial do Telegram <ArrowRight className="size-4" />
          </a>
        </section>
        <section className="space-y-3 rounded-2xl border border-border bg-card p-6">
          <h2 className="font-display text-xl font-semibold">Acompanhar e restaurar</h2>
          <p className="text-sm leading-6 text-muted-foreground">
            O painel mostra os posts pendentes, alterados, restaurados e ignorados. Você pode pausar
            a operação. Quando o Telegram exigir uma espera, o aplicativo mostra a contagem e retoma
            o lote ao terminar, enquanto permanecer aberto.
          </p>
          <p className="text-sm leading-6 text-muted-foreground">
            Em Análises anteriores, restaurar ou salvar relatório, consulte uma análise salva,
            exporte o relatório CSV ou use Restaurar textos originais. A restauração usa o backup
            local e preserva posts que receberam novas alterações depois da prévia.
          </p>
        </section>
        <aside className="space-y-3 rounded-2xl border border-border bg-secondary/40 p-6 text-sm leading-6 text-muted-foreground">
          <h2 className="font-semibold text-foreground">Requisitos para editar seu canal</h2>
          <p>
            Mantenha o computador, a internet e o aplicativo ligados durante a análise e a edição. O
            Telegram decide quais posts sua conta pode editar. Posts com botões e conteúdos não
            compatíveis são ignorados; confira os motivos no painel.
          </p>
          <p>
            As credenciais são protegidas pelo Windows. Preserve a pasta de dados do aplicativo para
            manter sua conta, suas análises e seus backups ao atualizar.
          </p>
        </aside>
      </div>
    </details>
  );
}

function TelegramLicense() {
  const { user } = usePlatformAccess();
  const { canExecute, requirePlan } = usePlanAccess();
  const queryClient = useQueryClient();
  const [code, setCode] = useState("");
  const [confirmRenewal, setConfirmRenewal] = useState(false);
  const [feedback, setFeedback] = useState("");
  const key = ["telegram-license", user?.id];
  const overview = useQuery({
    queryKey: key,
    enabled: canExecute && !!user,
    queryFn: () => manageMousefyTelegramLicense({ data: { action: "status" } }),
  });
  const change = useMutation({
    mutationFn: (action: { action: "issue" } | { action: "release"; telegramId: string }) =>
      manageMousefyTelegramLicense({ data: action }),
    onSuccess: ({ license, ...status }) => {
      queryClient.setQueryData(key, { ...status, license: null });
      if (license) setCode(license);
      setConfirmRenewal(false);
      setFeedback("");
    },
    onError: () => setFeedback("Não foi possível atualizar sua licença. Tente novamente."),
  });
  const license = overview.data;
  return (
    <section
      className="space-y-4 rounded-2xl border border-border bg-card p-5 sm:p-6"
      aria-label="Licença Mousefy"
    >
      <h2 className="font-display text-xl font-semibold">Licença Mousefy</h2>
      <p className="text-sm text-muted-foreground">
        Use o código no aplicativo Windows para vincular sua conta do Telegram ao Mousefy.
      </p>
      {!canExecute || license?.limit === 0 ? (
        <a className="saas-button saas-button-primary" href="/assinatura" onClick={requirePlan}>
          Ver planos
        </a>
      ) : overview.isPending ? (
        <p role="status">Consultando sua licença…</p>
      ) : overview.isError ? (
        <button
          type="button"
          className="saas-button saas-button-outline"
          onClick={() => void overview.refetch()}
        >
          Tentar consultar a licença novamente
        </button>
      ) : license ? (
        <>
          <p className="text-sm">
            {license.accounts.length} conta(s) vinculada(s)
            {license.limit === null ? " · Sem limite para administradores" : ` de ${license.limit}`}
          </p>
          {code && (
            <div className="space-y-2">
              <label className="block text-sm font-medium" htmlFor="telegram-license-code">
                Código da licença
              </label>
              <input
                id="telegram-license-code"
                className="w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-sm"
                value={code}
                readOnly
                onFocus={(event) => event.target.select()}
              />
              <button
                type="button"
                className="saas-button saas-button-outline"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(code);
                    setFeedback("Código copiado.");
                  } catch {
                    setFeedback("Selecione e copie o código acima.");
                  }
                }}
              >
                Copiar licença
              </button>
            </div>
          )}
          {confirmRenewal && (
            <p className="text-sm text-muted-foreground">
              O código anterior deixará de funcionar. Use o novo código nos computadores em que o
              Telegram Sync está instalado.
            </p>
          )}
          <button
            type="button"
            className="saas-button saas-button-primary"
            disabled={change.isPending}
            onClick={() => {
              if (license.issued && !confirmRenewal) setConfirmRenewal(true);
              else change.mutate({ action: "issue" });
            }}
          >
            {confirmRenewal
              ? "Confirmar novo código"
              : license.issued
                ? "Gerar novo código"
                : "Gerar código da licença"}
          </button>
          {license.accounts.length > 0 && (
            <ul className="divide-y divide-border border-t border-border">
              {license.accounts.map((telegramId) => (
                <li
                  key={telegramId}
                  className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
                >
                  <span>Conta Telegram {telegramId}</span>
                  <button
                    type="button"
                    className="saas-button saas-button-outline"
                    disabled={change.isPending}
                    onClick={() => change.mutate({ action: "release", telegramId })}
                  >
                    Desvincular
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="text-sm text-muted-foreground" role="status">
            {feedback}
          </p>
        </>
      ) : null}
    </section>
  );
}
