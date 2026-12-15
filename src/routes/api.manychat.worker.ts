import { createFileRoute } from "@tanstack/react-router";
import type { SupabaseClient } from "@supabase/supabase-js";
import { authorizedWorker, runManychatStep } from "@/lib/manychat-engine.server";
import { sendManychat } from "@/lib/manychat-meta.server";

export const Route = createFileRoute("/api/manychat/worker")({
  server: {
    handlers: {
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
          return Response.json({ processed });
        } catch {
          return Response.json({ error: "Não foi possível atualizar a fila." }, { status: 503 });
        }
      },
    },
  },
});
