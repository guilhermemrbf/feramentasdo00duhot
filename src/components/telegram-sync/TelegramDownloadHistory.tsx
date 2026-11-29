import { useInfiniteQuery, useMutation } from "@tanstack/react-query";
import { Download, Pause, Play, RotateCcw } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { telegramDownload, type TelegramCommand } from "@/lib/api/telegram-download.functions";
import { TELEGRAM_CATEGORIES, type TelegramJob } from "@/lib/telegram-download";

const counts = new Intl.NumberFormat("pt-BR");
const dates = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Sao_Paulo",
});
const statusLabels: Record<TelegramJob["status"], string> = {
  queued: "Aguardando",
  running: "Baixando",
  paused: "Pausado",
  completed: "Concluído",
  failed: "Com erro",
};
const isActive = (job: TelegramJob) => job.status === "queued" || job.status === "running";

function size(bytes: number) {
  if (bytes < 1024) return `${counts.format(bytes)} B`;
  if (bytes < 1024 ** 2) return `${counts.format(Math.round(bytes / 1024))} KB`;
  return bytes < 1024 ** 3
    ? `${counts.format(Math.round((bytes / 1024 ** 2) * 10) / 10)} MB`
    : `${counts.format(Math.round((bytes / 1024 ** 3) * 10) / 10)} GB`;
}

export function TelegramDownloadHistory({
  userId,
  jobs,
  selectedJobId,
  refresh,
}: {
  userId?: string;
  jobs: TelegramJob[];
  selectedJobId: string;
  refresh: () => Promise<unknown>;
}) {
  const [selected, setSelected] = useState(selectedJobId);
  const job = jobs.find(({ id }) => id === selected);
  return (
    <section
      className="min-w-0 space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-6"
      aria-labelledby="telegram-history-title"
    >
      <h2 id="telegram-history-title" className="font-display text-lg font-semibold">
        Histórico de downloads
      </h2>
      {!jobs.length ? (
        <p className="text-sm leading-6 text-muted-foreground">
          Seus downloads aparecerão aqui assim que forem iniciados.
        </p>
      ) : (
        <ul className="divide-y divide-border">
          {jobs.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className="flex min-h-12 w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left text-sm hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-ring"
                onClick={() => setSelected(selected === item.id ? "" : item.id)}
                aria-expanded={selected === item.id}
                aria-controls={selected === item.id ? "telegram-job-details" : undefined}
              >
                <span className="min-w-0">
                  <span className="block break-words font-semibold">{item.source_title}</span>
                  <span className="block text-xs text-muted-foreground">
                    {dates.format(new Date(item.created_at))} · {counts.format(item.downloaded)}{" "}
                    arquivos
                  </span>
                </span>
                <span
                  className={`shrink-0 text-xs font-medium ${item.status === "completed" ? "text-emerald-400" : item.status === "failed" ? "text-brand-red" : "text-muted-foreground"}`}
                >
                  {statusLabels[item.status]}
                </span>
              </button>
              {job?.id === item.id && (
                <TelegramJobDetails userId={userId} job={job} refresh={refresh} />
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function TelegramJobDetails({
  userId,
  job,
  refresh,
}: {
  userId?: string;
  job: TelegramJob;
  refresh: () => Promise<unknown>;
}) {
  const details = useInfiniteQuery({
    queryKey: ["telegram-download", userId, "job", job.id],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      telegramDownload({ data: { action: "details", jobId: job.id, cursor: pageParam } }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: isActive(job) ? 2500 : false,
  });
  const files = [
    ...new Map(
      details.data?.pages.flatMap((page) =>
        (page.items ?? []).map((item) => [item.id, item] as const),
      ),
    ).values(),
  ];
  const current = details.data?.pages[0]?.job ?? job;
  const action = useMutation({
    mutationFn: (command: TelegramCommand) => telegramDownload({ data: command }),
    onSuccess: refresh,
  });
  const ticket = useMutation({
    mutationFn: (itemId?: string) =>
      telegramDownload({
        data: { action: "ticket", jobId: job.id, ...(itemId ? { itemId } : {}) },
      }),
    onSuccess: ({ url }) => {
      if (!url) throw new Error("O arquivo ainda não está disponível.");
      const link = document.createElement("a");
      link.href = url;
      link.download = "";
      link.rel = "noreferrer";
      link.referrerPolicy = "no-referrer";
      document.body.append(link);
      link.click();
      link.remove();
    },
  });
  const stats: [string, number][] = [
    ["Encontrados", current.found],
    ["Baixados", current.downloaded],
    ["Pendentes", current.pending],
    ["Ignorados", current.skipped],
    ["Com erro", current.failed],
  ];
  const terminal = current.status === "completed";
  const progress = terminal
    ? 1
    : current.discovery_done && current.found > 0
      ? Math.max(0, Math.min(1, (current.found - current.pending) / current.found))
      : undefined;
  return (
    <div id="telegram-job-details" className="space-y-4 border-t border-border px-2 py-4">
      <div className="space-y-2">
        <div className="flex flex-wrap justify-between gap-1 text-sm">
          <span className="font-medium">
            {statusLabels[current.status]}
            {isActive(current) && progress != null && ` · ${Math.floor(progress * 100)}%`}
          </span>
          <span className="text-muted-foreground">
            {size(current.bytes + current.active_bytes)} baixados
          </span>
        </div>
        {(terminal || isActive(current)) && (
          <progress
            className="h-2 w-full accent-primary"
            aria-label={terminal ? "Download concluído" : "Download em andamento"}
            max={1}
            value={progress}
          />
        )}
        {current.current_file && (
          <p className="break-all text-xs text-muted-foreground">
            Arquivo atual: {current.current_file}
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          {counts.format(current.scanned)} mensagens verificadas
        </p>
        {current.error && (
          <p role="alert" className="text-sm text-brand-red">
            {current.error}
          </p>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-3 min-[390px]:grid-cols-3">
        {stats.map(([label, count]) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="text-sm font-semibold tabular-nums">{counts.format(count)}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-2">
        {isActive(current) && (
          <Button
            type="button"
            variant="outline"
            disabled={action.isPending}
            onClick={() => action.mutate({ action: "pause", jobId: job.id })}
          >
            <Pause aria-hidden="true" /> Pausar
          </Button>
        )}
        {current.status === "paused" && (
          <Button
            type="button"
            variant="outline"
            disabled={action.isPending}
            onClick={() => action.mutate({ action: "resume", jobId: job.id })}
          >
            <Play aria-hidden="true" /> Retomar
          </Button>
        )}
        {((terminal && current.failed > 0) || current.status === "failed") && (
          <Button
            type="button"
            variant="outline"
            disabled={action.isPending}
            onClick={() => action.mutate({ action: "retry", jobId: job.id })}
          >
            <RotateCcw aria-hidden="true" /> Tentar novamente
          </Button>
        )}
        {current.downloaded > 0 && terminal && (
          <Button
            type="button"
            disabled={ticket.isPending}
            onClick={() => ticket.mutate(undefined)}
          >
            <Download aria-hidden="true" /> Baixar arquivos em ZIP
          </Button>
        )}
      </div>
      {(action.error || ticket.error) && (
        <p role="alert" className="text-sm text-brand-red">
          {(action.error || ticket.error)?.message}
        </p>
      )}
      {details.isError && (
        <div role="alert" className="space-y-1 text-sm">
          <p>Não foi possível carregar os arquivos.</p>
          <Button type="button" variant="outline" onClick={() => void details.refetch()}>
            Recarregar detalhes
          </Button>
        </div>
      )}
      {details.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Carregando arquivos…
        </p>
      )}
      {files.length > 0 && (
        <ul className="max-h-64 divide-y divide-border overflow-y-auto border-y border-border">
          {files.map((item) => (
            <li className="flex items-center justify-between gap-2 py-2" key={item.id}>
              <div className="min-w-0 break-words text-sm">
                <p>{item.filename}</p>
                <p className="text-xs text-muted-foreground">
                  {TELEGRAM_CATEGORIES[item.category]}
                  {item.bytes > 0 && ` · ${size(item.bytes)}`}
                </p>
                {item.error && <p className="text-xs text-brand-red">{item.error}</p>}
              </div>
              {item.status === "downloaded" && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Baixar ${item.filename}`}
                  disabled={ticket.isPending}
                  onClick={() => ticket.mutate(item.id)}
                >
                  <Download aria-hidden="true" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {details.hasNextPage && (
        <Button
          type="button"
          variant="outline"
          onClick={() => void details.fetchNextPage()}
          disabled={details.isFetchingNextPage}
        >
          {details.isFetchingNextPage ? "Carregando…" : "Carregar mais arquivos"}
        </Button>
      )}
    </div>
  );
}
