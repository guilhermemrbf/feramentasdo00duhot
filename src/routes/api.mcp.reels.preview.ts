import { createFileRoute } from "@tanstack/react-router";
export const Route = createFileRoute("/api/mcp/reels/preview")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { previewReel } = await import("@/lib/mcp-reel-preview.server");
        return previewReel(request);
      },
    },
  },
});
