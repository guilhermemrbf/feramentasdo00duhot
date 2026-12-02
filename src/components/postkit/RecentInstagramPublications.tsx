import type { ConfirmedPostkitPublication } from "@/lib/postkit-dashboard-data";

export function RecentInstagramPublications({
  entries,
  timezone,
  unavailable,
  historyLink,
}: {
  entries: ConfirmedPostkitPublication[];
  timezone: string;
  unavailable: boolean;
  historyLink?: React.ReactNode;
}) {
  if (!entries.length && !unavailable) return null;
  const when = new Intl.DateTimeFormat("pt-BR", {
    timeZone: timezone,
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  return (
    <div className="border-t border-border">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
        <h4 className="text-sm font-semibold">Publicações recentes</h4>
        {historyLink}
      </div>
      {unavailable && (
        <p role="status" className="px-4 py-3 text-xs text-muted-foreground">
          Não foi possível carregar as confirmações recentes.
        </p>
      )}
      <ul className="divide-y divide-border">
        {entries.map((entry) => (
          <li key={entry.key} className="flex flex-wrap justify-between gap-x-3 gap-y-1 px-4 py-3">
            <p className="min-w-0 break-words text-sm font-medium">
              {entry.kind}
              {entry.username ? " · @" + entry.username : ""}
            </p>
            <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              Publicado no Instagram
            </p>
            <p className="w-full break-words text-xs text-muted-foreground">
              {when.format(new Date(entry.publishedAt))}
              {entry.filename ? " · " + entry.filename : ""}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
