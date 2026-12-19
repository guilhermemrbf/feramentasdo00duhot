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
        const { saveEvents, sendManychat } = await import("@/lib/manychat-meta.server");
        const { saveAndProcessPublisherEvents } =
          await import("@/lib/manychat-publisher-webhook.server");
        const { recoveryAccountId } = await import("@/lib/manychat-comment-recovery.server");
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const db = supabaseAdmin as unknown as import("@supabase/supabase-js").SupabaseClient;
        const ingest = saveAndProcessPublisherEvents(
          saveEvents,
          async (accounts) => {
            const { data, error } = await db
              .from("manychat_connections")
              .select("id")
              .eq("account_id", recoveryAccountId)
              .eq("status", "connected")
              .in("ig_user_id", accounts)
              .maybeSingle();
            if (error) throw error;
            return data?.id ?? null;
          },
          async (name, args) => {
            const { data, error } = await db.rpc(name, args);
            if (error) throw error;
            return data;
          },
          sendManychat,
          () => console.warn("MiniChat: processamento imediato indisponível."),
        );
        return processWebhook(
          request,
          process.env.MANYCHAT_WEBHOOK_APP_SECRET ?? "",
          ingest,
          publisherSecret(),
        );
      },
    },
  },
});
