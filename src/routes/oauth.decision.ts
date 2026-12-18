import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/oauth/decision")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          const { consentRequest } = await import("@/lib/mcp-code-store.server");
          return await consentRequest(request);
        } catch {
          return new Response(null, { status: 400, headers: { "cache-control": "no-store" } });
        }
      },
    },
  },
});
