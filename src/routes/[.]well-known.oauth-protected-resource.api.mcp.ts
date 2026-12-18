import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/.well-known/oauth-protected-resource/api/mcp")({
  server: {
    handlers: {
      GET: async () => {
        const { metadata } = await import("@/lib/mcp-http.server");
        return metadata();
      },
    },
  },
});
