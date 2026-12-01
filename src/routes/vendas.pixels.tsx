import { createFileRoute } from "@tanstack/react-router";
import { PixelBackups } from "@/components/sales/PixelBackups";

export const Route = createFileRoute("/vendas/pixels")({
  head: () => ({ meta: [{ title: "Pixels · Traqueamento avançado | Mousefy" }] }),
  component: () => (
    <div className="scalehot-dashboard">
      <PixelBackups />
    </div>
  ),
});
