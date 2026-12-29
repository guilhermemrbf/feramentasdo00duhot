import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/api/mcp")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { mcpGet } = await import("@/lib/mcp-http.server");
        return mcpGet(request);
      },
      POST: async ({ request }) => {
        const { handleMcp } = await import("@/lib/mcp-http.server");
        return handleMcp(
          request,
          async (grant, client, action) => {
            const { access } = await import("@/lib/mcp-code-store.server");
            return access(action, grant.sub, client, grant.wid, grant.gid);
          },
          process.env,
          async (wid, name, args) => {
            const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
            const { runQuery } = await import("@/lib/mcp-queries.server");
            return runQuery(supabaseAdmin, wid, name, args);
          },
        );
      },
    },
  },
});
