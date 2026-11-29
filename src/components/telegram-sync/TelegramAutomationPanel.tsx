import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { telegramDownload, type TelegramCommand } from "@/lib/api/telegram-download.functions";

const states = {
  active: "Sempre ativa",
  paused: "Pausada",
  attention: "Precisa de atenção",
  stopped: "Encerrada",
} as const;

export function TelegramAutomationPanel({
  connectionId,
  enabled,
  requirePlan,
  userId,
  loading,
}: {
  connectionId: string;
  enabled: boolean;
  requirePlan: () => boolean;
  userId?: string;
  loading: boolean;
}) {
  const id = useId();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState("");
  const [destination, setDestination] = useState("");
  const [rules, setRules] = useState<{ id: string; original: string; replacement: string }[]>([]);
  const [consent, setConsent] = useState(false);
  const [stopId, setStopId] = useState("");
  const key = ["telegram-download", userId, "automations", connectionId] as const;
  const list = useQuery({
    queryKey: key,
    enabled: enabled && !!connectionId,
    queryFn: () => telegramDownload({ data: { action: "automation_list", connectionId } }),
    refetchInterval: (query) =>
      query.state.data?.automations?.some((item) => item.status === "active") ? 5000 : false,
  });
  const groups = useInfiniteQuery({
    queryKey: ["telegram-download", userId, "sources", connectionId],
    queryFn: ({ pageParam }) =>
      telegramDownload({ data: { action: "sources", connectionId, cursor: pageParam } }),
    initialPageParam: 0,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: enabled && open && !!connectionId,
  });
  const sources = [
    ...new Map(
      groups.data?.pages.flatMap((page) =>
        (page.sources ?? []).map((item) => [item.id, item] as const),
      ),
    ).values(),
  ];
  const action = useMutation({
    mutationFn: (command: TelegramCommand) => telegramDownload({ data: command }),
    onSuccess: async (_response, command) => {
      if (command.action === "automation_create") {
        setOpen(false);
        setSource("");
        setDestination("");
        setRules([]);
        setConsent(false);
      }
      setStopId("");
      await queryClient.invalidateQueries({ queryKey: key });
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !enabled ||
      !consent ||
      !source ||
      !destination ||
      source === destination ||
      action.isPending
    )
      return;
    action.mutate({
      action: "automation_create",
      connectionId,
      sourceId: source,
      destinationId: destination,
      confirmed: true,
      linkRules: rules.map(({ original, replacement }) => ({
        original: original.trim(),
        replacement: replacement.trim(),
      })),
    });
  }

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold">Automação de canal</h2>
          <p className="mt-1 max-w-xl text-sm text-muted-foreground">
            Copie novas publicações para outro grupo ou canal e troque os links da oferta no
            destino.
          </p>
        </div>
        {!open && (
          <Button
            variant="outline"
            disabled={loading}
            onClick={() => {
              if (requirePlan()) {
                action.reset();
                setOpen(true);
              }
            }}
          >
            Configurar automação
          </Button>
        )}
      </div>
      {open && !connectionId && (
        <p role="status" className="text-sm">
          Conecte uma conta do Telegram para configurar.
        </p>
      )}
      {open && connectionId && (
        <form className="space-y-4 border-t border-border pt-4" onSubmit={submit}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm" htmlFor={id + "-origin"}>
              Origem
              <select
                id={id + "-origin"}
                className="rounded-lg border border-border bg-background p-2"
                required
                value={source}
                onChange={(event) => {
                  setSource(event.target.value);
                  if (event.target.value === destination) setDestination("");
                }}
              >
                <option value="">Escolha a origem</option>
                {sources
                  .filter((item) => !item.protected)
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm" htmlFor={id + "-target"}>
              Destino
              <select
                id={id + "-target"}
                className="rounded-lg border border-border bg-background p-2"
                required
                value={destination}
                onChange={(event) => setDestination(event.target.value)}
              >
                <option value="">Escolha o destino</option>
                {sources
                  .filter((item) => item.id !== source)
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
              </select>
            </label>
          </div>
          {groups.isPending && (
            <p role="status" className="text-sm">
              Carregando grupos e canais…
            </p>
          )}
          {groups.isError && (
            <p role="alert" className="text-sm text-brand-red">
              {groups.error.message}
            </p>
          )}
          {groups.hasNextPage && (
            <Button
              type="button"
              variant="outline"
              disabled={groups.isFetchingNextPage}
              onClick={() => void groups.fetchNextPage()}
            >
              Carregar mais grupos e canais
            </Button>
          )}
          <fieldset className="space-y-3">
            <legend className="text-sm font-semibold">Trocas de links</legend>
            <p className="text-xs text-muted-foreground">
              Opcional. Cada regra troca um link HTTPS específico, em texto, legenda ou link
              clicável.
            </p>
            {rules.map((rule, index) => (
              <div key={rule.id} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                <label className="grid gap-1 text-xs font-medium">
                  Link original
                  <Input
                    type="url"
                    required
                    maxLength={2048}
                    placeholder="https://"
                    value={rule.original}
                    onChange={(event) =>
                      setRules((prior) =>
                        prior.map((item) =>
                          item.id === rule.id ? { ...item, original: event.target.value } : item,
                        ),
                      )
                    }
                  />
                </label>
                <label className="grid gap-1 text-xs font-medium">
                  Novo link
                  <Input
                    type="url"
                    required
                    maxLength={2048}
                    placeholder="https://"
                    value={rule.replacement}
                    onChange={(event) =>
                      setRules((prior) =>
                        prior.map((item) =>
                          item.id === rule.id ? { ...item, replacement: event.target.value } : item,
                        ),
                      )
                    }
                  />
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  aria-label={"Remover troca " + (index + 1)}
                  onClick={() => setRules((prior) => prior.filter((item) => item.id !== rule.id))}
                >
                  Remover
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              disabled={rules.length >= 10}
              onClick={() =>
                setRules((prior) => [
                  ...prior,
                  { id: crypto.randomUUID(), original: "", replacement: "" },
                ])
              }
            >
              Adicionar troca de link
            </Button>
          </fieldset>
          <p className="text-sm text-muted-foreground">
            A automação começa nas próximas publicações e funciona com a aba fechada. Ao pausar, um
            envio que já começou pode terminar.
          </p>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              required
              checked={consent}
              onChange={(event) => setConsent(event.target.checked)}
            />
            Confirmo que administro os dois espaços e autorizo o envio automático para o destino.
          </label>
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              disabled={!enabled || !source || !destination || !consent || action.isPending}
            >
              {action.isPending ? "Ativando…" : "Ativar automação"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={action.isPending}
              onClick={() => {
                setOpen(false);
                setConsent(false);
                action.reset();
              }}
            >
              Voltar
            </Button>
          </div>
        </form>
      )}
      {action.error && (
        <p role="alert" className="text-sm text-brand-red">
          {action.error.message}
        </p>
      )}
      {list.isError && (
        <p role="alert" className="text-sm text-brand-red">
          {list.error.message}
        </p>
      )}
      {!!list.data?.automations?.length && (
        <ul className="divide-y divide-border border-t border-border">
          {list.data.automations.map((item) => (
            <li key={item.id} className="space-y-2 py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="break-words text-sm font-semibold">
                    {item.source_title} → {item.destination_title}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {item.copied} copiadas · {item.edited} editadas · {item.skipped} ignoradas ·{" "}
                    {Object.keys(item.rules).length} trocas de link
                  </p>
                </div>
                <span
                  className={
                    item.status === "active"
                      ? "text-sm font-medium text-emerald-400"
                      : "text-sm text-muted-foreground"
                  }
                >
                  {states[item.status]}
                </span>
              </div>
              {item.error && (
                <p role="status" className="text-sm text-muted-foreground">
                  {item.error}
                </p>
              )}
              {item.status !== "stopped" && (
                <div className="flex flex-wrap gap-2">
                  {(item.status === "active" || item.status === "paused") && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={action.isPending}
                      onClick={() =>
                        action.mutate({
                          action: "automation_control",
                          connectionId,
                          automationId: item.id,
                          control: item.status === "active" ? "pause" : "resume",
                        })
                      }
                    >
                      {item.status === "active" ? "Pausar" : "Retomar"}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={action.isPending}
                    onClick={() => {
                      if (stopId !== item.id) {
                        setStopId(item.id);
                        return;
                      }
                      action.mutate({
                        action: "automation_control",
                        connectionId,
                        automationId: item.id,
                        control: "stop",
                      });
                    }}
                  >
                    {stopId === item.id ? "Confirmar encerramento" : "Encerrar"}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
