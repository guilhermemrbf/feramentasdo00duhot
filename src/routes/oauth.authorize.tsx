import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { supabase } from "@/integrations/supabase/client";
export const Route = createFileRoute("/oauth/authorize")({
  component: Consent,
  head: () => ({
    meta: [
      { name: "referrer", content: "no-referrer" },
      { name: "robots", content: "noindex,nofollow" },
    ],
  }),
});
async function decide(
  query: string,
  action: "review" | "approve" | "deny",
  workspaceId?: string,
  approvedScope?: string,
) {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw Error();
  const response = await fetch("/oauth/decision", {
    method: "POST",
    redirect: "error",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + session.access_token,
    },
    body: JSON.stringify({ query, action, workspaceId, approvedScope }),
  });
  if (!response.ok) throw Error();
  return response.json();
}
function Consent() {
  const { user } = usePlatformAccess();
  const userId = user?.id;
  const [review, setReview] = useState<{
    query: string;
    callback: string;
    user: string;
    scope: string;
    workspaces: { id: string; name: string }[];
  } | null>(null);
  const [workspace, setWorkspace] = useState("");
  const [confirmedWrite, setConfirmedWrite] = useState(false);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    const query = window.location.search;
    setReview(null);
    setError(false);
    if (userId)
      void decide(query, "review")
        .then((result) => {
          if (active) {
            setWorkspace("");
            setConfirmedWrite(false);
            setReview({
              query,
              callback: result.callback,
              user: userId,
              scope: result.scope,
              workspaces: result.workspaces,
            });
          }
        })
        .catch(() => {
          if (active) setError(true);
        });
    return () => {
      active = false;
    };
  }, [userId]);
  const write = review?.scope === "mousefy:read mousefy:write";
  const detailedRead = write || review?.scope === "mousefy:read";
  async function choose(action: "approve" | "deny") {
    if (!review || busy || review.user !== user?.id || review.query !== window.location.search)
      return;
    if (action === "approve" && (!workspace || (write && !confirmedWrite))) return;
    setBusy(true);
    try {
      const { redirect } = await decide(
        review.query,
        action,
        workspace,
        action === "approve" ? review.scope : undefined,
      );
      const target = new URL(redirect);
      target.search = "";
      if (target.href !== review.callback) throw Error();
      window.location.assign(redirect);
    } catch {
      setError(true);
      setBusy(false);
    }
  }
  return (
    <main className="access-standalone">
      <section className="access-form-panel access-status-panel" aria-labelledby="consent-title">
        <h1 id="consent-title">
          {write
            ? "Permitir que o Codex opere este espaço?"
            : "Permitir que o Codex consulte este espaço?"}
        </h1>
        {error ? (
          <p role="alert">
            Pedido indisponível ou inválido. Volte ao aplicativo e inicie outra conexão.
          </p>
        ) : !review ? (
          <p role="status">Conferindo o pedido…</p>
        ) : (
          <>
            <p>Conta Mousefy · {user?.email}</p>
            <p>
              {detailedRead
                ? "Por 10 minutos, o Codex poderá consultar perfis conectados, a biblioteca, a agenda, os resultados de Reels e Stories e as regras e eventos do Direct no espaço escolhido."
                : "Por 10 minutos, o Codex poderá consultar quantos Reels estão agendados ou em processamento e o próximo horário de publicação."}
            </p>
            <label className="block text-left">
              Espaço de trabalho
              <select
                className="field mt-2 w-full"
                value={workspace}
                disabled={busy}
                onChange={(event) => {
                  setWorkspace(event.target.value);
                  setConfirmedWrite(false);
                }}
              >
                <option value="">Selecione um espaço</option>
                {review.workspaces.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} · {w.id.slice(0, 8)}
                  </option>
                ))}
              </select>
            </label>
            {!review.workspaces.length && (
              <p role="status">Nenhum espaço com permissão disponível.</p>
            )}
            {write && (
              <label className="block text-left">
                <input
                  type="checkbox"
                  checked={confirmedWrite}
                  disabled={busy || !workspace}
                  onChange={(event) => setConfirmedWrite(event.target.checked)}
                />{" "}
                Autorizo o Codex a criar, mover e cancelar agendamentos de Reels e Stories e criar,
                ativar ou pausar regras do Direct no espaço escolhido.
              </label>
            )}
            <p>Você pode revogar o acesso em Conector MCP.</p>
            <p className="break-all text-sm">Retorno autorizado · {review.callback}</p>
            <div className="access-status-actions">
              <button
                type="button"
                disabled={busy}
                onClick={() => void choose("deny")}
                className="saas-button saas-button-outline"
              >
                Recusar
              </button>
              <button
                type="button"
                disabled={busy || !workspace || (write && !confirmedWrite)}
                onClick={() => void choose("approve")}
                className="saas-button saas-button-primary"
              >
                {write ? "Permitir alterações" : "Permitir leitura"}
              </button>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
