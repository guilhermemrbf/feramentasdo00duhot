import { useState, type ReactNode } from "react";
import { Search } from "lucide-react";
import { recommendedGateway, paymentGateways, isSignedProvider } from "@/lib/payment-gateways";
import { SALES_PROVIDERS, type SalesConnectionProvider } from "@/lib/sales-events";

const filters = ["Todas", "Disponíveis", "Conectadas", "Em breve"];

export function PaymentCatalog({
  legacy,
  connected,
  render,
}: {
  legacy: readonly SalesConnectionProvider[];
  connected: (id: string) => boolean;
  render: (id: SalesConnectionProvider) => ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("Todas");
  const matches = (name: string) => name.toLowerCase().includes(query.trim().toLowerCase());
  const available = [...legacy]
    .filter(
      (id) =>
        filter !== "Em breve" &&
        matches(SALES_PROVIDERS[id]) &&
        (filter !== "Conectadas" || connected(id)),
    )
    .sort((a, b) => Number(b === recommendedGateway) - Number(a === recommendedGateway));
  const upcoming = paymentGateways.filter(
    (g) => (filter === "Todas" || filter === "Em breve") && matches(g.name),
  );
  return (
    <section className="mb-10 space-y-4" aria-labelledby="sales-gateways">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="sales-gateways" className="font-display text-xl font-bold">
          Gateways de pagamento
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
      {!available.length && !upcoming.length && (
        <p role="status">Nenhuma integração corresponde aos filtros.</p>
      )}
      {available.length > 0 && (
        <section aria-labelledby="available-gateways">
          <h3 id="available-gateways" className="mb-4 text-lg font-semibold">
            {filter === "Conectadas" ? "Gateways conectadas" : "Gateways disponíveis"}{" "}
            <span className="text-sm text-muted-foreground">({available.length})</span>
          </h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{available.map(render)}</div>
        </section>
      )}
      {upcoming.length > 0 && (
        <section aria-labelledby="upcoming-gateways" className="pt-4">
          <h3 id="upcoming-gateways" className="text-lg font-semibold">
            Em breve <span className="text-sm text-muted-foreground">({upcoming.length})</span>
          </h3>
          <p className="mt-1 mb-4 text-sm text-muted-foreground">
            Estas gateways ainda não recebem vendas na Mousefy.
          </p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {upcoming.map((g) => (
              <article key={g.id} className="sales-panel flex flex-col gap-2 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-semibold">{g.name}</h4>
                  <span className="rounded-full border border-border bg-muted px-2 py-1 text-xs text-muted-foreground">
                    {isSignedProvider(g.id) ? "Em validação" : "Documentação pendente"}
                  </span>
                </div>
                {g.docs && (
                  <a
                    className="w-fit text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
                    href={g.docs}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Documentação técnica
                  </a>
                )}
              </article>
            ))}
          </div>
        </section>
      )}
    </section>
  );
}
