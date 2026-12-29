import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { WorkspaceGate, type Workspace } from "@/components/postkit/WorkspaceGate";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/piloto-tiktok")({
  head: () => ({
    meta: [
      { title: "Piloto TikTok | Mousefy" },
      { name: "robots", content: "noindex,nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: TikTokPilotPage,
});

function TikTokPilotPage() {
  const { user } = usePlatformAccess();
  if (!user) return null;

  return (
    <WorkspaceGate>
      {(workspace, controls) => (
        <main className="mx-auto w-full max-w-xl px-4 py-8 sm:px-8 sm:py-12">
          <section className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-6">
            <h1 className="text-2xl font-semibold">Piloto TikTok</h1>
            <p className="text-sm text-muted-foreground">
              Autorize a conta no TikTok para validar a conexão com a Mousefy. Nenhum vídeo será
              publicado nesta etapa.
            </p>
            {controls}
            <p className="break-words text-sm">
              Operação selecionada: <strong>{workspace.name}</strong>
            </p>
            {workspace.owner_id === user.id ? (
              <ConnectTikTok
                key={user.id + ":" + workspace.id}
                userId={user.id}
                workspace={workspace}
              />
            ) : (
              <p role="status" className="text-sm">
                Esta operação só pode iniciar a conexão pela conta de quem é proprietário.
              </p>
            )}
          </section>
        </main>
      )}
    </WorkspaceGate>
  );
}

function ConnectTikTok({ userId, workspace }: { userId: string; workspace: Workspace }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function connect() {
    if (busy) return;
    setBusy(true);
    setError("");
    const retryMessage = "Não foi possível abrir a autorização do TikTok. Tente novamente.";
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session || session.user.id !== userId) {
        setError("Entre novamente na Mousefy para continuar.");
        setBusy(false);
        return;
      }

      const response = await fetch("/api/social/tiktok/oauth/pilot/start", {
        method: "POST",
        redirect: "error",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + session.access_token,
        },
        body: JSON.stringify({ workspaceId: workspace.id }),
      });
      if (!response.ok) {
        setError(
          response.status === 401
            ? "Entre novamente na Mousefy para continuar."
            : response.status === 403 || response.status === 404
              ? "O piloto está indisponível para esta conta e operação."
              : retryMessage,
        );
        setBusy(false);
        return;
      }

      const { authorizationUrl } = await response.json();
      if (typeof authorizationUrl !== "string") throw new Error();
      const target = new URL(authorizationUrl);
      if (
        target.origin !== "https://www.tiktok.com" ||
        target.pathname !== "/v2/auth/authorize/" ||
        target.username ||
        target.password
      ) {
        throw new Error();
      }
      window.location.assign(target.href);
    } catch {
      setError(retryMessage);
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <button
        type="button"
        className="saas-button saas-button-primary min-h-11 w-full sm:w-auto"
        onClick={() => void connect()}
        disabled={busy}
      >
        Conectar TikTok
      </button>
      <p role="status" className="text-sm">
        {busy && "Abrindo a autorização do TikTok…"}
      </p>
      {error && (
        <p role="alert" className="text-sm">
          {error}
        </p>
      )}
    </div>
  );
}
