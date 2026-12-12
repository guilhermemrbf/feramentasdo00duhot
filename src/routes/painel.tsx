import { ArrowUpRight } from "lucide-react";
import { useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { canExecuteTools } from "@/lib/platform-access";
import { AppShell, POST_SHORTCUTS } from "@/components/AppShell";
import { usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { dashboardGreeting } from "@/lib/dashboard-greeting";
import { SalesDashboard } from "@/components/sales/SalesDashboard";
import { AutomaticPostOverview } from "@/components/postkit/AutomaticPostOverview";

export const Route = createFileRoute("/painel")({
  head: () => ({ meta: [{ title: "Dashboard | Mousefy" }] }),
  component: WorkspaceHome,
});

function WorkspaceHome() {
  const { status, user, offsetMs, isLoading, isError, refresh } = usePlatformAccess();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  const toolsLink = (
    <Link
      to="/ferramentas"
      className="workspace-primary-action inline-flex min-h-11 items-center gap-2 rounded-[var(--control-radius)] px-4 text-sm font-semibold"
    >
      Ver todas as ferramentas <ArrowUpRight size={17} aria-hidden />
    </Link>
  );
  return (
    <AppShell>
      <main className="workspace-overview mx-auto max-w-7xl px-4 py-6 sm:px-8 sm:py-9">
        <header className="operate-heading workspace-dashboard-heading brand-stage">
          <div>
            <h1>{dashboardGreeting(new Date(now + offsetMs), user, status === "admin")}</h1>
            <p>
              {new Intl.DateTimeFormat("pt-BR", {
                weekday: "long",
                day: "numeric",
                month: "long",
                year: "numeric",
                timeZone: "America/Sao_Paulo",
              }).format(now + offsetMs)}
            </p>
            {status === "approved" && (
              <Link to="/assinatura" className="mt-2 inline-block text-sm underline">
                Gerenciar assinatura
              </Link>
            )}
          </div>
          {toolsLink}
        </header>
        <nav aria-label="Atalhos do Automatic Post" className="mb-6 grid gap-2 md:grid-cols-3">
          {POST_SHORTCUTS.map(({ tab, title, description, icon: Icon }) => (
            <Link
              key={tab}
              to="/automacao-instagram"
              search={{ tab }}
              className="group flex items-center gap-3 rounded-2xl border border-border bg-card p-4 transition-colors hover:border-brand-red/60 focus-visible:border-brand-red"
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-brand-red">
                <Icon size={20} aria-hidden />
              </span>
              <span className="flex-1">
                <strong className="block text-sm">{title}</strong>
                <span className="mt-1 block text-xs text-muted-foreground">{description}</span>
              </span>
              <ArrowUpRight
                size={16}
                aria-hidden
                className="text-muted-foreground group-hover:text-brand-red"
              />
            </Link>
          ))}
        </nav>
        {isError ? (
          <p role="alert">
            Não foi possível verificar seu acesso.{" "}
            <button className="underline" onClick={() => void refresh()}>
              Tentar novamente
            </button>
          </p>
        ) : isLoading ? (
          <p role="status">Verificando acesso…</p>
        ) : !canExecuteTools(status) ? (
          <section className="rounded-2xl border border-border bg-card p-6 sm:p-8">
            <h2 className="font-display text-xl font-bold">Explore a Mousefy</h2>
            <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">
              Conheça as ferramentas e marque suas favoritas com a estrela. Para agendar publicações
              e acompanhar suas vendas aqui, ative um plano.
            </p>
            <Link
              to="/assinatura"
              className="workspace-primary-action mt-5 inline-flex min-h-11 items-center rounded-xl px-5 text-sm font-semibold"
            >
              Comparar planos
            </Link>
          </section>
        ) : (
          <SalesDashboard
            embedded
            renderOverview={(period, salesMetrics) => (
              <AutomaticPostOverview period={period} salesMetrics={salesMetrics} />
            )}
          />
        )}
      </main>
    </AppShell>
  );
}
