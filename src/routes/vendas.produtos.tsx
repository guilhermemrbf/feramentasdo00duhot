import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { usePlanAccess } from "@/components/access/PlatformAccessProvider";
import { Box } from "lucide-react";
import { SalesPageHeader } from "@/components/sales/SalesLayout";
import { useScaleHotOperation } from "@/components/sales/useScaleHotOperation";
import { SCALEHOT_PERIODS } from "@/lib/scalehot-period";
import { salesMoney, type SalesPeriod } from "@/lib/sales-events";

const integer = new Intl.NumberFormat("pt-BR");

export const Route = createFileRoute("/vendas/produtos")({
  head: () => ({ meta: [{ title: "Produtos · Traqueamento avançado | Mousefy" }] }),
  component: Products,
});

function Products() {
  const [period, setPeriod] = useState<Exclude<SalesPeriod, "all">>("today");
  const { canExecute } = usePlanAccess();
  const { operation, user } = useScaleHotOperation(period);
  const report = operation.data;
  return (
    <div className="scalehot-dashboard">
      <SalesPageHeader
        icon={Box}
        iconName="/vendas/produtos"
        title="Produtos"
        subtitle="Acompanhe as vendas pagas e o desempenho dos produtos no período."
      />
      <div className="scalehot-filters">
        <label>
          Período
          <select
            className="field"
            value={period}
            onChange={(event) => setPeriod(event.target.value as typeof period)}
          >
            {SCALEHOT_PERIODS.map(({ key, label }) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {report && (
        <section className="sales-panel p-5">
          <h2 className="font-semibold">Vendas pagas no período</h2>
          <dl className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-sm text-muted-foreground">Vendas aprovadas</dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums">
                {integer.format(report.approved)}
              </dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">Faturamento bruto</dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums">
                {salesMoney(report.gross_cents)}
              </dd>
            </div>
          </dl>
        </section>
      )}
      <section className="sales-panel min-w-0 p-5">
        <h2 className="font-semibold">Vendas por produto</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Todas as vendas aprovadas do período, agrupadas por produto.
        </p>
        {report?.products.length ? (
          <div className="mt-3 overflow-x-auto">
            <table className="scalehot-table">
              <thead>
                <tr>
                  <th scope="col">Produto</th>
                  <th scope="col">Vendas aprovadas</th>
                  <th scope="col">Faturamento bruto</th>
                </tr>
              </thead>
              <tbody>
                {report.products.map(({ name, sales, gross_cents }) => (
                  <tr key={name === null ? "sem-produto" : "produto:" + name}>
                    <td>{name || "Sem produto informado"}</td>
                    <td className="tabular-nums">{integer.format(sales)}</td>
                    <td className="whitespace-nowrap tabular-nums">{salesMoney(gross_cents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="scalehot-empty" role={operation.isError ? "alert" : "status"}>
            {operation.isError
              ? "Não foi possível carregar o relatório de produtos."
              : canExecute && user && operation.isPending
                ? "Carregando produtos…"
                : "Nenhuma venda aprovada no período."}
          </p>
        )}
      </section>
    </div>
  );
}
