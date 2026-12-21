import { useRef, useState, type RefObject } from "react";
import { ChevronRight, Eye, Film, Instagram, Library, Unplug } from "lucide-react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { disconnectInstagramConnection } from "@/lib/api/instagram-connection.functions";
import type { InstagramConnectionDetailsAccount } from "./InstagramConnectionDetails";

const formatCount = new Intl.NumberFormat("pt-BR");

const connectionLabels: Record<string, string> = {
  connected: "Conectada",
  expired: "Acesso expirado",
  pending: "Aguardando autorização",
  error: "Precisa de atenção",
};

export function InstagramAccountCards({
  accounts,
  selected,
  videoCounts,
  reelStatsByAccount,
  onSelect,
  disabled = false,
  management,
  compact = false,
}: {
  accounts: InstagramConnectionDetailsAccount[];
  selected?: string;
  videoCounts?: ReadonlyMap<string, number>;
  reelStatsByAccount?: ReadonlyMap<string, { views: number | null; published: number }>;
  onSelect: (id: string) => void;
  disabled?: boolean;
  compact?: boolean;
  management?: {
    workspaceId: string;
    fallbackFocus: RefObject<HTMLButtonElement | null>;
    onDisconnected: (account: InstagramConnectionDetailsAccount) => void;
  };
}) {
  const [target, setTarget] = useState<InstagramConnectionDetailsAccount>();
  const [disconnecting, setDisconnecting] = useState(false);
  const [error, setError] = useState("");
  const returnFocus = useRef<HTMLButtonElement>(null);
  const accountButtons = useRef(new Map<string, HTMLButtonElement>());

  const disconnect = async () => {
    if (!target || !management || disconnecting) return;
    setDisconnecting(true);
    setError("");
    try {
      await disconnectInstagramConnection({
        data: { workspaceId: management.workspaceId, accountId: target.id },
      });
      returnFocus.current = null;
      setTarget(undefined);
      management.onDisconnected(target);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Não foi possível desconectar a conta.");
    } finally {
      setDisconnecting(false);
    }
  };

  return (
    <>
      <ul
        aria-label="Perfis do Instagram"
        className={compact ? "space-y-2" : "grid gap-3 sm:grid-cols-2 xl:grid-cols-3"}
      >
        {accounts.map((account) => {
          const connected = account.connection_status === "connected";
          const videos = videoCounts?.get(account.id) ?? 0;
          const stats = reelStatsByAccount?.get(account.id);
          const fields = `flex min-w-0 items-center gap-1.5 text-xs ${compact ? "" : "mt-1"}`;
          return (
            <li
              key={account.id}
              className="min-w-0 rounded-xl border border-border/80 bg-card shadow-sm hover:border-foreground/25 motion-safe:transition-colors"
            >
              <button
                ref={(node) => {
                  if (node) accountButtons.current.set(account.id, node);
                  else accountButtons.current.delete(account.id);
                }}
                type="button"
                disabled={disabled}
                aria-pressed={selected === account.id}
                aria-label={`Abrir conta @${account.username}`}
                onClick={() => onSelect(account.id)}
                className={`group flex w-full items-center gap-3 rounded-xl text-left motion-safe:transition-colors hover:bg-primary/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:opacity-50 aria-pressed:bg-primary/10 ${
                  compact ? "min-h-16 px-3 py-2 sm:px-4" : "min-h-28 p-4"
                }`}
              >
                {account.profile_picture_url ? (
                  <img
                    src={account.profile_picture_url}
                    alt=""
                    width={compact ? 32 : 44}
                    height={compact ? 32 : 44}
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    className={`shrink-0 border border-border object-cover ${compact ? "size-8 rounded-full" : "size-11 rounded-xl"}`}
                  />
                ) : (
                  <span
                    className={`grid shrink-0 place-items-center bg-primary/10 text-brand-red ${compact ? "size-8 rounded-full" : "size-11 rounded-xl"}`}
                  >
                    <Instagram className="size-5" aria-hidden />
                  </span>
                )}
                <span
                  className={
                    compact
                      ? "grid min-w-0 flex-1 grid-cols-2 items-center gap-x-2 gap-y-1 sm:grid-cols-[minmax(0,1.15fr)_repeat(4,minmax(0,1fr))] sm:gap-3"
                      : "min-w-0 flex-1"
                  }
                >
                  <strong className="block truncate text-sm" title={`@${account.username}`}>
                    @{account.username}
                  </strong>
                  <span
                    className={`${fields} ${connected ? "text-emerald-700 dark:text-emerald-300" : "text-amber-800 dark:text-amber-200"}`}
                  >
                    <span
                      className={`size-1.5 shrink-0 rounded-full ${connected ? "bg-success" : "bg-amber-500"}`}
                      aria-hidden
                    />
                    {connectionLabels[account.connection_status] ?? "Precisa de atenção"}
                  </span>
                  {(videoCounts || compact) && (
                    <span className={`${fields} tabular-nums text-muted-foreground`}>
                      <Library className="size-3.5 shrink-0 text-info" aria-hidden />
                      <span>
                        {videoCounts ? formatCount.format(videos) : "—"}{" "}
                        {videos === 1 ? "vídeo na biblioteca" : "vídeos na biblioteca"}
                      </span>
                    </span>
                  )}
                  {reelStatsByAccount && (
                    <>
                      <span className={`${fields} tabular-nums text-muted-foreground`}>
                        <Eye
                          className="size-3.5 shrink-0 text-violet-600 dark:text-violet-300"
                          aria-hidden
                        />
                        <span>
                          {stats?.views == null ? "—" : formatCount.format(stats.views)}{" "}
                          {stats?.views === 1 ? "visualização" : "visualizações"}
                        </span>
                      </span>
                      <span className={`${fields} tabular-nums text-muted-foreground`}>
                        <Film className="size-3.5 shrink-0 text-brand-red" aria-hidden />
                        <span>
                          {stats ? formatCount.format(stats.published) : "—"}{" "}
                          {stats?.published === 1 ? "Reel publicado" : "Reels publicados"}
                        </span>
                      </span>
                    </>
                  )}
                </span>
                <ChevronRight
                  className="size-4 shrink-0 text-muted-foreground group-hover:text-brand-red"
                  aria-hidden
                />
              </button>
              {management && account.connection_status !== "revoked" && (
                <div className="border-t border-border px-3 py-1">
                  <button
                    type="button"
                    aria-label={`Desconectar @${account.username}`}
                    disabled={disabled || disconnecting}
                    onClick={(event) => {
                      returnFocus.current = event.currentTarget;
                      setError("");
                      setTarget(account);
                    }}
                    className="inline-flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm font-medium text-destructive hover:bg-destructive/10 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
                  >
                    <Unplug className="size-4" aria-hidden />
                    Desconectar
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <AlertDialog
        open={!!target}
        onOpenChange={(open) => {
          if (!open && !disconnecting) setTarget(undefined);
        }}
      >
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const focusTarget =
              returnFocus.current ??
              accountButtons.current.values().next().value ??
              management?.fallbackFocus.current;
            focusTarget?.focus();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Desconectar @{target?.username}?</AlertDialogTitle>
            <AlertDialogDescription>
              Os Reels agendados e os lembretes de Stories deste perfil serão cancelados. As
              repetições serão pausadas. A biblioteca e o histórico ficam salvos. Para voltar a
              publicar depois de reconectar, faça um novo agendamento.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {error && (
            <p role="alert" className="text-sm text-red-300">
              {error}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={disconnecting}>Manter conectada</AlertDialogCancel>
            <button
              type="button"
              disabled={disconnecting}
              onClick={disconnect}
              className="min-h-10 rounded-md bg-primary px-4 py-2 font-semibold text-primary-foreground disabled:opacity-50"
            >
              {disconnecting ? "Desconectando…" : "Confirmar desconexão"}
            </button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
