import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/conector-mcp")({
  head: () => ({ meta: [{ title: "Conector MCP | Mousefy" }] }),
  component: ConnectorPage,
});

const writeScope = "mousefy:write";
const readScope = "mousefy:read";

type Grant = { id: string; workspace_id?: string; workspace_name?: string; scope?: string };
type Resource = { address: string; offersRead: boolean; offersWrite: boolean };

async function access(action: "grants" | "revoke", grantId?: string) {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw Error("Entre na Mousefy para gerenciar suas conexões.");
  const response = await fetch("/oauth/decision", {
    method: "POST",
    redirect: "error",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + session.access_token,
    },
    body: JSON.stringify({ action, grantId }),
  });
  if (!response.ok) throw Error("Não foi possível consultar ou atualizar as conexões.");
  return response.json();
}

function ConnectorPage() {
  const [grants, setGrants] = useState<Grant[] | null>(null);
  const [grantError, setGrantError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [resource, setResource] = useState<Resource | "unavailable" | null>(null);
  const grantsHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let current = true;
    void fetch("/.well-known/oauth-protected-resource/api/mcp", {
      cache: "no-store",
      redirect: "error",
    })
      .then(async (response) => {
        if (!response.ok) throw Error();
        const { resource: address, scopes_supported } = await response.json();
        if (
          ![
            "https://mausehot.vercel.app/api/mcp",
            "https://mousefy.online/api/mcp",
            window.location.origin + "/api/mcp",
          ].includes(address)
        )
          throw Error();
        if (current) {
          setResource({
            address,
            offersRead: Array.isArray(scopes_supported) && scopes_supported.includes(readScope),
            offersWrite: Array.isArray(scopes_supported) && scopes_supported.includes(writeScope),
          });
        }
      })
      .catch(() => {
        if (current) setResource("unavailable");
      });

    void access("grants")
      .then((data) => {
        if (!Array.isArray(data.grants)) throw Error("Não foi possível consultar as conexões.");
        if (current) setGrants(data.grants);
      })
      .catch((error: Error) => {
        if (current) setGrantError(error.message);
      });
    return () => {
      current = false;
    };
  }, []);

  async function revoke(id: string) {
    setBusy(true);
    setNotice("");
    try {
      const result = await access("revoke", id);
      if (result.revoked !== true) {
        throw Error("A revogação não foi confirmada. Recarregue a página para conferir o acesso.");
      }
      setGrants((previous) => previous?.filter((grant) => grant.id !== id) ?? []);
      setNotice("Acesso revogado.");
      grantsHeading.current?.focus();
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
            <p>Conecte um cliente de IA à Mousefy e gerencie o acesso a cada operação.</p>
          </div>
        </header>

        <section
          className="mt-6 rounded-xl border border-border bg-card p-4 sm:p-5"
          aria-labelledby="mcp-access"
        >
          <h2 id="mcp-access" className="text-lg font-semibold">
            Conectar com OAuth
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Adicione o endereço abaixo a um cliente de IA compatível. Em seguida, entre na Mousefy e
            escolha a operação que deseja compartilhar.
          </p>
          {resource === "unavailable" ? (
            <p className="mt-3 text-sm" role="alert">
              Não foi possível consultar o endereço oficial. Recarregue a página para tentar
              novamente.
            </p>
          ) : resource ? (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <code className="min-w-0 break-all text-sm">{resource.address}</code>
              <button
                type="button"
                className="saas-button saas-button-outline"
                onClick={() => {
                  if (!navigator.clipboard?.writeText) {
                    setNotice("Selecione e copie o endereço acima.");
                    return;
                  }
                  void navigator.clipboard
                    .writeText(resource.address)
                    .then(() => setNotice("Endereço copiado."))
                    .catch(() => setNotice("Selecione e copie o endereço acima."));
                }}
              >
                Copiar endereço
              </button>
            </div>
          ) : (
            <p className="mt-3 text-sm" role="status">
              Consultando o endereço do conector…
            </p>
          )}
        </section>

        <section
          className="mt-6 rounded-xl border border-border bg-card p-4 sm:p-5"
          aria-labelledby="mcp-permissions"
        >
          <h2 id="mcp-permissions" className="text-lg font-semibold">
            Permissões do conector
          </h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <div className="rounded-lg border border-border p-4">
              <h3 className="font-medium">Somente leitura</h3>
              <p className="mt-2 text-sm text-muted-foreground">
                {resource && resource !== "unavailable" && resource.offersRead
                  ? "Consulte perfis, biblioteca de vídeos, agenda, regras e eventos do Direct e resultados de publicação na operação autorizada."
                  : "Consulte o status dos Reels na operação autorizada."}
              </p>
            </div>
            <div className="rounded-lg border border-border p-4">
              <h3 className="font-medium">Permitir alterações</h3>
              <p className="mt-2 text-sm text-muted-foreground">
                A permissão opcional <code>mousefy:write</code> pode permitir agendar um Reel normal
                ou um Story sem adesivos, reagendar ou cancelar um agendamento e pausar ou ativar
                regras do Direct na operação autorizada.
              </p>
              <p className="mt-2 text-sm">
                {resource && resource !== "unavailable" && resource.offersWrite
                  ? "Disponível para clientes que solicitam essa permissão."
                  : "A disponibilidade depende da configuração do conector e do cliente de IA."}
              </p>
            </div>
          </div>
          <p className="mt-4 text-sm text-muted-foreground">
            Para conceder acesso a alterações, reconecte pelo cliente de IA que solicita essa
            permissão e autorize na Mousefy. Para remover uma autorização, revogue o acesso
            correspondente abaixo. Se quiser voltar a conectar somente para leitura, deixe a
            permissão de alterações desmarcada na próxima autorização.
          </p>
        </section>

        <section
          className="mt-6 rounded-xl border border-border bg-card p-4 sm:p-5"
          aria-labelledby="mcp-grants"
        >
          <h2 id="mcp-grants" ref={grantsHeading} tabIndex={-1} className="text-lg font-semibold">
            Conexões autorizadas
          </h2>
          {grantError && (
            <p className="mt-2 text-sm" role="alert">
              {grantError}
            </p>
          )}
          {grants?.length === 0 && (
            <p className="mt-2 text-sm text-muted-foreground">Nenhuma conexão autorizada.</p>
          )}
          {grants === null && !grantError && (
            <p className="mt-2 text-sm" role="status">
              Carregando conexões…
            </p>
          )}
          {grants?.length ? (
            <ul className="mt-3 divide-y divide-border">
              {grants.map((grant) => {
                const workspace = grant.workspace_name || grant.workspace_id || "Operação Mousefy";
                const scopes = grant.scope?.split(/\s+/) ?? [];
                const permission = scopes.includes(writeScope)
                  ? "Leitura e alterações"
                  : scopes.includes(readScope)
                    ? "Somente leitura"
                    : "Somente status dos Reels";
                return (
                  <li
                    key={grant.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                  >
                    <div className="min-w-0 break-words text-sm">
                      <p className="font-medium">{workspace}</p>
                      <p className="text-muted-foreground">{permission}</p>
                    </div>
                    <button
                      type="button"
                      className="saas-button saas-button-outline"
                      disabled={busy}
                      aria-label={`Revogar acesso a ${workspace} (${permission})`}
                      onClick={() => void revoke(grant.id)}
                    >
                      Revogar acesso
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </section>
        <p className="mt-2 text-sm" role="status">
          {notice}
        </p>
      </main>
    </AppShell>
  );
}
