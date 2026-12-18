import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/api/mcp")({
  server: {
    handlers: {
      GET: () => new Response(null, { status: 405, headers: { Allow: "POST" } }),
      POST: async ({ request }) => {
        const { handleMcp } = await import("@/lib/mcp-http.server");
        return handleMcp(request, async (grant, client, action) => {
          const { access } = await import("@/lib/mcp-code-store.server");
          return access(action, grant.sub, client, grant.wid, grant.gid);
        });
      },
    },
  },
});
