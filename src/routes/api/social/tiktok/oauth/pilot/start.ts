import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/social/tiktok/oauth/pilot/start")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { startTikTokOAuthPilot } = await import("@/lib/tiktok-oauth-pilot-start.server");
        return startTikTokOAuthPilot(request);
      },
    },
  },
});
