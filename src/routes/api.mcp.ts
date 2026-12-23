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
        return handleMcp(request, async (grant, client, action) => {
          const { access } = await import("@/lib/mcp-code-store.server");
          if (action !== "preview") return access(action, grant.sub, client, grant.wid, grant.gid);
          if (grant.wid !== "038fa362-32c9-411c-8ba6-d34812bfb951") return null;
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { proposal } = await import("@/lib/mcp-reel-preview.server");
          const account = "a8f7399a-b8d9-4852-be42-bb30b07b8ae7";
          const { data, error } = await supabaseAdmin
            .from("media_assets")
            .select("original_filename")
            .eq("id", "884c3967-c5ac-412e-a184-536e2608f485")
            .eq("workspace_id", grant.wid)
            .eq("reel_account_id", account)
            .is("archived_at", null)
            .like("storage_path", "drive/%")
            .maybeSingle();
          if (error || !data || !/^Reel 0?2\.mp4$/i.test(data.original_filename)) return null;
          return proposal(data.original_filename);
        });
      },
    },
  },
});
