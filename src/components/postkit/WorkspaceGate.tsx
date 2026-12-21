import { useEffect, useState, type ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Loader2, LogOut, Users } from "lucide-react";
import {
  useLoginProviders,
  providerNames,
  signInWithProvider,
  type LoginProvider,
} from "@/lib/social-sign-in";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/AppShell";
import { WorkspaceSelect } from "@/components/ui/workspace-select";
import type { PostkitDatabase } from "@/lib/postkit-database";
import { postkitWorkspaceStorageKey as STORAGE_KEY } from "@/lib/postkit-dashboard-data";
import {
  createPostkitInvitation,
  getPostkitSession,
  hashPostkitInvitation,
} from "@/lib/postkit-access";

export type Workspace = { id: string; name: string; timezone: string; owner_id: string };
const PENDING_INVITE_KEY = "postkit.pending-invite";
const client = () => supabase as unknown as SupabaseClient<PostkitDatabase>;
let opening: {
  userId: string;
  promise: Promise<{ list: Workspace[]; selected: string }>;
} | null = null;

function invitationToken() {
  try {
    return (
      new URLSearchParams(window.location.hash.slice(1)).get("postkit-invite") ??
      sessionStorage.getItem(PENDING_INVITE_KEY)
    );
  } catch {
    return null;
  }
}

function openWorkspace(userId: string) {
  if (opening?.userId === userId) return opening.promise;
  const promise = (async () => {
    let selected = "";
    try {
      selected = localStorage.getItem(STORAGE_KEY) ?? "";
    } catch {
      /* optional */
    }
    const invite = invitationToken();
    if (invite) {
      const accepted = await client().rpc("accept_postkit_device_invite", {
        p_token_hash: await hashPostkitInvitation(invite),
      });
      if (accepted.error || !accepted.data) {
        throw new Error("O convite expirou ou já foi usado. Peça um novo convite à equipe.");
      }
      selected = accepted.data;
      try {
        sessionStorage.removeItem(PENDING_INVITE_KEY);
        localStorage.setItem(STORAGE_KEY, selected);
      } catch {
        /* optional */
      }
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    const result = await client().rpc("ensure_postkit_workspace");
    if (result.error || !result.data?.length) {
      throw new Error("Não foi possível abrir sua operação. Confira o acesso e tente novamente.");
    }
    return { list: result.data, selected };
  })();
  const current = { userId, promise };
  opening = current;
  void promise
    .finally(() => {
      if (opening === current) opening = null;
    })
    .catch(() => undefined);
  return promise;
}

function SocialAccessCard({ error }: { error: string }) {
  const loginProviders = useLoginProviders();
  const [busy, setBusy] = useState<LoginProvider | null>(null);
  const [message, setMessage] = useState("");
  const signIn = async (provider: LoginProvider) => {
    if (busy) return;
    setBusy(provider);
    setMessage("");
    try {
      const invite = new URLSearchParams(window.location.hash.slice(1)).get("postkit-invite");
      if (invite) sessionStorage.setItem(PENDING_INVITE_KEY, invite);
      await signInWithProvider(
        provider,
        window.location.origin + window.location.pathname + window.location.search,
      );
    } catch {
      setMessage(
        `Não foi possível iniciar o acesso com ${providerNames[provider]}. Tente novamente.`,
      );
      setBusy(null);
    }
  };
  return (
    <AppShell>
      <div className="mx-auto my-16 max-w-md rounded-lg border border-border bg-card p-6 text-center">
        <h2 className="font-display text-lg font-semibold">Entrar no Mousefy</h2>
        <p className="mt-2 text-xs leading-5 text-muted-foreground">
          Use a mesma conta que você usa no Mousefy para abrir sua operação.
        </p>
        {loginProviders.map((provider) => (
          <button
            key={provider}
            type="button"
            onClick={() => void signIn(provider)}
            disabled={busy !== null}
            className="mt-5 w-full rounded-md bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-50"
          >
            {busy === provider
              ? `Abrindo ${providerNames[provider]}…`
              : `Continuar com ${providerNames[provider]}`}
          </button>
        ))}
        {(error || message) && (
          <p role="alert" className="mt-3 text-xs text-muted-foreground">
            {message || error}
          </p>
        )}
      </div>
    </AppShell>
  );
}

export function WorkspaceGate({
  children,
  preferredWorkspaceId,
}: {
  preferredWorkspaceId?: string;
  children: (workspace: Workspace, workspaceControls: ReactNode) => ReactNode;
}) {
  const [authUserId, setAuthUserId] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [list, setList] = useState<Workspace[] | null>(null);
  const [currentId, setCurrentId] = useState("");
  const [userId, setUserId] = useState("");
  const [error, setError] = useState("");
  const [authError, setAuthError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    let authEventReceived = false;
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      authEventReceived = true;
      setAuthUserId(nextSession?.user.id ?? null);
      setAuthReady(true);
      setAuthError("");
    });
    void getPostkitSession(supabase.auth)
      .then((currentSession) => {
        if (!active || authEventReceived) return;
        setAuthUserId(currentSession?.user.id ?? null);
        setAuthReady(true);
        setAuthError("");
      })
      .catch(() => {
        if (!active || authEventReceived) return;
        setAuthError("Não foi possível recuperar a sessão. Atualize a página e tente novamente.");
        setAuthReady(true);
      });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!authReady || !authUserId) {
      setList(null);
      return;
    }
    let active = true;
    setError("");
    void openWorkspace(authUserId)
      .then((value) => {
        if (active) {
          setList(value.list);
          setCurrentId(
            value.list.some((workspace) => workspace.id === preferredWorkspaceId)
              ? preferredWorkspaceId!
              : value.selected,
          );
          setUserId(authUserId);
        }
      })
      .catch((reason) => {
        if (active) {
          setList([]);
          setError(
            reason instanceof Error ? reason.message : "Não foi possível abrir sua operação.",
          );
        }
      });
    return () => {
      active = false;
    };
  }, [authReady, authUserId, retry, preferredWorkspaceId]);

  if (!authReady)
    return (
      <AppShell>
        <Loader2 className="mx-auto my-20 size-5 animate-spin text-muted-foreground" />
      </AppShell>
    );
  if (!authUserId) return <SocialAccessCard error={authError} />;
  const current =
    userId === authUserId
      ? (list?.find((workspace) => workspace.id === currentId) ?? list?.[0])
      : undefined;
  if (!current)
    return (
      <AppShell>
        <div className="mx-auto my-16 max-w-md rounded-lg border border-border bg-card p-6 text-center">
          {error ? (
            <>
              <p role="alert" className="text-sm">
                {error}
              </p>
              <button
                className="mt-4 rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground"
                onClick={() => setRetry((value) => value + 1)}
              >
                Tentar novamente
              </button>
              <button
                className="mt-4 block w-full text-xs text-muted-foreground"
                onClick={() => void supabase.auth.signOut()}
              >
                Sair da conta
              </button>
            </>
          ) : (
            <>
              <Loader2 className="mx-auto size-6 animate-spin text-brand-red" />
              <p className="mt-3 text-sm">Abrindo sua operação…</p>
            </>
          )}
        </div>
      </AppShell>
    );
  return children(
    current,
    <div className="mx-auto flex w-full max-w-[1600px] flex-wrap items-center gap-x-4 px-4 pt-3 sm:px-6">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-xs">
        <span className="text-muted-foreground">Sua operação</span>
        <WorkspaceSelect
          label="Operação atual"
          value={current.id}
          className="w-auto max-w-full min-w-36"
          options={(list ?? []).map((workspace) => ({
            value: workspace.id,
            label: workspace.name,
          }))}
          onValueChange={(value) => {
            setCurrentId(value);
            try {
              localStorage.setItem(STORAGE_KEY, value);
            } catch {
              /* optional */
            }
          }}
        />
        <button
          aria-label="Sair da conta"
          title="Sair"
          onClick={() => void supabase.auth.signOut()}
          className="ml-auto grid size-11 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <LogOut className="size-4" />
        </button>
      </div>
      <TeamAccess key={current.id} workspace={current} userId={userId} />
    </div>,
  );
}

function TeamAccess({ workspace, userId }: { workspace: Workspace; userId: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [invitation, setInvitation] = useState<{ url: string; hash: string } | null>(null);
  const [message, setMessage] = useState("");
  const [members, setMembers] = useState<{ user_id: string; role: string; created_at: string }[]>(
    [],
  );
  const owner = workspace.owner_id === userId;
  const loadMembers = async () => {
    const result = await supabase
      .from("workspace_members")
      .select("user_id,role,created_at")
      .eq("workspace_id", workspace.id);
    if (result.error) throw result.error;
    setMembers(result.data ?? []);
  };
  const invite = async () => {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      if (invitation)
        await client().rpc("revoke_postkit_device_invite", { p_token_hash: invitation.hash });
      const value = await createPostkitInvitation();
      const created = await client().rpc("create_postkit_device_invite", {
        p_workspace_id: workspace.id,
        p_token_hash: value.hash,
      });
      if (created.error) throw created.error;
      setInvitation({
        url: window.location.origin + "/automacao-instagram#postkit-invite=" + value.token,
        hash: value.hash,
      });
    } catch {
      setMessage("Não foi possível criar o convite. Tente novamente.");
    } finally {
      setBusy(false);
    }
  };
  const revoke = async () => {
    if (busy || !invitation) return;
    setBusy(true);
    try {
      const result = await client().rpc("revoke_postkit_device_invite", {
        p_token_hash: invitation.hash,
      });
      if (result.error) throw result.error;
      setInvitation(null);
      setMessage("Convite cancelado.");
    } catch {
      setMessage("Não foi possível cancelar o convite.");
    } finally {
      setBusy(false);
    }
  };
  const remove = async (memberId: string) => {
    if (!owner || busy) return;
    setBusy(true);
    try {
      const result = await supabase
        .from("workspace_members")
        .delete()
        .eq("workspace_id", workspace.id)
        .eq("user_id", memberId)
        .select("user_id");
      if (result.error || !result.data?.length) throw new Error("Not removed");
      await loadMembers();
      setMessage("Acesso do dispositivo revogado.");
    } catch {
      setMessage("Não foi possível revogar o acesso.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={open ? "w-full text-xs" : "text-xs max-sm:w-full"}>
      <button
        aria-expanded={open}
        className="inline-flex min-h-11 items-center gap-2 text-muted-foreground hover:text-foreground"
        onClick={() => {
          setOpen(!open);
          if (!open)
            void loadMembers().catch(() =>
              setMessage("Sem conexão para carregar os dispositivos."),
            );
        }}
      >
        <Users className="size-4" /> Equipe e dispositivos
      </button>
      {open && (
        <div className="mt-3 space-y-3 rounded-lg border border-border bg-card p-4">
          <p>
            Este navegador guarda seu acesso. Antes de limpar os dados do navegador ou trocar de
            computador, vincule outro dispositivo da equipe.
          </p>
          {owner ? (
            <>
              <p>
                O convite permite que outro dispositivo gerencie vídeos, contas e agendamentos desta
                operação. Compartilhe somente com sua equipe. Válido por 30 minutos, uma única vez.
              </p>
              <button
                disabled={busy}
                onClick={() => void invite()}
                className="rounded-md bg-primary px-3 py-2 text-primary-foreground disabled:opacity-50"
              >
                {busy ? "Aguarde…" : "Gerar convite para a equipe"}
              </button>
              {invitation && (
                <div className="space-y-2">
                  <input
                    aria-label="Convite de acesso da equipe"
                    className="w-full rounded-md border border-border bg-background p-2"
                    readOnly
                    value={invitation.url}
                  />
                  <div className="flex gap-3">
                    <button
                      onClick={() =>
                        void navigator.clipboard
                          .writeText(invitation.url)
                          .then(() => setMessage("Convite copiado."))
                          .catch(() => setMessage("Selecione e copie o convite acima."))
                      }
                    >
                      Copiar convite
                    </button>
                    <button disabled={busy} onClick={() => void revoke()}>
                      Cancelar convite
                    </button>
                  </div>
                </div>
              )}
              {members
                .filter((member) => member.user_id !== userId)
                .map((member, index) => (
                  <div
                    key={member.user_id}
                    className="flex items-center justify-between gap-3 border-t border-border pt-2"
                  >
                    <span>
                      Dispositivo {index + 1} · adicionado em{" "}
                      {new Intl.DateTimeFormat("pt-BR").format(new Date(member.created_at))}
                    </span>
                    <button disabled={busy} onClick={() => void remove(member.user_id)}>
                      Revogar acesso
                    </button>
                  </div>
                ))}
            </>
          ) : (
            <p>
              Você está em uma operação compartilhada. Para vincular outro dispositivo, peça um
              convite ao responsável.
            </p>
          )}
          {message && (
            <p role="status" className="text-muted-foreground">
              {message}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
