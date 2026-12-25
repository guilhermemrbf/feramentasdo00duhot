import { WHATSAPP_NETWORK_LINK } from "@/lib/support";
import { manychatAccounts } from "@/lib/manychat-rules";
import { getManychatScheduled } from "@/lib/api/manychat-scheduled.functions";
import { ManychatFlowCanvas } from "@/components/ManychatFlowCanvas";
import { buildDirectFlow, type FlowStepId } from "@/lib/manychat-flow";
import { MessageEditor, type Delivery } from "@/components/MessageEditor";
import { safeManychatLink } from "@/lib/manychat-rules";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { MessageSquare, RefreshCw } from "lucide-react";
import { useCallback, useRef, useState, type FormEvent, type ReactNode } from "react";
import { AppShell } from "@/components/AppShell";
import { usePlanAccess } from "@/components/access/PlatformAccessProvider";
import { WorkspaceGate } from "@/components/postkit/WorkspaceGate";
import {
  disconnectManychatConnection,
  startManychatConnection,
} from "@/lib/api/manychat-connect.functions";
import {
  getManychatActivity,
  getManychatAvailability,
  getManychatMedia,
  getManychatWorkspace,
  saveManychatRule,
  setManychatRuleActive,
  setMuseFollowup,
  setPublicCommentReplies,
  type ManychatRule,
} from "@/lib/api/manychat.functions";

export const Route = createFileRoute("/manychat")({
  validateSearch: (search: Record<string, unknown>) => ({
    instagram: ["connected", "denied", "failed"].find((status) => search.instagram === status),
  }),
  loader: () => getManychatAvailability(),
  component: ManychatPage,
});

const oauthFeedback: Record<string, string> = {
  connected: "Autorização recebida. Confira a conta e o estado da conexão abaixo.",
  denied: "A autorização foi cancelada.",
  failed: "Não foi possível autorizar a conta. Confira se selecionou o mesmo perfil na Meta.",
};

const statuses: Record<string, string> = {
  pending: "Na fila",
  sending: "Em processamento",
  accepted: "Aceito pela Meta",
  blocked: "Bloqueado",
  failed: "Falhou",
  uncertain: "Envio incerto",
};

const fieldClass = "w-full rounded-md border border-border bg-background px-3 py-2 text-sm";
const buttonClass =
  "rounded-md border border-border px-3 py-2 text-sm font-semibold disabled:opacity-50";
const primaryClass =
  "rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50";

function ManychatPage() {
  const { instagram } = Route.useSearch();
  const available = Route.useLoaderData();
  if (!available) {
    return (
      <AppShell>
        <div className="mx-auto max-w-6xl space-y-5 py-4">
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <MessageSquare className="size-6 text-primary" aria-hidden="true" /> Mousefy Direct
          </h1>
          <section className="space-y-2 rounded-lg border border-border bg-card p-5">
            <h2 className="font-semibold">Automação do Direct indisponível</h2>
            <p className="max-w-2xl text-sm text-muted-foreground">
              A ferramenta entrega links ou botões por palavra-chave no Instagram. A integração
              precisa estar ativa para conectar uma conta e criar regras.
            </p>
          </section>
          <FlowPreview />
        </div>
      </AppShell>
    );
  }
  return (
    <WorkspaceGate>
      {(workspace, controls) => (
        <AppShell>
          <ManychatWorkspace
            key={workspace.id}
            workspaceId={workspace.id}
            controls={controls}
            initialMessage={instagram ? oauthFeedback[instagram] : ""}
          />
        </AppShell>
      )}
    </WorkspaceGate>
  );
}

function FlowPreview() {
  const examples = [
    { reel: "Reel 01", keyword: "MUSE", guide: "Guia do Muse" },
    { reel: "Reel 09", keyword: "PROMPTS", guide: "Guia de prompts" },
    { reel: "Reel 30", keyword: "SKILL", guide: "Guia da skill" },
  ];
  const [selected, choose] = useState(0);
  const [chosenStage, showStage] = useState<FlowStepId>("post");
  const current = examples[selected];
  const graph = buildDirectFlow({
    publication: current.reel + " · Automatic Post",
    keyword: current.keyword,
    mode: "follow",
    buttonTitles: [current.guide],
  });
  const stage = graph.nodes.find((node) => node.id === chosenStage);
  return (
    <section className="space-y-3">
      <h2 className="font-semibold">Prévia do fluxo</h2>
      <div className="flex flex-wrap gap-2">
        {examples.map((example, i) => (
          <button
            type="button"
            className={buttonClass}
            key={example.reel}
            aria-pressed={selected === i}
            onClick={() => choose(i)}
          >
            {example.reel} · {example.keyword}
          </button>
        ))}
      </div>
      <ManychatFlowCanvas graph={graph} onStage={showStage} />
      {stage && (
        <p role="status" className="text-sm text-muted-foreground">
          {stage.title} · {stage.detail}
        </p>
      )}
    </section>
  );
}

function ManychatWorkspace({
  workspaceId,
  initialMessage,
  controls,
}: {
  workspaceId: string;
  initialMessage: string;
  controls: ReactNode;
}) {
  const { canExecute, requirePlan } = usePlanAccess();
  const settings = useQuery({
    queryKey: ["manychat", workspaceId],
    queryFn: () => getManychatWorkspace({ data: { workspaceId } }),
    enabled: canExecute,
    retry: false,
  });
  const [selected, select] = useState("");
  const { accounts, selectedAccount } = manychatAccounts(settings.data?.accounts ?? [], selected);
  const accountId = selectedAccount?.id ?? "";
  const connection = settings.data?.connections.find((item) => item.account_id === accountId);
  const connectionId = connection?.id ?? "";
  const connected =
    connection?.status === "connected" &&
    Boolean(connection.expires_at && Date.parse(connection.expires_at) > Date.now());
  const activity = useQuery({
    queryKey: ["manychat-activity", workspaceId, connectionId],
    queryFn: () => getManychatActivity({ data: { workspaceId, connectionId } }),
    enabled: canExecute && Boolean(connectionId),
    retry: false,
  });

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(initialMessage);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<ManychatRule | null>(null);
  const [creatingFor, setCreatingFor] = useState("");
  const [previewId, setPreviewId] = useState("");
  const rules = activity.data?.rules ?? [];
  const previewRule =
    rules.find((rule) => rule.id === previewId) ?? rules.find((rule) => rule.active) ?? rules[0];
  const editRule = editing?.connection_id === connectionId ? editing : null;
  const showForm = Boolean(editRule || creatingFor === connectionId);
  const editable = Boolean(settings.data?.editable);

  async function act(action: () => Promise<void>, success = "") {
    if (busy || !requirePlan()) return;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      await action();
      setNotice(success);
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : "Não foi possível concluir. Tente novamente.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5 py-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-2">
          <h1 className="flex items-center gap-2 text-2xl font-semibold">
            <MessageSquare className="size-6 text-primary" aria-hidden="true" /> Mousefy Direct
          </h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Escolha um Reel ou agendamento do Automatic Post. Envie o material no Direct ou ofereça
            até três botões após verificar se a pessoa segue o perfil.
          </p>
        </div>
        {controls}
      </header>

      {error && (
        <p role="alert" className="rounded-md border border-destructive/50 p-3 text-sm">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-md border border-border p-3 text-sm">
          {notice}
        </p>
      )}
      {!canExecute ? (
        <section className="space-y-3 rounded-lg border border-border bg-card p-5">
          <h2 className="font-semibold">Automatize seu Direct</h2>
          <p className="text-sm text-muted-foreground">
            Escolha um plano para conectar uma conta e salvar regras.
          </p>
          <button className={primaryClass} onClick={() => requirePlan()}>
            Ver planos
          </button>
        </section>
      ) : settings.isPending ? (
        <p role="status" className="text-sm">
          Carregando contas do Instagram…
        </p>
      ) : settings.isError ? (
        <div className="space-y-3">
          <p role="alert" className="text-sm">
            {settings.error.message}
          </p>
          <button className={buttonClass} onClick={() => void settings.refetch()}>
            Tentar novamente
          </button>
        </div>
      ) : !selectedAccount ? (
        <section className="space-y-2 rounded-lg border border-border bg-card p-5">
          <h2 className="font-semibold">Nenhuma conta conectada neste espaço</h2>
          <p className="text-sm text-muted-foreground">
            Vincule a conta profissional à Mousefy para continuar.
          </p>
          <a href="/automacao-instagram" className="text-sm font-semibold text-primary underline">
            Ver contas no Automatic Post
          </a>
        </section>
      ) : (
        <>
          <section className="grid gap-3 rounded-lg border border-border bg-card p-5 sm:grid-cols-2">
            <label className="space-y-1 text-sm font-medium">
              <span>Conta do Instagram</span>
              <select
                className={fieldClass}
                disabled={busy}
                value={accountId}
                onChange={(event) => {
                  select(event.target.value);
                  setCreatingFor("");
                  setPreviewId("");
                  setEditing(null);
                  setError("");
                  setNotice("");
                }}
              >
                {accounts.map((item) => (
                  <option key={item.id} value={item.id}>
                    @{item.username}
                  </option>
                ))}
              </select>
            </label>
            <div className="space-y-2 text-sm">
              <p className="font-semibold">
                {connected ? "Mensagens autorizadas" : "Mensagens precisam de autorização"}
              </p>
              {editable &&
                (connected ? (
                  <button
                    className={buttonClass}
                    disabled={busy}
                    onClick={() => {
                      if (
                        window.confirm("Desconectar esta conta do Mousefy Direct e pausar as regras?")
                      ) {
                        void act(async () => {
                          await disconnectManychatConnection({ data: { workspaceId, accountId } });
                          setEditing(null);
                          await Promise.all([settings.refetch(), activity.refetch()]);
                        }, "Conta desconectada do Mousefy Direct.");
                      }
                    }}
                  >
                    Desconectar
                  </button>
                ) : (
                  <button
                    className={primaryClass}
                    disabled={busy}
                    onClick={() =>
                      void act(async () => {
                        const { url } = await startManychatConnection({
                          data: { workspaceId, accountId },
                        });
                        window.location.assign(url);
                      })
                    }
                  >
                    Autorizar mensagens na Meta
                  </button>
                ))}
            </div>
          </section>
          {connected && connectionId && typeof activity.data?.publicReplies === "boolean" && (
            <section className="rounded-xl border border-border bg-card p-4">
              <label className="flex items-center gap-3 text-sm font-semibold">
                <input type="checkbox" checked={activity.data.publicReplies}
                  disabled={busy || !editable || activity.isFetching}
                  onChange={event => {
                    const enabled = event.target.checked;
                    void act(async () => {
                      await setPublicCommentReplies({data:{workspaceId,connectionId,enabled}});
                      await activity.refetch();
                    }, enabled ? "Respostas públicas ativadas." : "Respostas públicas desativadas.");
                  }} />
                Responder aos comentários de @{selectedAccount?.username} depois do envio no Direct
              </label>
              <p className="mt-2 text-xs text-muted-foreground">
                Para novos pedidos com palavra-chave, avisamos onde procurar a DM, inclusive em Solicitações.
                Se a Meta recusar o envio, pedimos que a pessoa chame no Direct. Se o envio ficar incerto, aguardamos a confirmação.
              </p>
            </section>
          )}
          {connectionId && (
            <div className="grid items-start gap-5 lg:grid-cols-2">
              <div className="space-y-5">
                {connected && editable && showForm && (
                  <RuleForm
                    key={connectionId + (editRule?.id ?? "")}
                    workspaceId={workspaceId}
                    connectionId={connectionId}
                    rule={editRule}
                    disabled={busy}
                    cancel={() => {
                      setEditing(null);
                      setCreatingFor("");
                    }}
                    save={(draft) =>
                      act(async () => {
                        const saved = await saveManychatRule({
                          data: { ...draft, workspaceId, connectionId, ruleId: editRule?.id },
                        });
                        setPreviewId(saved.id);
                        setEditing(null);
                        setCreatingFor("");
                        await activity.refetch();
                      }, "Regra salva como pausada.")
                    }
                  />
                )}
                {!showForm && previewRule && (
                  <SavedDirectPreview
                    key={previewRule.id}
                    rule={previewRule}
                    eligible={!!activity.data?.followupIds.includes(previewRule.id)}
                  />
                )}
                <section className="space-y-3 rounded-lg border border-border bg-card p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-semibold">Regras</h2>
                    {connected && editable && !showForm && (
                      <button
                        type="button"
                        className={buttonClass}
                        disabled={busy}
                        onClick={() => setCreatingFor(connectionId)}
                      >
                        Criar regra
                      </button>
                    )}
                  </div>
                  {activity.isPending && (
                    <p role="status" className="text-sm">
                      Carregando regras…
                    </p>
                  )}
                  {activity.isError && (
                    <p role="alert" className="text-sm">
                      {activity.error.message}
                    </p>
                  )}
                  {activity.isSuccess && activity.data.rules.length === 0 && (
                    <p className="text-sm text-muted-foreground">
                      Nenhuma regra salva nesta conta.
                    </p>
                  )}
                  {rules.map((rule) => (
                    <div
                      key={rule.id}
                      className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3"
                    >
                      <div className="min-w-0 break-words text-sm">
                        <p className="font-medium">{rule.name}</p>
                        <p className="text-muted-foreground">
                          {rule.keyword} ·{" "}
                          {rule.active
                            ? rule.scheduled_post_id && !rule.media_id
                              ? "Aguardando publicação"
                              : "Ativa"
                            : "Pausada"}
                        </p>
                      </div>
                      {editable &&
                        rule.active &&
                        ["buttons", "follow"].includes(rule.delivery_mode) &&
                        (rule.gmr_enabled || activity.data?.followupIds.includes(rule.id)) && (
                          <fieldset
                            className="w-full space-y-2 rounded-lg border border-border p-3 text-sm"
                            disabled={busy}
                          >
                            <legend>
                              Acompanhamento · {rule.keyword} · @{selectedAccount.username}
                            </legend>
                            {rule.scheduled_post_id && !rule.media_id && (
                              <p className="text-muted-foreground">
                                {rule.gmr_enabled
                                  ? "Configurado para este Reel. Aguardando a publicação para iniciar."
                                  : "Você pode configurar agora. O acompanhamento só começa após a publicação."}
                              </p>
                            )}
                            <p>
                              30 min após o envio aceito do guia, perguntamos se a pessoa conseguiu
                              acessar. Só vale para novos comentários com interação no Direct.
                            </p>
                            <select
                              className="w-full rounded-lg border bg-background p-2"
                              aria-label={`Acompanhamento de ${rule.keyword}`}
                              value={
                                !rule.gmr_enabled ? "off" : rule.gmr_invite ? "both" : "question"
                              }
                              onChange={(event) => {
                                const mode = event.target.value;
                                void act(async () => {
                                  await setMuseFollowup({
                                    data: {
                                      workspaceId,
                                      connectionId,
                                      ruleId: rule.id,
                                      enabled: mode !== "off",
                                      invite: mode === "both",
                                    },
                                  });
                                  await activity.refetch();
                                }, "Acompanhamento atualizado.");
                              }}
                            >
                              <option value="off">Desligado</option>
                              <option value="question">Somente a pergunta</option>
                              <option value="both">
                                Pergunta e convite ao WhatsApp após 2 h, com ou sem resposta
                              </option>
                            </select>
                            <p className="text-muted-foreground">
                              As respostas ficam no Direct. SAIR encerra a sequência. Alterar esta
                              opção cancela os acompanhamentos pendentes.
                            </p>
                          </fieldset>
                        )}
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className={buttonClass}
                          disabled={busy}
                          onClick={() => {
                            setPreviewId(rule.id);
                            setEditing(null);
                            setCreatingFor("");
                          }}
                        >
                          Ver fluxo
                        </button>
                        {editable && (
                          <>
                            {!rule.active && connected && (
                              <button
                                className={buttonClass}
                                disabled={busy}
                                onClick={() => {
                                  setCreatingFor("");
                                  setEditing(rule);
                                }}
                              >
                                Editar
                              </button>
                            )}
                            <button
                              className={buttonClass}
                              disabled={busy || (!connected && !rule.active)}
                              onClick={() =>
                                void act(
                                  async () => {
                                    await setManychatRuleActive({
                                      data: {
                                        workspaceId,
                                        connectionId,
                                        ruleId: rule.id,
                                        active: !rule.active,
                                      },
                                    });
                                    await activity.refetch();
                                  },
                                  rule.active ? "Regra pausada." : "Regra ativada.",
                                )
                              }
                            >
                              {rule.active ? "Pausar" : "Ativar"}
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </section>
              </div>
              <section className="space-y-3 rounded-lg border border-border bg-card p-5">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="font-semibold">Atividade recente</h2>
                  <button
                    className={buttonClass}
                    onClick={() => void activity.refetch()}
                    disabled={activity.isFetching}
                  >
                    <RefreshCw className="mr-1 inline size-4" aria-hidden="true" /> Atualizar
                  </button>
                </div>
                {activity.isSuccess && activity.data.events.length === 0 && (
                  <p className="text-sm text-muted-foreground">
                    Nenhum evento recebido nesta conta.
                  </p>
                )}
                <ul className="space-y-2 text-sm">
                  {activity.data?.events.map((event) => (
                    <li key={event.id} className="space-y-1 border-t border-border pt-2">
                      <p>
                        {event.kind === "comment" ? "Comentário" : "Mensagem"} ·{" "}
                        {statuses[event.status] ?? "Registrado"}
                      </p>
                      {event.reason && <p className="text-muted-foreground">{event.reason}</p>}
                      <time dateTime={event.occurred_at} className="text-muted-foreground">
                        {new Date(event.occurred_at).toLocaleString("pt-BR")}
                      </time>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          )}
        </>
      )}
    </div>
  );
}

type RuleDraft = Delivery & {
  scheduledPostId: string | null;
  name: string;
  keyword: string;
  mediaId: string | null;
  openingMessage: string;
  responseUrl: string;
};

function SavedDirectPreview({ rule, eligible }: { rule: ManychatRule; eligible: boolean }) {
  const showMenu = rule.delivery_mode !== "legacy" && rule.buttons.length > 0;
  const buttons = showMenu ? rule.buttons : [{ title: "Abrir material", url: rule.response_url }];
  const [stageId, setStageId] = useState<FlowStepId>("post");
  const graph = buildDirectFlow({
    publication: rule.media_id
      ? "Reel " + rule.media_id
      : rule.scheduled_post_id
        ? "Reel agendado no Automatic Post"
        : "Todas as publicações",
    keyword: rule.keyword,
    mode: rule.delivery_mode,
    followup: rule.gmr_enabled,
    invite: rule.gmr_invite,
    buttonTitles: buttons.map((button) => button.title),
  });
  const stage = graph.nodes.find((node) => node.id === stageId);
  return (
    <section className="space-y-4 rounded-lg border border-border bg-card p-5">
      <h2 className="font-semibold">{rule.name}</h2>
      <ManychatFlowCanvas key={graph.nodes.length} graph={graph} onStage={setStageId} readOnly />
      {stage && (
        <p role="status" className="break-words text-sm text-muted-foreground">
          {stage.title} · {stage.id === "opening" ? rule.opening_message : stage.detail}
        </p>
      )}
      <div className="space-y-3 text-sm">
        <h3 className="font-medium">Prévia do Direct</h3>
        <p className="whitespace-pre-wrap rounded-lg bg-muted p-3">{rule.opening_message}</p>
        {rule.delivery_mode === "follow" && (
          <p className="text-muted-foreground">Quero receber · Seguidor confirmado</p>
        )}
        {showMenu && rule.delivery_text && (
          <p className="whitespace-pre-wrap">{rule.delivery_text}</p>
        )}
        {buttons.map(({ title, url }, index) => {
          const href = safeManychatLink(url);
          return (
            href && (
              <a
                key={index}
                href={href}
                target="_blank"
                rel="noreferrer"
                className="block rounded-lg bg-muted p-3 text-center font-semibold"
              >
                {title}
              </a>
            )
          );
        })}
      </div>
      {eligible && <ReelSimulation key={rule.id} rule={rule} />}
    </section>
  );
}

function ReelSimulation({ rule }: { rule: ManychatRule }) {
  const [stage, choose] = useState<FlowStepId>("post");
  const [reply, setReply] = useState("silence");
  const [channel, setChannel] = useState("comment");
  const guide = safeManychatLink(rule.response_url);
  const titles = ["GUIA COMPLETO", "COPIE MINHA SKILL", "PROMPTS GRÁTIS"];
  const destinations = [guide, "https://gmr-guias.pages.dev/skill", WHATSAPP_NETWORK_LINK];
  const stopped = reply === "stop";
  const graph = buildDirectFlow({
    publication: rule.name,
    keyword: rule.keyword,
    mode: "follow",
    buttonTitles: titles,
    followup: true,
    invite: !stopped,
  });
  if (channel === "dm") {
    graph.nodes = graph.nodes
      .filter((node) => node.id !== "post")
      .map((node) => (node.id === "comment" ? { ...node, title: "Palavra no Direct" } : node));
    graph.edges = graph.edges.filter((edge) => edge.source !== "post");
  }
  const selected = graph.nodes.find((node) => node.id === stage);
  return (
    <section className="space-y-3 border-t border-border pt-3 text-sm">
      <details>
        <summary className="cursor-pointer font-semibold text-primary">
          Simular novo fluxo · {rule.keyword}
        </summary>
        <div className="mt-3 space-y-3">
          <p>
            Simulação, sem salvar ou enviar mensagens. A palavra precisa ser exata e identificar um
            único guia na conta.
          </p>
          <label className="block">
            Entrada
            <select
              className={fieldClass}
              value={channel}
              onChange={(e) => {
                setChannel(e.target.value);
                choose("comment");
              }}
            >
              <option value="comment">Comentário no Reel</option>
              <option value="dm">Mensagem no Direct (apenas simulação)</option>
            </select>
          </label>
          <label className="block">
            Depois da pergunta
            <select
              className={fieldClass}
              value={reply}
              onChange={(e) => {
                setReply(e.target.value);
                choose("question");
              }}
            >
              <option value="silence">Sem resposta</option>
              <option value="yes">Consegui</option>
              <option value="help">Preciso de ajuda</option>
              <option value="free">Resposta livre</option>
              <option value="stop">SAIR</option>
            </select>
          </label>
          {!guide || new Set(destinations).size !== 3 ? (
            <p role="alert">Revise o guia. Os três destinos precisam ser válidos e diferentes.</p>
          ) : (
            <>
              <ManychatFlowCanvas key={channel + reply} graph={graph} onStage={choose} readOnly />
              <p role="status">
                {selected?.title} · {selected?.detail}
              </p>
              <p>Quer receber o guia? Toque em Quero receber.</p>
              <p>
                Se ainda não segue o perfil, use Abrir perfil e depois Já segui para conferir
                novamente.
              </p>
              <p>Aqui está o guia que você pediu! 👇</p>
              {titles.map((title, i) => (
                <p key={title} className="break-all rounded-lg bg-muted p-3">
                  {title} · {destinations[i]}
                </p>
              ))}
              {graph.nodes
                .filter((n) => n.id === "question" || n.id === "invite")
                .map((n) => (
                  <div key={n.id} className="rounded-lg border border-border p-3">
                    <strong>{n.title}</strong>
                    <p>{n.detail}</p>
                    {n.id === "question" ? (
                      <>
                        <p>Consegui · Preciso de ajuda</p>
                        {reply !== "silence" && (
                          <p>
                            {stopped
                              ? "SAIR · sequência encerrada"
                              : "Resposta encaminhada ao atendimento humano na simulação."}
                          </p>
                        )}
                      </>
                    ) : (
                      <a
                        className="block rounded-lg bg-muted p-3 text-center font-semibold"
                        href={WHATSAPP_NETWORK_LINK}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Entrar no grupo
                      </a>
                    )}
                  </div>
                ))}
              <p>O convite depende da janela de 24 horas e do contato continuar inscrito.</p>
            </>
          )}
        </div>
      </details>
    </section>
  );
}

function RuleForm({
  workspaceId,
  connectionId,
  rule,
  disabled,
  cancel,
  save,
}: {
  workspaceId: string;
  connectionId: string;
  rule: ManychatRule | null;
  disabled: boolean;
  cancel: () => void;
  save: (draft: RuleDraft) => Promise<void>;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [keyword, setKeyword] = useState(rule?.keyword ?? "");
  const [flow, setFlow] = useState({
    mode: rule?.delivery_mode ?? "follow",
    titles: rule?.buttons?.map((b) => b.title) ?? ["Guia completo"],
  });
  const [stepHint, setStepHint] = useState("");
  const onFlowChange = useCallback(
    (mode: Delivery["deliveryMode"], titles: string[]) => setFlow({ mode, titles }),
    [],
  );
  function selectStep(step: FlowStepId) {
    const fields = {
      post: allPublications ? "allPublications" : "publication",
      comment: "keyword",
      opening: "openingMessage",
      delivery: "btnUrl",
    } as const;
    if (step === "question" || step === "invite") return;
    if (step === "check" || step === "follow") {
      setStepHint(
        step === "check"
          ? "A Meta confirma se o contato segue a conta antes da entrega."
          : "Abrir perfil leva ao Instagram. Já segui faz uma nova consulta à Meta.",
      );
      return;
    }
    setStepHint("");
    const target = formRef.current?.elements.namedItem(fields[step]);
    if (target instanceof HTMLElement) target.focus();
    else formRef.current?.querySelector<HTMLElement>('[name="' + fields[step] + '"]')?.focus();
  }
  const [loadMedia, showMedia] = useState(false);
  const [selectedPublication, selectPublication] = useState(
    rule?.scheduled_post_id
      ? "post:" + rule.scheduled_post_id
      : (rule?.media_id ?? ""),
  );
  const [allPublications, setAllPublications] = useState(
    Boolean(rule && !rule.scheduled_post_id && !rule.media_id),
  );
  const publication = allPublications ? "__all__" : selectedPublication;
  const schedule = useQuery({
    queryKey: ["manychat-scheduled", workspaceId, connectionId],
    queryFn: () => getManychatScheduled({ data: { workspaceId, connectionId } }),
    retry: false,
  });
  const [revision, reset] = useState(0);
  const media = useQuery({
    queryKey: ["manychat-media", workspaceId, connectionId],
    queryFn: () => getManychatMedia({ data: { workspaceId, connectionId } }),
    enabled: loadMedia,
    retry: false,
  });
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!publication) return;
    const form = new FormData(event.currentTarget);
    await save({
      name: String(form.get("name") ?? ""),
      keyword: String(form.get("keyword") ?? ""),
      mediaId:
        publication.startsWith("post:") || publication === "__all__" ? null : publication || null,
      scheduledPostId: publication.startsWith("post:") ? publication.slice(5) : null,
      deliveryMode: String(form.get("mode")) as Delivery["deliveryMode"],
      deliveryText: String(form.get("description") ?? ""),
      buttons:
        form.get("mode") !== "legacy"
          ? form
              .getAll("btnTitle")
              .map((title, i) => ({ title: String(title), url: String(form.getAll("btnUrl")[i]) }))
          : [],
      openingMessage: String(form.get("openingMessage") ?? ""),
      responseUrl: String(form.get("btnUrl") ?? ""),
    });
  }
  return (
    <form
      key={revision}
      ref={formRef}
      className="space-y-3 rounded-lg border border-border bg-card p-5"
      onSubmit={(event) => void submit(event)}
    >
      <h2 className="font-semibold">{rule ? "Editar fluxo" : "Novo fluxo"}</h2>
      <ManychatFlowCanvas
        graph={buildDirectFlow({
          publication: publication.startsWith("post:")
            ? "Quando o Automatic Post publicar este Reel"
            : publication === "__all__"
              ? "Todas as publicações"
              : publication
                ? "Reel já publicado"
                : "Escolha o Reel ou agendamento",
          keyword,
          mode: flow.mode,
          buttonTitles: flow.titles,
        })}
        onStage={selectStep}
      />
      {stepHint && (
        <p role="status" className="text-sm text-muted-foreground">
          {stepHint}
        </p>
      )}
      <label className="block space-y-1 text-sm">
        <span>Nome</span>
        <input
          className={fieldClass}
          name="name"
          required
          maxLength={120}
          defaultValue={rule?.name}
        />
      </label>
      <label className="block space-y-1 text-sm">
        <span>Palavra-chave exata</span>
        <input
          className={fieldClass}
          name="keyword"
          required
          maxLength={80}
          placeholder="QUERO"
          value={keyword}
          onChange={(event) => setKeyword(event.target.value)}
        />
      </label>
      <label className="flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          name="allPublications"
          checked={allPublications}
          disabled={disabled}
          aria-describedby="manychat-publication-scope"
          onChange={(event) => setAllPublications(event.target.checked)}
        />
        Aplicar esta regra a todas as publicações e Reels desta conta
      </label>
      <p id="manychat-publication-scope" className="text-sm text-muted-foreground">
        Esta opção cria uma regra para a conta inteira. No Automatic Post, o fluxo em lote cria uma
        regra para cada Reel do agendamento.
      </p>
      <div hidden={allPublications} className="space-y-3">
      <label className="block space-y-1 text-sm">
        <span>Publicação</span>
        <select
          className={fieldClass}
          name="publication"
          value={selectedPublication}
          required
          disabled={allPublications || disabled}
          onChange={(event) => selectPublication(event.target.value)}
        >
          <option value="" disabled>
            Escolha uma publicação ou agendamento
          </option>
          {schedule.data?.length ? (
            <optgroup label="Automatic Post • aguardando publicação">
              {schedule.data.map((p) => (
                <option key={p.id} value={"post:" + p.id}>
                  {p.label}
                </option>
              ))}
            </optgroup>
          ) : null}
          {selectedPublication &&
            !schedule.data?.some((p) => "post:" + p.id === selectedPublication) &&
            !media.data?.some(({ id }) => id === selectedPublication) && (
              <option value={selectedPublication}>Publicação selecionada</option>
            )}
          {media.data?.map((item) => (
            <option key={item.id} value={item.id}>
              {item.caption?.slice(0, 90) || item.id}
            </option>
          ))}
        </select>
      </label>
      <p className="text-sm text-muted-foreground">
        {publication.startsWith("post:")
          ? "Quando o Automatic Post publicar este conteúdo, a regra ativa usará o ID retornado pelo Instagram."
          : schedule.isError
            ? "Não foi possível consultar o Automatic Post. Atualize antes de escolher o agendamento."
            : schedule.isLoading
              ? "Buscando agendamentos…"
              : schedule.data?.length
                ? "Os agendamentos do Automatic Post estão na lista acima."
                : "Nenhum agendamento nesta conta."}
      </p>
      {media.isError && (
        <p role="alert" className="text-sm">
          Não foi possível listar as publicações.
        </p>
      )}
      {(!loadMedia || media.isError) && (
        <button
          type="button"
          className={buttonClass}
          disabled={disabled}
          onClick={() => {
            if (loadMedia) void media.refetch();
            else showMedia(true);
          }}
        >
          {media.isError ? "Tentar listar novamente" : "Listar publicações e Reels"}
        </button>
      )}
      {media.isFetching && (
        <p role="status" className="text-sm">
          Consultando a Meta…
        </p>
      )}
      </div>
      <MessageEditor
        onFlowChange={onFlowChange}
        initial={
          rule
            ? {
                openingMessage: rule.opening_message,
                deliveryMode: rule.delivery_mode,
                deliveryText: rule.delivery_text,
                buttons: rule.buttons?.length
                  ? rule.buttons
                  : [{ title: "", url: rule.response_url }],
              }
            : undefined
        }
      />
      <div className="flex flex-wrap gap-2">
        <button className={primaryClass} disabled={disabled}>
          Salvar regra
        </button>
        <button
          className={buttonClass}
          type="button"
          disabled={disabled}
          onClick={() => {
            if (rule) cancel();
            else {
              selectPublication("");
              setAllPublications(false);
              setKeyword("");
              reset((value) => value + 1);
            }
          }}
        >
          {rule ? "Cancelar" : "Limpar"}
        </button>
      </div>
    </form>
  );
}
