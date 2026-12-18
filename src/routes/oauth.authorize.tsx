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
async function decide(query: string, action: "review" | "approve" | "deny", workspaceId?: string) {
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
    body: JSON.stringify({ query, action, workspaceId }),
  });
  if (!response.ok) throw Error();
  return response.json();
}
function Consent() {
  const { user } = usePlatformAccess();
  const [review, setReview] = useState<{
    query: string;
    callback: string;
    user: string;
    workspaces: { id: string; name: string }[];
  } | null>(null);
  const [workspace, setWorkspace] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    const query = window.location.search;
    setReview(null);
    setError(false);
    if (user)
      void decide(query, "review")
        .then((result) => {
          if (active) {
            setWorkspace("");
            setReview({
              query,
              callback: result.callback,
              user: user.id,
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
  }, [user?.id]);
  async function choose(action: "approve" | "deny") {
    if (!review || busy || review.user !== user?.id || review.query !== window.location.search)
      return;
    setBusy(true);
    try {
      const { redirect } = await decide(review.query, action, workspace);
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
        <h1 id="consent-title">Permitir que o Codex consulte os Reels?</h1>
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
              Por 10 minutos, o Codex poderá consultar quantos Reels estão agendados ou em
              processamento e o próximo horário de publicação neste espaço.
            </p>
            <label className="block text-left">
              Espaço de trabalho
              <select
                className="field mt-2 w-full"
                value={workspace}
                disabled={busy}
                onChange={(event) => setWorkspace(event.target.value)}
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
            <p>O acesso não permite publicar vídeos, agendar ou enviar mensagens.</p>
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
                disabled={busy || !workspace}
                onClick={() => void choose("approve")}
                className="saas-button saas-button-primary"
              >
                Permitir leitura
              </button>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
