import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/vendas/webhook/$connection")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        if (params.connection.startsWith("p_") && params.connection.length === 38) {
          const { receiveSignedPayment } = await import("@/lib/payment-store.server");
          return receiveSignedPayment(request, params.connection.slice(2));
        }
        const { receiveSalesWebhook } = await import("@/lib/sales.server");
        return receiveSalesWebhook(request, params.connection);
      },
    },
  },
});
