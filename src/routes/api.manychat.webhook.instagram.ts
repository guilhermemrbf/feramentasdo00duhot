import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/manychat/webhook/instagram")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { challenge } = await import("@/lib/manychat-meta-core.server");
        const answer = challenge(
          new URL(request.url).searchParams,
          process.env.MANYCHAT_WEBHOOK_VERIFY_TOKEN ?? "",
        );
        return new Response(answer, {
          status: answer ? 200 : 403,
          headers: { "Cache-Control": "no-store", "Content-Type": "text/plain" },
        });
      },
      POST: async ({ request }) => {
        const { processWebhook, publisherSecret } = await import("@/lib/manychat-meta-core.server");
        const { saveEvents } = await import("@/lib/manychat-meta.server");
        return processWebhook(
          request,
          process.env.MANYCHAT_WEBHOOK_APP_SECRET ?? "",
          saveEvents,
          publisherSecret(),
        );
      },
    },
  },
});
