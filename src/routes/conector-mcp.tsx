import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/conector-mcp")({
  head: () => ({ meta: [{ title: "Conector MCP | Mousefy" }] }),
  component: ConnectorPage,
});

type Grant = { id: string; workspace_id?: string; workspace_name?: string; created_at: string };

async function access(action: "grants" | "revoke", grantId?: string) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw Error("Entre na Mousefy para gerenciar suas conexões.");
  const response = await fetch("/oauth/decision", {
    method: "POST",
    redirect: "error",
    cache: "no-store",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + session.access_token },
    body: JSON.stringify({ action, grantId }),
  });
  if (!response.ok) throw Error("Não foi possível consultar ou atualizar as conexões.");
  return response.json();
}

function ConnectorPage() {
  const [grants, setGrants] = useState<Grant[] | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [endpoint, setEndpoint] = useState("");
  useEffect(() => {
    let current = true;
    void fetch("/.well-known/oauth-protected-resource/api/mcp", { cache: "no-store", redirect: "error" })
      .then(async response => {
        if (!response.ok) throw Error();
        const { resource } = await response.json();
        if (!["https://mausehot.vercel.app/api/mcp", "https://mousefy.online/api/mcp",
          window.location.origin + "/api/mcp"].includes(resource)) throw Error();
        if (current) setEndpoint(resource);
      })
      .catch(() => { if (current) setEndpoint("unavailable"); });
    void access("grants").then(data => {
      if (current) setGrants(Array.isArray(data.grants) ? data.grants : []);
    }).catch((error: Error) => {
      if (current) setNotice(error.message);
    });
    return () => { current = false; };
  }, []);
  async function revoke(id: string) {
    setBusy(true);
    setNotice("");
    try {
      await access("revoke", id);
      setGrants(previous => previous?.filter(grant => grant.id !== id) ?? []);
      setNotice("Acesso revogado.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Não foi possível revogar a conexão.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <AppShell>
      <main className="workspace-overview mx-auto max-w-5xl px-4 py-6 sm:px-8 sm:py-9">
        <header className="operate-heading">
          <div>
            <h1>Conector MCP</h1>
            <p>Conecte um cliente de IA à Mousefy e acompanhe o status dos Reels.</p>
          </div>
        </header>
        <section className="mt-6 rounded-xl border border-border bg-card p-5" aria-labelledby="mcp-access">
          <h2 id="mcp-access" className="text-lg font-semibold">Conectar com OAuth</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Adicione o endereço abaixo a um cliente compatível e autorizado. Depois, entre na Mousefy e escolha a operação que deseja compartilhar.
          </p>
          {endpoint === "unavailable" ? <p role="alert">Não foi possível consultar o endereço oficial. Recarregue a página para tentar novamente.</p> : endpoint && <div className="mt-4 flex flex-wrap items-center gap-3">
            <code className="break-all text-sm">{endpoint}</code>
            <button type="button" className="saas-button saas-button-outline" onClick={() => {
              if (!navigator.clipboard?.writeText) { setNotice("Selecione e copie o endereço acima."); return; }
              void navigator.clipboard.writeText(endpoint).then(() => setNotice("Endereço copiado."))
                .catch(() => setNotice("Selecione e copie o endereço acima."));
            }}>Copiar endereço</button>
          </div>}
        </section>
        <section className="mt-6 rounded-xl border border-border bg-card p-5" aria-labelledby="mcp-grants">
          <h2 id="mcp-grants" className="text-lg font-semibold">Conexões autorizadas</h2>
          {grants?.length === 0 && <p className="mt-2 text-sm text-muted-foreground">Nenhuma conexão autorizada.</p>}
          {grants === null && !notice && <p className="mt-2 text-sm">Carregando…</p>}
          {grants?.length ? <ul className="mt-3 divide-y divide-border">
            {grants.map(grant => (
              <li key={grant.id} className="flex items-center justify-between gap-3 py-3">
                <span className="text-sm">{grant.workspace_name || grant.workspace_id || "Operação Mousefy"}</span>
                <button type="button" className="saas-button saas-button-outline" disabled={busy} onClick={() => void revoke(grant.id)}>Revogar acesso</button>
              </li>
            ))}
          </ul> : null}
          <p className="mt-2 text-sm" role="status">{notice}</p>
        </section>
      </main>
    </AppShell>
  );
}
