import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/oauth/token")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const { exchange } = await import("@/lib/mcp-issuer.server");
          const { codeStore } = await import("@/lib/mcp-code-store.server");
          return await exchange(request, codeStore);
        } catch {
          return new Response(null, { status: 503, headers: { "cache-control": "no-store" } });
        }
      },
    },
  },
});
