import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { WorkspaceGate, type Workspace } from "@/components/postkit/WorkspaceGate";
import { TikTokPilotSchedule } from "@/components/postkit/TikTokPilotSchedule";
import { supabase } from "@/integrations/supabase/client";
import { useTikTokPilot } from "@/hooks/useTikTokPilot";

export const Route = createFileRoute("/piloto-tiktok")({
  head: () => ({
    meta: [
      { title: "Piloto TikTok | Mousefy" },
      { name: "robots", content: "noindex,nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    social_oauth?: "error";
    reason?: "denied";
  } => ({
    social_oauth: search.social_oauth === "error" ? ("error" as const) : undefined,
    reason: search.reason === "denied" ? ("denied" as const) : undefined,
  }),
  component: TikTokPilotPage,
});

function TikTokPilotPage() {
  const { user } = usePlatformAccess();
  const { social_oauth: oauth, reason } = Route.useSearch();
  if (!user) return null;

  return (
    <WorkspaceGate>
      {(workspace, controls) => (
        <main className="mx-auto w-full max-w-[1200px] min-w-0 space-y-4 px-4 py-5 sm:px-6 sm:py-8">
          <header className="space-y-3 rounded-2xl border border-border bg-card p-4 sm:p-6">
            <h1 className="font-display text-xl font-semibold tracking-tight sm:text-2xl">
              Automatic Post · TikTok
            </h1>
            <p className="text-sm text-muted-foreground">
              Piloto privado com agendamento de vídeos na visibilidade Somente eu.
            </p>
            {controls}
            <p className="break-words text-sm">
              Operação <strong>{workspace.name}</strong>
            </p>
          </header>
          {workspace.owner_id === user.id ? (
            <AuthorizedPilot
              key={user.id + ":" + workspace.id}
              userId={user.id}
              workspace={workspace}
              connectionError={
                oauth === "error"
                  ? reason === "denied"
                    ? "Autorização cancelada no TikTok."
                    : "A conexão não foi concluída. Confira o perfil e tente novamente."
                  : undefined
              }
            />
          ) : (
            <p role="status" className="text-sm">
              O piloto está disponível para o proprietário da operação autorizada.
            </p>
          )}
        </main>
      )}
    </WorkspaceGate>
  );
}

function AuthorizedPilot({
  userId,
  workspace,
  connectionError,
}: {
  userId: string;
  workspace: Workspace;
  connectionError?: string;
}) {
  const access = useTikTokPilot(workspace.id);
  if (access === "loading") return <p role="status">Consultando o acesso ao piloto…</p>;
  if (access === "error")
    return <p role="alert">Não foi possível consultar o acesso. Atualize a página.</p>;
  if (access !== "allowed")
    return <p role="status">O piloto está indisponível para esta conta e operação.</p>;
  return (
    <TikTokPilotSchedule
      userId={userId}
      workspaceId={workspace.id}
      connect={<ConnectTikTok userId={userId} workspace={workspace} />}
      connectionError={connectionError}
    />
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
