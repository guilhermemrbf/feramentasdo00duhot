import { useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Search } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { usePlanAccess, usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import {
  recommendedGateway,
  paymentGateways,
  isNativeProvider,
  isLookupProvider,
  type Gateway,
} from "@/lib/payment-gateways";
import {
  configurePayment,
  paymentHealth,
  retryPayment,
  savePaymentDocs,
} from "@/lib/api/payments.functions";
import { disableSalesWebhook } from "@/lib/api/sales.functions";
import { SALES_PROVIDERS, type SalesConnectionProvider } from "@/lib/sales-events";

type Connection = Awaited<ReturnType<typeof paymentHealth>>["connections"][number];
const states: Record<string, string> = {
  processed: "Venda registrada",
  ignored: "Sem efeito nas vendas",
  failed: "Falhou. Tente novamente.",
  review: "Evento em revisão",
  pending: "Processamento pendente",
};
function eventState(event: { kind: string; state: string }) {
  if (event.state !== "processed") return states[event.state];
  return (
    (
      {
        "lookup.pending": "Pagamento pendente",
        "lookup.canceled": "Pagamento cancelado",
        "lookup.refunded": "Pagamento reembolsado",
      } as Record<string, string>
    )[event.kind] ?? states.processed
  );
}
const filters = ["Todas", "Conectadas", "Disponíveis", "Em breve"];
const date = (s: string) => new Date(s).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" });

export function PaymentCatalog({
  legacy,
  connected,
  render,
}: {
  legacy: readonly SalesConnectionProvider[];
  connected: (id: string) => boolean;
  render: (id: SalesConnectionProvider) => ReactNode;
}) {
  const { user, status } = usePlatformAccess();
  const { canExecute } = usePlanAccess();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("Todas");
  const [selected, select] = useState<Gateway>();
  const [target, setTarget] = useState("");
  const health = useQuery({
    queryKey: ["payment-health", user?.id],
    queryFn: () => paymentHealth(),
    enabled: canExecute,
    refetchOnWindowFocus: false,
  });
  const connections = health.data?.connections ?? [];
  const active = (id: string) => connections.some((c) => c.provider === id && c.active);
  const configured = !!health.data?.configured;
  const matches = (name: string, on: boolean, ready: boolean, pending = false) =>
    name.toLowerCase().includes(query.trim().toLowerCase()) &&
    (filter === "Todas" ||
      (filter === "Conectadas" && on) ||
      (filter === "Disponíveis" && ready) ||
      (filter === "Em breve" && pending));
  const first = [...legacy]
    .sort((a, b) => Number(b === recommendedGateway) - Number(a === recommendedGateway))
    .filter((id) => matches(SALES_PROVIDERS[id], connected(id), true));
  const more = paymentGateways.filter((g) =>
    matches(g.name, active(g.id), isNativeProvider(g.id), !isNativeProvider(g.id)),
  );
  return (
    <section className="mb-10 space-y-4" aria-labelledby="sales-gateways">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="sales-gateways" className="font-display text-xl font-bold">
          Catálogo de gateways
        </h2>
        <label className="relative w-full sm:max-w-xs">
          <Search className="absolute left-3 top-3 size-5 text-muted-foreground" aria-hidden />
          <input
            type="search"
            className="field pl-11"
            placeholder="Buscar gateway"
            aria-label="Buscar gateway"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        {filters.map((f) => (
          <button
            key={f}
            type="button"
            className="filter-chip"
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
          >
            {f}
          </button>
        ))}
      </div>
      {health.isError && (
        <p role="alert">
          Não foi possível consultar as conexões Pix.{" "}
          <button type="button" className="underline" onClick={() => void health.refetch()}>
            Tentar novamente
          </button>
        </p>
      )}
      {!first.length && !more.length && (
        <p role="status">Nenhuma integração corresponde aos filtros.</p>
      )}
      {[true, false].map((available) => {
        const group = more.filter((g) => isNativeProvider(g.id) === available);
        if (!group.length && !(available && first.length)) return null;
        return (
          <section key={String(available)}>
            <h3 className="mb-4 text-lg font-semibold">
              {available
                ? filter === "Conectadas"
                  ? "Gateways conectadas"
                  : "Gateways disponíveis"
                : "Em breve"}{" "}
              <span className="text-sm text-muted-foreground">
                ({group.length + (available ? first.length : 0)})
              </span>
            </h3>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {available && first.map((id) => render(id))}
              {group.map((g) => {
                const ready = isNativeProvider(g.id);
                return (
                  <article key={g.id} className="sales-panel flex min-w-0 flex-col gap-3 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-lg font-bold">{g.name}</h3>
                      {active(g.id) && (
                        <span className="inline-flex items-center gap-1 text-xs text-success">
                          <Check size={16} />
                          Configurada
                        </span>
                      )}
                    </div>
                    <p
                      className={ready ? "text-xs text-brand-red" : "text-xs text-muted-foreground"}
                    >
                      {ready
                        ? "Pix · Webhook"
                        : g.docs || health.data?.docs.some((d) => d.gateway === g.id)
                          ? "Contrato em análise"
                          : "Em pesquisa"}
                    </p>
                    <p className="mb-2 text-sm text-muted-foreground">{g.description}</p>
                    <button
                      type="button"
                      className="sales-button sales-button-outline mt-auto"
                      onClick={() => {
                        setTarget("");
                        select(g);
                      }}
                    >
                      {active(g.id) ? "Gerenciar" : ready ? "Conectar" : "Ver detalhes"}
                    </button>
                  </article>
                );
              })}
            </div>
          </section>
        );
      })}
      {connections.some((c) => c.active) && (
        <section
          aria-label="Conexões Pix ativas"
          className="sales-panel divide-y divide-border px-5"
        >
          <h3 className="py-4 font-display text-lg font-bold">Conexões Pix ativas</h3>
          {connections
            .filter((c) => c.active)
            .map((c) => {
              const g = paymentGateways.find((item) => item.id === c.provider);
              if (!g) return null;
              const last = c.events[0];
              const failed = c.events.filter((e) => e.state === "failed").length;
              return (
                <div
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-4 text-sm"
                >
                  <div className="min-w-0 break-words">
                    <strong>
                      {g.name} · {c.label}
                    </strong>
                    <p className="text-muted-foreground">
                      {c.count} vendas ·{" "}
                      {last
                        ? date(last.received_at) + " · " + eventState(last)
                        : "Aguardando o primeiro evento"}
                    </p>
                    {failed > 0 && (
                      <p className="text-destructive">{failed} falha(s) nos últimos eventos</p>
                    )}
                  </div>
                  <button
                    type="button"
                    className="sales-button sales-button-outline"
                    onClick={() => {
                      setTarget(c.id);
                      select(g);
                    }}
                  >
                    Gerenciar
                  </button>
                </div>
              );
            })}
        </section>
      )}
      {selected && (
        <PaymentDialog
          key={selected.id}
          gateway={selected}
          initialId={target}
          prefix={health.data?.webhookPrefix}
          configured={configured}
          admin={status === "admin" && configured}
          connections={connections.filter((c) => c.provider === selected.id)}
          docs={health.data?.docs.find((d) => d.gateway === selected.id)?.url ?? selected.docs}
          close={() => select(undefined)}
          refresh={async () => {
            const r = await health.refetch();
            if (r.error) throw r.error;
            return r.data?.connections ?? [];
          }}
        />
      )}
    </section>
  );
}

function PaymentDialog({
  gateway,
  initialId,
  prefix,
  configured,
  connections,
  docs,
  admin,
  close,
  refresh,
}: {
  gateway: Gateway;
  initialId: string;
  prefix?: string;
  configured: boolean;
  connections: Connection[];
  docs?: string;
  admin: boolean;
  close: () => void;
  refresh: () => Promise<Connection[]>;
}) {
  const { canExecute, requirePlan } = usePlanAccess();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [id, setId] = useState(initialId || connections.find((c) => c.active)?.id || "");
  const [draft, setDraft] = useState(() => crypto.randomUUID());
  const lookup = isLookupProvider(gateway.id);
  const current = connections.find((c) => c.id === id);
  async function run(task: () => Promise<string>) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      setMessage(await task());
    } catch {
      setMessage(
        "Não foi possível concluir. Confira o acesso, os dados e a conexão antes de tentar novamente.",
      );
    } finally {
      setBusy(false);
    }
  }
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const provider = gateway.id;
    if (!requirePlan(e) || !isNativeProvider(provider)) return;
    const form = e.currentTarget;
    const values = new FormData(form);
    form.reset();
    void run(async () => {
      const next = await configurePayment({
        data: {
          id: current?.id,
          draft: current ? undefined : draft,
          gateway: provider,
          label: current?.label ?? String(values.get("label")),
          secret: String(values.get("secret")),
        },
      });
      setId(next);
      setDraft(crypto.randomUUID());
      await refresh();
      await client.invalidateQueries({ queryKey: ["sales-overview"] });
      return lookup
        ? "Configuração salva. Informe a URL no campo postback_url do checkout."
        : "Conexão salva. Copie a URL, cole no painel da gateway e envie um evento assinado.";
    });
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto bg-card sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{gateway.name}</DialogTitle>
          <DialogDescription>{gateway.description}</DialogDescription>
        </DialogHeader>
        {docs && (
          <a href={docs} target="_blank" rel="noopener noreferrer" className="text-sm underline">
            Consultar documentação técnica
          </a>
        )}
        {isNativeProvider(gateway.id) ? (
          <>
            {gateway.id === "marcha" ? (
              <p className="text-sm">
                Cadastre a URL como webhook global para <code>payment.approved</code>. Copie o
                segredo mostrado pela Marcha na criação e salve aqui. Estornos exigem revisão. O
                postback por pedido não tem assinatura. Apenas Pix aprovado é contabilizado.
              </p>
            ) : lookup ? (
              <p className="text-sm">
                Use o token da API desta conta. Salve a conexão, copie a URL e informe no campo{" "}
                <code>postback_url</code> ao criar a transação Pix. A Mousefy confere a cobrança
                diretamente com o fornecedor antes de registrar uma venda.
              </p>
            ) : (
              <p className="text-sm">
                No painel do fornecedor, abra Integrações e Webhooks. Ative a assinatura com um
                segredo exclusivo. Selecione apenas <code>payment.confirmed</code>. Estornos não são
                aplicados automaticamente.
              </p>
            )}
            {!lookup && configured && prefix && !id && (
              <div className="grid gap-2 text-sm">
                <label>
                  URL do webhook
                  <input
                    readOnly
                    className="field"
                    value={prefix + draft}
                    onFocus={(e) => e.currentTarget.select()}
                  />
                </label>
                <button
                  className="sales-button sales-button-outline"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await navigator.clipboard.writeText(prefix + draft);
                      return "URL copiada. Salve a conexão antes de enviar eventos.";
                    })
                  }
                >
                  Copiar URL
                </button>
                <p>Mantenha esta janela aberta até salvar o segredo.</p>
              </div>
            )}
            {connections.length > 0 && (
              <label className="text-sm">
                Conexão
                <select
                  className="field"
                  value={id}
                  onChange={(e) => {
                    setId(e.target.value);
                    setMessage("");
                  }}
                  disabled={busy}
                >
                  <option value="">Nova conexão</option>
                  {connections.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                      {!c.active ? " (desativada)" : ""}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {current && (
              <div className="space-y-3 text-sm">
                <p>
                  {current.count} vendas registradas.{" "}
                  {current.events.length
                    ? "Último evento em " + date(current.events[0].received_at) + " (Brasília)."
                    : "Nenhum evento confirmado."}
                </p>
                {current.active && (
                  <>
                    <label>
                      URL do webhook
                      <input
                        className="field"
                        readOnly
                        value={current.url}
                        onFocus={(e) => e.currentTarget.select()}
                      />
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button
                        className="sales-button"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await navigator.clipboard.writeText(current.url);
                            return "URL copiada.";
                          })
                        }
                      >
                        <Copy size={16} />
                        Copiar URL
                      </button>
                      <button
                        className="sales-button sales-button-outline"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            const found = (await refresh()).find((c) => c.id === id);
                            return found?.events.length
                              ? "Última confirmação verificada em " +
                                  date(found.events[0].received_at) +
                                  "."
                              : "Envie uma notificação pelo fornecedor e consulte novamente.";
                          })
                        }
                      >
                        Verificar recebimento
                      </button>
                    </div>
                  </>
                )}
                <details>
                  <summary className="cursor-pointer py-2">Últimos eventos e falhas</summary>
                  {current.logs
                    .filter((l) => l.action === "rejected")
                    .map((l, i) => (
                      <p key={i}>
                        Evento recusado em {date(l.created_at)}.{" "}
                        {lookup
                          ? "Confira o token e o identificador da transação."
                          : "Confira a assinatura e o horário."}
                      </p>
                    ))}
                  {current.events.map((event) => (
                    <div key={event.id} className="border-t border-border py-3 break-words">
                      <p>
                        {event.kind} ({event.deliveries} entregas)
                      </p>
                      <p>
                        {date(event.received_at)} — {eventState(event)}
                      </p>
                      {current.active && ["failed", "pending"].includes(event.state) && (
                        <button
                          className="sales-button"
                          disabled={busy}
                          onClick={() =>
                            void run(async () => {
                              const ok = await retryPayment({ data: { id, event: event.id } });
                              await refresh();
                              return ok
                                ? "Evento processado."
                                : "Confira o resultado atualizado no histórico da conexão.";
                            })
                          }
                        >
                          Reprocessar
                        </button>
                      )}
                    </div>
                  ))}
                </details>
              </div>
            )}
            {!configured && (
              <p role="status">
                {canExecute
                  ? "Aguarde a verificação da conexão ou tente novamente."
                  : "Ative um plano para conectar esta gateway."}
              </p>
            )}
            {configured && (!id || current?.active) && (
              <form key={id} className="grid gap-3 text-sm" onSubmit={save}>
                {!current && (
                  <label>
                    Nome da conexão
                    <input
                      className="field"
                      name="label"
                      required
                      maxLength={80}
                      defaultValue={gateway.name}
                    />
                  </label>
                )}
                <label>
                  {lookup
                    ? current
                      ? "Novo token da API"
                      : "Token da API"
                    : current
                      ? "Novo segredo do webhook"
                      : "Segredo do webhook"}
                  <input
                    type="password"
                    autoComplete="new-password"
                    name="secret"
                    className="field"
                    minLength={16}
                    maxLength={512}
                    required
                  />
                </label>
                <button disabled={busy} className="sales-button">
                  {current
                    ? lookup
                      ? "Substituir token"
                      : "Substituir segredo"
                    : "Salvar conexão"}
                </button>
              </form>
            )}
            {current?.active && (
              <button
                className="sales-button sales-button-outline"
                disabled={busy}
                onClick={() => {
                  if (
                    window.confirm("Desconectar " + current.label + " e parar de receber eventos?")
                  )
                    void run(async () => {
                      await disableSalesWebhook({ data: { id } });
                      await refresh();
                      await client.invalidateQueries({ queryKey: ["sales-overview"] });
                      return "Conexão desativada.";
                    });
                }}
              >
                Desconectar
              </button>
            )}
          </>
        ) : (
          <>
            <p className="text-sm">
              A conexão será liberada após a validação da documentação e dos testes de recebimento.
            </p>
            {admin && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const url = String(new FormData(e.currentTarget).get("url"));
                  void run(async () => {
                    await savePaymentDocs({ data: { gateway: gateway.id, url } });
                    await refresh();
                    return "Referência salva para análise. A integração continua pendente.";
                  });
                }}
              >
                <label>
                  Documentação oficial
                  <input
                    type="url"
                    name="url"
                    required
                    className="field"
                    defaultValue={docs}
                    placeholder="https://"
                  />
                </label>
                <button className="sales-button mt-3" disabled={busy}>
                  Salvar referência
                </button>
              </form>
            )}
          </>
        )}
        <p role="status" className="text-sm">
          {busy ? "Aguarde…" : message}
        </p>
      </DialogContent>
    </Dialog>
  );
}
