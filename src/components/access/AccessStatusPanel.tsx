import { ArrowLeft, LoaderCircle, LogOut, Mail, TriangleAlert } from "lucide-react";
import { Link, useRouterState } from "@tanstack/react-router";
import { type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { isPublicRoute } from "@/lib/platform-access";
import { usePlatformAccess } from "./PlatformAccessProvider";

export function AccessStatusPanel() {
  const { user, isError, refresh } = usePlatformAccess();
  const Icon = isError ? TriangleAlert : Mail;
  return (
    <div className="access-form-panel access-status-panel">
      <Icon className="size-6" aria-hidden />
      <div role="status">
        <h2>{isError ? "Não foi possível carregar sua conta" : "Confirme seu e-mail"}</h2>
        <p>
          {isError
            ? "Tente novamente para continuar."
            : "Abra a mensagem de confirmação que enviamos ao seu endereço."}
        </p>
        {user?.email && <p className="access-account-email">{user.email}</p>}
      </div>
      <div className="access-status-actions">
        {isError && (
          <button
            type="button"
            className="saas-button saas-button-outline"
            onClick={() => void refresh()}
          >
            Tentar novamente
          </button>
        )}
        {user && (
          <button
            type="button"
            className="saas-button saas-button-outline"
            onClick={() => void supabase.auth.signOut()}
          >
            <LogOut size={16} aria-hidden /> Sair da conta
          </button>
        )}
      </div>
    </div>
  );
}

export function PlatformGate({ children }: { children: ReactNode }) {
  const access = usePlatformAccess();
  const path = useRouterState({
    select: (state) => state.location.pathname.replace(/\/$/, "") || "/",
  });
  const handoff = useRouterState({
    select: (state) =>
      state.location.pathname === "/vendas/meta" && "metaLink" in state.location.search,
  });
  if (isPublicRoute(path)) return children;
  if (access.isSessionLoading || (path === "/aprovacoes" && access.isLoading)) {
    return (
      <main className="access-standalone">
        <p role="status">
          <LoaderCircle className="inline size-4 animate-spin" aria-hidden /> Carregando sua sessão…
        </p>
      </main>
    );
  }
  if (access.user && (path !== "/aprovacoes" || (!access.isError && access.status === "admin")))
    return children;
  const adminBlocked = path === "/aprovacoes" && !!access.user && !access.isError;
  return (
    <main className="access-standalone">
      {adminBlocked ? (
        <div className="access-form-panel access-status-panel">
          <h1>Área da administração</h1>
          <p>Apenas a administração pode gerar convites de teste.</p>
          <Link to="/painel" className="saas-button saas-button-outline">
            <ArrowLeft size={17} aria-hidden /> Voltar ao painel
          </Link>
        </div>
      ) : access.user || access.isError ? (
        <AccessStatusPanel />
      ) : (
        <div className="access-form-panel access-status-panel">
          <h1>Entre para usar o Mousefy</h1>
          {handoff || path === "/oauth/authorize" ? (
            <>
              <p>
                {path === "/oauth/authorize"
                  ? "Entre na Mousefy e volte para esta aba para revisar o acesso do Codex."
                  : "Entre com a mesma conta Mousefy que criou o link e volte para esta aba."}
              </p>
              <a
                href="/#acesso"
                target="_blank"
                rel="noreferrer"
                className="saas-button saas-button-primary"
              >
                Entrar na Mousefy em outra aba
              </a>
            </>
          ) : (
            <>
              <p>Faça login ou crie uma conta para explorar as ferramentas.</p>
              <Link to="/" hash="acesso" className="saas-button saas-button-primary">
                Entrar ou criar conta
              </Link>
            </>
          )}
        </div>
      )}
    </main>
  );
}
