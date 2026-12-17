import { createFileRoute } from "@tanstack/react-router";
import type { SupabaseClient } from "@supabase/supabase-js";
import { authorizedWorker, runManychatStep } from "@/lib/manychat-engine.server";
import { sendManychat } from "@/lib/manychat-meta.server";

export const Route = createFileRoute("/api/manychat/worker")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (
          !authorizedWorker(
            request.headers.get("authorization"),
            process.env.MANYCHAT_WORKER_SECRET,
          )
        )
          return new Response(null, { status: 401 });
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const db = supabaseAdmin as unknown as SupabaseClient;
        const { error } = await db
          .from("manychat_rules")
          .select("scheduled_post_id,delivery_mode,buttons")
          .limit(0);
        return Response.json(
          {
            appId: process.env.MANYCHAT_META_APP_ID,
            unified: !!process.env.MANYCHAT_UNIFIED_LOGIN_CONFIG_ID,
            webhook:
              !!process.env.MANYCHAT_WEBHOOK_APP_SECRET &&
              !!process.env.MANYCHAT_WEBHOOK_VERIFY_TOKEN,
            schema: !error,
            host: new URL(process.env.SUPABASE_URL!).hostname,
          },
          { headers: { "Cache-Control": "no-store" } },
        );
      },
      POST: async ({ request }) => {
        if (
          !authorizedWorker(
            request.headers.get("authorization"),
            process.env.MANYCHAT_WORKER_SECRET,
          )
        ) {
          return new Response(null, { status: 401 });
        }
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const db = supabaseAdmin as unknown as SupabaseClient;
        const rpc = async (name: string, args?: Record<string, unknown>) => {
          const { data, error } = await db.rpc(name, args);
          if (error) throw new Error("Fila indisponível.");
          return data;
        };
        const deadline = Date.now() + 12_000;
        let processed = 0;
        try {
          while (processed < 10 && Date.now() < deadline) {
            const result = await runManychatStep(rpc, sendManychat);
            if (result === "idle") break;
            processed++;
          }
          if (
            process.env.MOUSEFY_MUSE_TRIAL_TOKEN &&
            process.env.APP_BASE_URL?.replace(/\/$/, "") ===
              "https://mousefy-manychat-homologacao.vercel.app"
          ) {
            const { runTrial } = await import("@/lib/manychat-cloud-trial.server");
            await runTrial(db, process.env.MOUSEFY_MUSE_TRIAL_TOKEN.trim());
          }
          return Response.json({ processed });
        } catch {
          return Response.json({ error: "Não foi possível atualizar a fila." }, { status: 503 });
        }
      },
    },
  },
});
