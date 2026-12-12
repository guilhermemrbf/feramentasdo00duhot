import { Link } from "@tanstack/react-router";
import { CalendarClock, CheckCircle2, Clock3, TriangleAlert } from "lucide-react";
import type { ConfirmedPostkitPublication } from "@/lib/postkit-dashboard-data";

export function PublicationRow({
  username,
  filename,
  kind,
  timestamp,
  timezone,
  status,
  featured,
}: {
  username?: string;
  filename?: string;
  kind: string;
  timestamp: string | null;
  timezone: string;
  status?: string;
  featured?: boolean;
}) {
  const date = timestamp ? new Date(timestamp) : null;
  const name = username ? "@" + username : filename || kind;
  const late = status === "Em atraso";
  const Icon = late ? TriangleAlert : status === "Agendado" ? CalendarClock : Clock3;
  const tone = late
    ? "bg-red-500/10 text-red-700 dark:text-red-400"
    : status === "Agendado"
      ? "bg-orange-500/10 text-orange-800 dark:text-orange-300"
      : "bg-muted text-foreground";
  return (
    <li className="flex min-w-0 items-center gap-3 py-3">
      <time
        dateTime={timestamp ?? undefined}
        title={date?.toLocaleString("pt-BR", { timeZone: timezone })}
        className="grid shrink-0 justify-items-start gap-0.5 border-r border-border pr-3 tabular-nums"
      >
        <span
          className={
            featured
              ? "font-display text-2xl font-semibold tracking-tight"
              : "text-sm font-semibold"
          }
        >
          {date
            ? date.toLocaleTimeString("pt-BR", {
                timeZone: timezone,
                hour: "2-digit",
                minute: "2-digit",
              })
            : "—"}
        </span>
        <span className="text-xs text-muted-foreground">
          {date
            ? date.toLocaleDateString("pt-BR", {
                timeZone: timezone,
                day: "2-digit",
                month: "short",
              })
            : "Sem data"}
        </span>
      </time>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold [overflow-wrap:anywhere]" title={name}>
          {name}
        </p>
        {username && filename && (
          <p className="mt-0.5 truncate text-xs text-muted-foreground" title={filename}>
            {filename}
          </p>
        )}
        {status && (
          <span
            className={`mt-1.5 inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium ${tone}`}
          >
            <Icon className="size-3.5 shrink-0" aria-hidden />
            {status}
          </span>
        )}
      </div>
      {!status && (
        <CheckCircle2
          className="size-4 shrink-0 text-emerald-700 dark:text-emerald-400"
          aria-label="Publicado"
        />
      )}
    </li>
  );
}

export function RecentInstagramPublications({
  entries,
  timezone,
  unavailable,
  loading,
}: {
  entries: ConfirmedPostkitPublication[];
  timezone: string;
  unavailable: boolean;
  loading: boolean;
}) {
  return (
    <div className="flex-1 border-t border-border bg-muted/20 px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <h4 className="text-sm font-semibold">Publicado no Instagram</h4>
        <Link
          to="/automacao-instagram"
          search={{ tab: "historico" }}
          className="inline-flex min-h-8 items-center text-xs font-medium text-muted-foreground underline-offset-4 hover:underline focus-visible:outline-2"
        >
          Ver histórico
        </Link>
      </div>
      {entries.length > 0 && (
        <>
          <p className="text-xs text-muted-foreground">Mais recentes dos últimos 7 dias</p>
          <ul className="mt-1 divide-y divide-border">
            {entries.map((entry) => (
              <PublicationRow
                key={entry.key}
                username={entry.username}
                filename={entry.filename}
                kind={entry.kind}
                timestamp={entry.publishedAt}
                timezone={timezone}
              />
            ))}
          </ul>
        </>
      )}
      {(unavailable || !entries.length) && (
        <p role="status" className="py-3 text-sm text-muted-foreground">
          {unavailable
            ? "Não foi possível carregar as confirmações recentes."
            : loading
              ? "Carregando publicações…"
              : "Nenhuma publicação confirmada nos últimos 7 dias."}
        </p>
      )}
    </div>
  );
}
