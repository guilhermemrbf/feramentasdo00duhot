import { createFileRoute } from "@tanstack/react-router";
import { PixelBackups } from "@/components/sales/PixelBackups";
import { PixelIntegrations } from "./vendas.conexoes";

export const Route = createFileRoute("/vendas/pixels")({
  head: () => ({ meta: [{ title: "Pixels · Traqueamento avançado | Mousefy" }] }),
  component: () => (
    <div className="scalehot-dashboard">
      <PixelBackups />
      <PixelIntegrations />
    </div>
  ),
});
