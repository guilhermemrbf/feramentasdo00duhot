import {
  formatInstagramRetryTime,
  instagramPublishFailureMessage,
} from "@/lib/instagram-publish-feedback";
import { usePlanAccess } from "@/components/access/PlatformAccessProvider";
import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { PostkitDatabase } from "@/lib/postkit-database";
import { WorkspaceSelect } from "@/components/ui/workspace-select";
import { drivePublishMessage } from "@/lib/instagram-drive";

const labels = {
  scheduled: "Agendado",
  processing: "Preparando publicação",
  published: "Publicado",
  failed: "Precisa de correção",
  needs_review: "Conferir no Instagram",
  cancelled: "Cancelado",
  draft: "Rascunho",
  paused: "Pausado",
} as const;
type Status = keyof typeof labels;
const commentLabels: Record<string, string> = {
  sending: "Enviando primeiro comentário",
  published: "Primeiro comentário publicado",
  failed: "O primeiro comentário falhou. Confira a permissão de comentários e o Reel no Instagram.",
  needs_review: "Confirmação do comentário pendente. Confira o Reel no Instagram.",
};
type HistoryRow = {
  reel_publish_mode?: "standard" | "trial";
  id: string;
  instagram_account_id: string;
  status: string;
  caption: string;
  scheduled_at: string | null;
  publish_retry_count?: number;
  published_at: string | null;
  meta_media_id: string | null;
  last_error_code: string | null;
  last_error_message: string | null;
  first_comment: string | null;
  first_comment_status: string | null;
  instagram_accounts: { username: string } | null;
  media_assets: { original_filename: string } | null;
};

export function InstagramHistory({
  workspaceId,
  timezone,
  refreshKey,
  mode,
  accounts,
  initialAccountId = "",
  onSchedule,
  onCancelled,
  onCancelReels,
  bulkBusy,
  bulkFeedback,
}: {
  workspaceId: string;
  timezone: string;
  refreshKey: number;
  mode: "queue" | "history";
  accounts: Array<{ id: string; username: string }>;
  initialAccountId?: string;
  onSchedule: (accountId: string) => void;
  onCancelled?: () => void;
  onCancelReels: (account: {id: string; username: string}) => Promise<void>;
  bulkBusy: boolean;
  bulkFeedback: string;
}) {
  const pageSize = 100;
  const [page, setPage] = useState(0);
  const [total, setTotal] = useState(0);
  const [rows, setRows] = useState<HistoryRow[]>([]);
  const [filter, setFilter] = useState<"all" | Status>("all");
  const [selectedAccount, setAccount] = useState(initialAccountId);
  const accountIds = new Set(accounts.map((item) => item.id));
  const account = accountIds.has(selectedAccount) ? selectedAccount : "";
  const target = accounts.find((item) => item.id === account);
  const visibleRows = rows.filter(
    (row) => accountIds.has(row.instagram_account_id) && (!account || row.instagram_account_id === account),
  );
  const scheduledPositions = new Map(
    visibleRows
      .filter((row) => row.status === "scheduled" && row.scheduled_at)
      .map((row, index) => [row.id, page * pageSize + index + 1]),
  );
  const [error, setError] = useState("");
  const { canExecute } = usePlanAccess();
  const [loading, setLoading] = useState(canExecute);
  const [refresh, setRefresh] = useState(0);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  useEffect(() => {
    if (!canExecute) return;
    let active = true;
    const load = async () => {
      const client = supabase as unknown as SupabaseClient<PostkitDatabase>;
      const loadRows = async (includeRetry: boolean, includeMode: boolean) => {
        let query = client
          .from("posts")
          .select(
            (includeMode ? "reel_publish_mode," : "") +
              (includeRetry ? "publish_retry_count," : "") +
              "id,instagram_account_id,status,caption,scheduled_at,published_at,meta_media_id,last_error_code,last_error_message,first_comment,first_comment_status,instagram_accounts!inner(username),media_assets!posts_media_asset_id_workspace_id_fkey(original_filename)",
            { count: "exact" },
          )
          .eq("workspace_id", workspaceId)
          .eq("instagram_accounts.connection_status", "connected");
        if (account) query = query.eq("instagram_account_id", account);
        if (filter !== "all") query = query.eq("status", filter);
        else if (mode === "queue") query = query.in("status", ["scheduled", "processing"]);
        return await query
          .order(mode === "queue" ? "scheduled_at" : "updated_at", {
            ascending: mode === "queue",
            nullsFirst: false,
          })
          .order("created_at", { ascending: true })
          .order("id", { ascending: true })
          .range(page * pageSize, (page + 1) * pageSize - 1)
          .returns<HistoryRow[]>();
      };
      let result = await loadRows(true, true);
      if (result.error?.code === "42703") result = await loadRows(false, true);
      if (result.error?.code === "42703") result = await loadRows(false, false);
      if (!active) return;
      setLoading(false);
      if (result.error) setError("Não foi possível atualizar o histórico. Tente novamente.");
      else {
        const count = result.count ?? 0;
        const lastPage = Math.max(0, Math.ceil(count / pageSize) - 1);
        setTotal(count);
        if (page > lastPage) {
          setLoading(true);
          setPage(lastPage);
          return;
        }
        setRows(result.data ?? []);
        setError("");
      }
    };
    void load().catch(() => {
      if (active) {
        setLoading(false);
        setError("Sem conexão para atualizar o histórico.");
      }
    });
    const timer = window.setInterval(() => {
      void load().catch(() => {
        if (active) setError("Sem conexão para atualizar o histórico.");
      });
    }, 30_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [workspaceId, refreshKey, refresh, mode, filter, account, canExecute, page]);

  const cancel = async (id: string) => {
    if (cancelling || bulkBusy) return;
    setCancelling(id);
    setMessage("");
    try {
      const client = supabase as unknown as SupabaseClient<PostkitDatabase>;
      const result = await client.rpc("cancel_scheduled_instagram_post", { p_post_id: id });
      if (result.error) throw result.error;
      setMessage(
        result.data
          ? "Agendamento cancelado. O arquivo continua na biblioteca."
          : "O post já começou a ser processado ou você não tem permissão para cancelar.",
      );
      setRefresh((value) => value + 1);
      if (result.data) onCancelled?.();
    } catch {
      setMessage(
        "Não foi possível confirmar o cancelamento. Atualize o histórico antes de tentar novamente.",
      );
    } finally {
      setCancelling(null);
    }
  };
  const filters: Status[] =
    mode === "queue" ? ["scheduled", "processing"] : (Object.keys(labels) as Status[]);
  return (
    <section
      className="mt-6 rounded-lg border border-border bg-card p-5"
      aria-label="Histórico de publicações"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">
            {mode === "queue" ? "O que vai sair a seguir" : "Acompanhe suas publicações"}
          </h2>
          <p className="text-xs text-muted-foreground">
            {loading ? "Consultando…" : total + " resultados"} · horários em {timezone} · atualização a cada 30 segundos
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <WorkspaceSelect
            label="Filtrar por conta"
            value={account}
            options={[
              { value: "", label: "Todas as contas" },
              ...accounts.map((item) => ({ value: item.id, label: `@${item.username}` })),
            ]}
            onValueChange={(value) => {
              setLoading(true);
              setPage(0);
              setMessage("");
              setAccount(value);
            }}
            className="w-full sm:w-52"
          />
          <WorkspaceSelect
            label="Filtrar histórico"
            value={filter}
            options={[
              { value: "all", label: "Todos os estados" },
              ...filters.map((value) => ({ value, label: labels[value] })),
            ]}
            onValueChange={(value) => {
              setLoading(true);
              setPage(0);
              setMessage("");
              setFilter(value as "all" | Status);
            }}
            className="w-full sm:w-56"
          />
          <button
            onClick={() => setRefresh((value) => value + 1)}
            className="rounded-md border border-border px-3 text-xs"
          >
            Atualizar
          </button>
        </div>
      </div>
      {mode === "queue" && canExecute && (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-border p-3">
          {target ? (
            <>
              <button type="button" disabled={loading || !!cancelling || bulkBusy || !!error}
                onClick={async () => {
                  setMessage("");
                  await onCancelReels(target);
                }}
                className="rounded-md border border-red-500/50 px-3 py-2 text-sm font-semibold text-red-500 disabled:opacity-50">
                {bulkBusy ? "Cancelando…" : "Cancelar todos os Reels pendentes de @" + target.username}
              </button>
              <p className="text-xs text-muted-foreground">
                Inclui todas as páginas e datas deste perfil, mesmo com filtros. Preserva Stories, Loops ativos ou pausados, publicados e vídeos em processamento.
              </p>
            </>
          ) : (
            <p className="text-sm">Para cancelar todos os Reels pendentes de um perfil, escolha a conta no filtro acima.</p>
          )}
          {bulkFeedback && <p role="status" className="w-full text-sm">{bulkFeedback}</p>}
        </div>
      )}
      {!loading && !error && total > pageSize && (
        <nav aria-label="Páginas de publicações" className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm">
          <button type="button" className="rounded-md border px-3 py-2 disabled:opacity-50"
            disabled={page === 0 || bulkBusy || !!cancelling}
            onClick={() => {setLoading(true); setPage(page - 1);}}>Anterior</button>
          <span aria-live="polite">{page * pageSize + 1} a {Math.min((page + 1) * pageSize, total)} de {total}</span>
          <button type="button" className="rounded-md border px-3 py-2 disabled:opacity-50"
            disabled={(page + 1) * pageSize >= total || bulkBusy || !!cancelling}
            onClick={() => {setLoading(true); setPage(page + 1);}}>Próxima</button>
        </nav>
      )}
      {(error || message) && (
        <p role="status" className="mt-3 text-sm text-amber-500">
          {error || message}
        </p>
      )}
      {error ? null : loading ? (
        <p className="py-8 text-sm">Carregando histórico…</p>
      ) : visibleRows.length === 0 ? (
        <div className="py-8 text-sm text-muted-foreground">
          <p>
            {mode === "queue" && !account && filter === "all"
              ? "A fila está vazia."
              : "Nenhuma publicação encontrada neste filtro."}
          </p>
          {mode === "queue" && !account && filter === "all" && (
            <button
              type="button"
              className="mt-3 font-semibold text-brand-red"
              onClick={() => onSchedule(account)}
            >
              Agendar um Reel
            </button>
          )}
        </div>
      ) : (
        <div className="mt-4 divide-y divide-border">
          {visibleRows
            .map((row) => (
            <article key={row.id} className="flex flex-wrap items-start justify-between gap-3 py-4">
              <div className="min-w-0 flex-1">
                <p className="break-words text-sm font-medium">
                  {row.reel_publish_mode === "trial" && <span className="mr-2 inline-block rounded-md bg-violet-500/10 px-2 py-1 text-xs font-semibold text-violet-500">Reel de teste</span>}
                  {row.media_assets?.original_filename ?? "Vídeo"} · @
                  {row.instagram_accounts?.username ?? "Conta"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {row.scheduled_at
                    ? new Intl.DateTimeFormat("pt-BR", {
                        timeZone: timezone,
                        dateStyle: "short",
                        timeStyle: "short",
                      }).format(new Date(row.scheduled_at))
                    : "Sem horário"}
                </p>
                {mode === "queue" && row.status === "scheduled" && row.scheduled_at && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Posição na agenda exibida · {scheduledPositions.get(row.id)}
                  </p>
                )}
                {(row.publish_retry_count ?? 0) > 0 &&
                  (row.status === "scheduled" || row.status === "processing") && (
                    <p className="mt-2 text-xs text-amber-500">
                      Limite temporário da Meta · tentativa automática {row.publish_retry_count}
                      {row.status === "scheduled"
                        ? ` em ${formatInstagramRetryTime(row.scheduled_at, timezone) ?? "horário a confirmar"}.`
                        : ". Preparando a publicação."}
                    </p>
                  )}
                {row.status === "processing" && row.last_error_code?.startsWith("limit_retry_") && (
                  <p className="mt-2 text-xs text-amber-500">A Meta limitou as consultas. A Mousefy vai conferir o processamento novamente.</p>
                )}
                {row.caption && (
                  <p className="mt-2 line-clamp-2 whitespace-pre-wrap text-xs">{row.caption}</p>
                )}
                <p className="mt-1 text-xs text-muted-foreground">
                  Referência #{row.id.slice(0, 8)}
                  {row.status === "published" && row.published_at && row.meta_media_id && (
                    <> · Publicado em {new Intl.DateTimeFormat("pt-BR", {
                      timeZone: timezone, dateStyle: "short", timeStyle: "short",
                    }).format(new Date(row.published_at))}</>
                  )}
                </p>
                {(row.status === "failed" || row.status === "needs_review") && (
                  <p className="mt-2 text-xs text-amber-500">
                    {instagramPublishFailureMessage(row.last_error_code) ??
                      drivePublishMessage(row.last_error_code) ??
                      (row.status === "failed" ? "Causa não confirmada. Confira a conexão e o arquivo." : "A publicação ficou sem confirmação.")}
                    {row.status === "needs_review" && " Confira o perfil antes de reagendar para não publicar duas vezes."}
                    {row.last_error_code && /^[a-z0-9_]{1,60}$/.test(row.last_error_code) && (
                      <span className="block break-all">Código técnico · {row.last_error_code}</span>
                    )}
                  </p>
                )}
                {row.last_error_code === "meta_limit_retries_exhausted" && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Tentativas automáticas realizadas · {row.publish_retry_count}
                  </p>
                )}
                {row.first_comment &&
                  ((row.status === "published" && row.meta_media_id) ||
                    row.status === "scheduled" ||
                    row.status === "processing") && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      {row.first_comment_status
                        ? commentLabels[row.first_comment_status]
                        : row.status === "published"
                          ? "Primeiro comentário na fila"
                          : "Primeiro comentário preparado para após a publicação"}
                    </p>
                  )}
                {row.status === "published" && row.meta_media_id && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Confirmação Instagram: {row.meta_media_id}
                  </p>
                )}
              </div>
              <span className="rounded-full bg-secondary px-3 py-1 text-xs">
                {row.last_error_code === "meta_limit_retries_exhausted"
                  ? "Falha definitiva"
                  : row.status === "scheduled" && (row.publish_retry_count ?? 0) > 0
                    ? "Reagendado"
                    : row.status === "published" && !row.meta_media_id
                      ? "Sem confirmação do Instagram"
                      : labels[row.status as Status] ?? row.status}
              </span>
              {row.status === "scheduled" && (
                <button
                  disabled={!!cancelling || bulkBusy}
                  onClick={() => void cancel(row.id)}
                  className="rounded-md border border-border px-3 py-1 text-xs disabled:opacity-50"
                >
                  {cancelling === row.id ? "Cancelando…" : "Cancelar agendamento"}
                </button>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
