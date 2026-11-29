import { useInfiniteQuery, useMutation } from "@tanstack/react-query";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { telegramDownload } from "@/lib/api/telegram-download.functions";
import { TELEGRAM_CATEGORIES } from "@/lib/telegram-download";

export function TelegramForwardPanel({
  connectionId,
  enabled,
  requirePlan,
  userId,
}: {
  connectionId: string;
  enabled: boolean;
  requirePlan: () => boolean;
  userId?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState("");
  const [destination, setDestination] = useState("");
  const [selected, setSelected] = useState<number[]>([]);
  const [hideAuthor, setHideAuthor] = useState(false);
  const [saved, setSaved] = useState<string>();
  const groups = useInfiniteQuery({
    queryKey: ["telegram-download", userId, "sources", connectionId],
    queryFn: ({ pageParam }) =>
      telegramDownload({ data: { action: "sources", connectionId, cursor: pageParam } }),
    initialPageParam: 0,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: open && enabled && !!connectionId,
  });
  const messages = useInfiniteQuery({
    queryKey: ["telegram-download", userId, "forward-preview", connectionId, source],
    queryFn: ({ pageParam }) =>
      telegramDownload({
        data: { action: "forward_preview", connectionId, sourceId: source, cursor: pageParam },
      }),
    initialPageParam: 0,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: open && enabled && !!connectionId && !!source,
  });
  const send = useMutation({
    mutationFn: (requestId: string) =>
      telegramDownload({
        data: {
          action: "forward_send",
          connectionId,
          requestId,
          sourceId: source,
          destinationId: destination,
          messageIds: selected,
          hideAuthor,
          confirmed: true,
        },
      }),
  });
  const channels = [
    ...new Map(
      groups.data?.pages.flatMap((page) =>
        (page.sources ?? []).map((entry) => [entry.id, entry] as const),
      ),
    ).values(),
  ];
  const media = [
    ...new Map(
      messages.data?.pages.flatMap((page) =>
        (page.messages ?? []).map((entry) => [entry.id, entry] as const),
      ),
    ).values(),
  ];
  const title = (value: string) => channels.find((item) => item.id === value)?.title ?? value;

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold">Encaminhar para o grupo de reserva</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Envie mídias entre grupos ou canais que você administra.
          </p>
        </div>
        {!open && (
          <Button
            variant="outline"
            onClick={() => {
              if (requirePlan()) setOpen(true);
            }}
          >
            Selecionar mídias
          </Button>
        )}
      </div>
      {open && !connectionId && (
        <p role="status" className="text-sm">
          Conecte sua conta do Telegram para continuar.
        </p>
      )}
      {open && connectionId && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <label htmlFor={id + "-source"} className="grid gap-1 text-sm">
              Origem
              <select
                id={id + "-source"}
                disabled={!!saved || !enabled}
                value={source}
                className="rounded-lg border border-border bg-background p-2"
                onChange={(event) => {
                  const value = event.target.value;
                  setSource(value);
                  if (value === destination) setDestination("");
                  setSelected([]);
                }}
              >
                <option value="">Selecione a origem</option>
                {channels
                  .filter((item) => !item.protected)
                  .map(({ id, title }) => (
                    <option key={id} value={id}>
                      {title}
                    </option>
                  ))}
              </select>
            </label>
            <label htmlFor={id + "-destination"} className="grid gap-1 text-sm">
              Grupo ou canal de reserva
              <select
                id={id + "-destination"}
                disabled={!!saved || !enabled}
                value={destination}
                className="rounded-lg border border-border bg-background p-2"
                onChange={(event) => setDestination(event.target.value)}
              >
                <option value="">Selecione o destino</option>
                {channels
                  .filter((item) => item.id !== source)
                  .map(({ id, title }) => (
                    <option key={id} value={id}>
                      {title}
                    </option>
                  ))}
              </select>
            </label>
          </div>
          {(groups.isError || messages.isError) && (
            <p role="alert" className="text-sm text-brand-red">
              {(groups.error || messages.error)?.message}
            </p>
          )}
          {groups.hasNextPage && !saved && (
            <Button
              variant="outline"
              disabled={groups.isFetchingNextPage}
              onClick={() => void groups.fetchNextPage()}
            >
              Carregar mais grupos e canais
            </Button>
          )}
          {!!source && !saved && (
            <fieldset className="space-y-3">
              <legend className="text-sm font-semibold">
                Mídias selecionadas · {selected.length} de 100
              </legend>
              {messages.isPending && (
                <p role="status" className="text-sm">
                  Carregando mídias…
                </p>
              )}
              {!messages.isPending && !messages.isError && !media.length && (
                <p className="text-sm text-muted-foreground">
                  Nenhuma mídia disponível nas mensagens carregadas.
                </p>
              )}
              {!!media.length && (
                <>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      onClick={() =>
                        setSelected(
                          [...new Set([...selected, ...media.map((item) => item.id)])].slice(
                            0,
                            100,
                          ),
                        )
                      }
                    >
                      Selecionar mídias da lista
                    </Button>
                    <Button variant="ghost" onClick={() => setSelected([])}>
                      Limpar seleção
                    </Button>
                  </div>
                  <div className="max-h-80 divide-y divide-border overflow-auto rounded-lg border border-border">
                    {media.map((item) => (
                      <label key={item.id} className="flex items-start gap-3 px-3 py-2 text-sm">
                        <input
                          className="mt-1"
                          type="checkbox"
                          checked={selected.includes(item.id)}
                          disabled={selected.length >= 100 && !selected.includes(item.id)}
                          onChange={(event) =>
                            setSelected(
                              event.target.checked
                                ? [...selected, item.id].slice(0, 100)
                                : selected.filter((value) => value !== item.id),
                            )
                          }
                        />
                        <span className="min-w-0 break-words">
                          <span className="font-medium">{item.caption || item.filename}</span>
                          <span className="block text-xs text-muted-foreground">
                            {TELEGRAM_CATEGORIES[item.category]} ·{" "}
                            {new Date(item.date).toLocaleDateString("pt-BR")}
                          </span>
                        </span>
                      </label>
                    ))}
                  </div>
                </>
              )}
              {messages.hasNextPage && (
                <Button
                  variant="outline"
                  disabled={messages.isFetchingNextPage}
                  onClick={() => void messages.fetchNextPage()}
                >
                  Carregar mídias anteriores
                </Button>
              )}
            </fieldset>
          )}
          {!saved ? (
            <div className="space-y-3">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={hideAuthor}
                  onChange={(event) => setHideAuthor(event.target.checked)}
                />
                Ocultar nomes dos autores no encaminhamento
              </label>
              <p className="text-xs text-muted-foreground">
                A opção remove a atribuição do encaminhamento. As legendas são mantidas.
              </p>
              <Button
                disabled={!enabled || !source || !destination || !selected.length}
                onClick={() => setSaved(crypto.randomUUID())}
              >
                Salvar seleção
              </Button>
            </div>
          ) : (
            <div className="space-y-3 rounded-xl border border-border p-4">
              <p className="text-sm font-semibold">
                {selected.length} mídia(s) de {title(source)} para {title(destination)}
              </p>
              <p className="text-sm text-muted-foreground">
                {hideAuthor ? "Nomes dos autores ocultos" : "Nomes dos autores mantidos"}
              </p>
              {send.data?.forwardStatus === "sent" ? (
                <p role="status" className="text-sm font-semibold">
                  {send.data.count} mídia(s) encaminhada(s).
                </p>
              ) : send.data?.forwardStatus === "uncertain" ? (
                <p role="alert" className="text-sm">
                  O Telegram não confirmou o lote completo. Confira o grupo de destino antes de
                  fazer outro envio.
                </p>
              ) : send.data?.forwardStatus === "rejected" ? (
                <p role="alert" className="text-sm">
                  O Telegram recusou o encaminhamento. Confira as permissões e tente com uma nova
                  seleção.
                </p>
              ) : (
                <Button disabled={!enabled || send.isPending} onClick={() => send.mutate(saved)}>
                  {send.isPending ? "Encaminhando…" : "Confirmar encaminhamento"}
                </Button>
              )}
              {send.error && (
                <p role="alert" className="text-sm text-brand-red">
                  {send.error.message}
                </p>
              )}
              <Button
                variant="ghost"
                disabled={send.isPending}
                onClick={() => {
                  if (
                    send.error ||
                    send.data?.forwardStatus === "uncertain" ||
                    send.data?.forwardStatus === "sent"
                  )
                    setSelected([]);
                  send.reset();
                  setSaved(undefined);
                }}
              >
                {send.data?.forwardStatus === "sent" ? "Nova seleção" : "Voltar para a seleção"}
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
