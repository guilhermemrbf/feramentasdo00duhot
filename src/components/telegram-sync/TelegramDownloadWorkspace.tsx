import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, LockKeyhole, Search } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import { usePlanAccess, usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { telegramDownload, type TelegramCommand } from "@/lib/api/telegram-download.functions";
import {
  TELEGRAM_CATEGORIES,
  type TelegramCategory,
  type TelegramSource,
} from "@/lib/telegram-download";
import { TelegramConnectionPanel } from "./TelegramConnectionPanel";
import { TelegramDownloadHistory } from "./TelegramDownloadHistory";
import { TelegramForwardPanel } from "./TelegramForwardPanel";
import { TelegramAutomationPanel } from "./TelegramAutomationPanel";

const categoryKeys = Object.keys(TELEGRAM_CATEGORIES) as TelegramCategory[];
const periodOptions = [
  { value: 0, label: "Todo o histórico" },
  { value: 7, label: "Últimos 7 dias" },
  { value: 30, label: "Últimos 30 dias" },
  { value: 90, label: "Últimos 90 dias" },
] as const;

export function TelegramDownloadWorkspace() {
  const { user, isLoading } = usePlatformAccess();
  const { canExecute, requirePlan } = usePlanAccess();
  const queryClient = useQueryClient();
  const key = ["telegram-download", user?.id] as const;
  const overview = useQuery({
    queryKey: [...key, "overview"],
    queryFn: () => telegramDownload({ data: { action: "overview" } }),
    enabled: canExecute && !!user,
    refetchInterval: (query) =>
      query.state.data?.jobs?.some(({ status }) => status === "queued" || status === "running")
        ? 2500
        : false,
  });
  const accounts = overview.data?.connections ?? [];
  const [selectedId, setSelectedId] = useState("");
  const [currentJob, setCurrentJob] = useState("");
  const connectionId = accounts.find(({ id }) => id === selectedId)?.id ?? accounts[0]?.id ?? "";
  const available = overview.data?.available !== false && !overview.isError;
  const reload = () => queryClient.invalidateQueries({ queryKey: key });

  return (
    <div className="space-y-5">
      {canExecute && overview.data?.available === false && (
        <p role="status" className="rounded-xl border border-border bg-card p-4 text-sm">
          O download pelo Mousefy ainda está indisponível. O editor de links para Windows pode ser
          acessado abaixo.
        </p>
      )}
      {canExecute && overview.isError && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card p-4 text-sm"
        >
          Não foi possível carregar o Telegram Sync.
          <Button type="button" variant="outline" onClick={() => void overview.refetch()}>
            Tentar novamente
          </Button>
        </div>
      )}
      <TelegramConnectionPanel
        accounts={canExecute ? accounts : []}
        selectedId={connectionId}
        select={setSelectedId}
        requirePlan={requirePlan}
        refresh={reload}
        available={available}
        loading={isLoading || (canExecute && overview.isPending)}
      />
      <TelegramForwardPanel
        key={connectionId}
        connectionId={canExecute ? connectionId : ""}
        enabled={canExecute && available && !isLoading}
        requirePlan={() => !isLoading && requirePlan()}
        userId={user?.id}
      />
      <div className="grid items-start gap-5 xl:grid-cols-[1.15fr_1fr]">
        <TelegramDownloadForm
          key={connectionId}
          userId={user?.id}
          connectionId={canExecute ? connectionId : ""}
          requirePlan={requirePlan}
          available={available}
          canExecute={canExecute}
          checkingAccess={isLoading}
          onCreate={async (id) => {
            setCurrentJob(id);
            await reload();
          }}
        />
        <TelegramDownloadHistory
          key={currentJob}
          userId={user?.id}
          jobs={canExecute ? (overview.data?.jobs ?? []) : []}
          selectedJobId={currentJob}
          refresh={reload}
        />
      </div>
      <TelegramAutomationPanel
        key={connectionId}
        connectionId={canExecute ? connectionId : ""}
        enabled={canExecute && available && !isLoading}
        requirePlan={requirePlan}
        userId={user?.id}
        loading={isLoading}
      />
    </div>
  );
}

function TelegramDownloadForm({
  userId,
  connectionId,
  requirePlan,
  available,
  canExecute,
  checkingAccess,
  onCreate,
}: {
  userId?: string;
  connectionId: string;
  requirePlan: () => boolean;
  available: boolean;
  canExecute: boolean;
  checkingAccess: boolean;
  onCreate: (id: string) => Promise<unknown>;
}) {
  const searchId = useId();
  const [search, setSearch] = useState("");
  const [source, setSource] = useState<TelegramSource>();
  const [categories, setCategories] = useState<TelegramCategory[]>(categoryKeys);
  const [days, setDays] = useState<0 | 7 | 30 | 90>(0);
  const sources = useInfiniteQuery({
    queryKey: ["telegram-download", userId, "sources", connectionId],
    enabled: canExecute && available && !!connectionId,
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      telegramDownload({
        data: { action: "sources", connectionId, cursor: pageParam },
      }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const sourcesById = new Map(
    sources.data?.pages.flatMap((page) =>
      (page.sources ?? []).map((item) => [item.id, item] as const),
    ),
  );
  const term = search
    .trim()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
  const results = [...sourcesById.values()].filter((item) =>
    `${item.title} ${item.username ? "@" + item.username : ""}`
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .toLowerCase()
      .includes(term),
  );
  const selectedSource = source && (sourcesById.get(source.id) ?? source);
  const create = useMutation({
    mutationFn: (command: Extract<TelegramCommand, { action: "create" }>) =>
      telegramDownload({ data: command }),
    onSuccess: (result) => result.job && onCreate(result.job.id),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      checkingAccess ||
      !requirePlan() ||
      !available ||
      !selectedSource ||
      selectedSource.protected ||
      !categories.length ||
      create.isPending
    )
      return;
    const limit = new FormData(event.currentTarget).get("limit");
    create.mutate({
      action: "create",
      connectionId,
      sourceId: selectedSource.id,
      days,
      categories,
      messageLimit: limit ? Number(limit) : undefined,
    });
  }

  return (
    <section
      className="space-y-5 rounded-2xl border border-border bg-card p-4 sm:p-6"
      aria-labelledby="telegram-download-title"
    >
      <div>
        <h2 id="telegram-download-title" className="font-display text-lg font-semibold">
          Download de conteúdo
        </h2>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">
          Escolha uma origem, o período e os tipos de arquivos para baixar.
        </p>
      </div>
      <form onSubmit={submit} className="space-y-5">
        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-semibold">Grupo ou canal</legend>
          {connectionId ? (
            <>
              <label className="sr-only" htmlFor={searchId}>
                Buscar grupo ou canal
              </label>
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-3 size-4 text-muted-foreground"
                />
                <Input
                  id={searchId}
                  type="search"
                  placeholder="Buscar grupo ou canal"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  className="pl-9"
                />
              </div>
              {sources.isPending ? (
                <p role="status" className="text-sm text-muted-foreground">
                  Carregando grupos e canais…
                </p>
              ) : null}
              {sources.isError ? (
                <div role="alert" className="space-y-2 text-sm">
                  <p>{sources.error.message}</p>
                  <Button type="button" variant="outline" onClick={() => void sources.refetch()}>
                    Tentar novamente
                  </Button>
                </div>
              ) : null}
              {results.length > 0 ? (
                <div className="max-h-52 space-y-1 overflow-y-auto rounded-xl border border-border bg-background p-1.5">
                  {results.map((item) => (
                    <label
                      key={item.id}
                      className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2 text-sm hover:bg-muted/40 has-checked:bg-primary/10"
                    >
                      <input
                        type="radio"
                        name="source"
                        value={item.id}
                        checked={source?.id === item.id}
                        onChange={() => setSource(item)}
                        className="size-4 shrink-0 accent-primary"
                      />
                      <span className="min-w-0 flex-1 break-words">{item.title}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {item.kind === "channel" ? "Canal" : "Grupo"}
                      </span>
                      {item.protected && (
                        <LockKeyhole
                          aria-label="Conteúdo protegido"
                          className="size-3.5 shrink-0 text-muted-foreground"
                        />
                      )}
                    </label>
                  ))}
                </div>
              ) : !sources.isPending && !sources.isError ? (
                <p className="text-sm text-muted-foreground">
                  {search
                    ? "Nenhum resultado nos grupos e canais carregados."
                    : "Nenhum grupo ou canal foi encontrado."}
                </p>
              ) : null}
              {sources.hasNextPage && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={sources.isFetchingNextPage}
                  onClick={() => void sources.fetchNextPage()}
                >
                  {sources.isFetchingNextPage ? "Carregando…" : "Carregar mais grupos e canais"}
                </Button>
              )}
              {selectedSource && (
                <div className="space-y-1 border-t border-border pt-3 text-sm" aria-live="polite">
                  <p className="break-words font-semibold">{selectedSource.title}</p>
                  <p className="break-words text-muted-foreground">
                    {selectedSource.kind === "channel" ? "Canal" : "Grupo"}
                    {selectedSource.username && ` · @${selectedSource.username}`}
                    {selectedSource.messageCount != null &&
                      ` · Cerca de ${selectedSource.messageCount.toLocaleString("pt-BR")} mensagens`}
                  </p>
                  <p
                    className={
                      selectedSource.protected ? "text-brand-red" : "text-muted-foreground"
                    }
                  >
                    {selectedSource.protected
                      ? "O Telegram protege os arquivos desta origem contra download."
                      : "Disponível para download"}
                  </p>
                </div>
              )}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              Conecte uma conta do Telegram para escolher um grupo ou canal.
            </p>
          )}
        </fieldset>
        <fieldset className="border-t border-border pt-2">
          <legend className="pr-2 text-sm font-semibold">Tipos de arquivo</legend>
          <div className="grid gap-x-4 gap-y-2 pt-2 sm:grid-cols-2">
            <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm font-semibold sm:col-span-2">
              <input
                type="checkbox"
                checked={categories.length === categoryKeys.length}
                onChange={(event) => setCategories(event.target.checked ? categoryKeys : [])}
                className="size-4 accent-primary"
              />{" "}
              Selecionar tudo
            </label>
            {categoryKeys.map((category) => (
              <label
                key={category}
                className="flex min-h-8 cursor-pointer items-center gap-2 text-sm"
              >
                <input
                  type="checkbox"
                  checked={categories.includes(category)}
                  onChange={(event) => {
                    setCategories(
                      event.target.checked
                        ? [...categories, category]
                        : categories.filter((value) => value !== category),
                    );
                  }}
                  className="size-4 accent-primary"
                />
                {TELEGRAM_CATEGORIES[category]}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid grid-cols-1 gap-3 border-t border-border pt-4 sm:grid-cols-2">
          <label className="block space-y-2 text-sm font-medium">
            <span>Período</span>
            <select
              className="h-11 w-full rounded-lg border border-input bg-background px-3 focus-visible:outline-2 focus-visible:outline-ring"
              value={days}
              onChange={(event) => {
                const period = periodOptions.find(
                  ({ value }) => String(value) === event.target.value,
                );
                if (period) setDays(period.value);
              }}
            >
              {periodOptions.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-2 text-sm font-medium">
            <span>
              Limite de mensagens{" "}
              <span className="font-normal text-muted-foreground">(opcional)</span>
            </span>
            <Input
              name="limit"
              type="number"
              min={1}
              max={1_000_000}
              step={1}
              placeholder="Todas do período"
            />
          </label>
        </div>
        {create.error && (
          <p role="alert" className="text-sm text-brand-red">
            {create.error.message}
          </p>
        )}
        <Button
          type="submit"
          disabled={
            checkingAccess ||
            (canExecute &&
              (!available ||
                !selectedSource ||
                !!selectedSource.protected ||
                !categories.length ||
                create.isPending))
          }
        >
          <Download aria-hidden="true" />{" "}
          {create.isPending ? "Iniciando download…" : "Baixar conteúdo"}
        </Button>
      </form>
    </section>
  );
}
