import { Eye } from "lucide-react";

const count = new Intl.NumberFormat("pt-BR");

export function InstagramViewsCoverage({
  total,
  measured,
  permissionNeeded,
  onResults,
}: {
  total: number;
  measured: number;
  permissionNeeded: boolean;
  onResults?: () => void;
}) {
  if (total === 0 || measured >= total) return null;

  return (
    <aside className="flex items-start gap-3 rounded-xl border border-border bg-card p-4 sm:p-5">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-info/10 text-info">
        <Eye className="size-4" aria-hidden />
      </span>
      <div className="min-w-0 space-y-1 text-sm">
        <h3 className="font-semibold">
          {measured ? "Visualizações parciais" : "Visualizações ainda indisponíveis"}
        </h3>
        <p className="text-muted-foreground">
          {count.format(measured)} de {count.format(total)} publicações com visualizações
          registradas. A Mousefy soma apenas as contagens recebidas da Meta.
        </p>
        {permissionNeeded && (
          <p className="text-muted-foreground">
            Há contas que precisam autorizar métricas. Confira a permissão da Meta em Resultados, na
            seção Contas do Instagram.
          </p>
        )}
        {permissionNeeded &&
          (onResults ? (
            <button
              type="button"
              onClick={onResults}
              className="inline-flex min-h-9 items-center font-semibold text-info hover:underline"
            >
              Conferir autorização em Resultados
            </button>
          ) : (
            <a
              href="#instagram-results-accounts"
              className="inline-flex min-h-9 items-center font-semibold text-info hover:underline"
            >
              Ver contas do Instagram
            </a>
          ))}
      </div>
    </aside>
  );
}
