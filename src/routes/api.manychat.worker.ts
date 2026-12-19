import { createFileRoute } from "@tanstack/react-router";
import type { SupabaseClient } from "@supabase/supabase-js";
import { authorizedWorker, runGmrStep, runManychatStep } from "@/lib/manychat-engine.server";
import {
  recoverMuseInbox, replyMusePublic,
  listRecentManychatComments,
  listRecoveredDirectMessages,
  sendManychat,
} from "@/lib/manychat-meta.server";
import {
  recoverDirectReplies,
  recoverRecentComments,
} from "@/lib/manychat-comment-recovery.server";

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
        const allowed = (await import("../lib/gmr-access.server")).gmrRuleIds();
        let processed = 0;
        let scanned = 0;
        let recovery: (number | string)[] = [];
        try {
          while (processed < 10 && Date.now() < deadline) {
            let result = await runManychatStep(rpc, sendManychat);
            if (result === "idle" && allowed.length) {
              const rule = await rpc("gmr_next_rule", { p_rules: allowed });
              if (rule) result = await runGmrStep(rpc, sendManychat, rule);
            }
            if (result === "idle") break;
            processed++;
          }
          if (Date.now() < deadline - 9_000) {
            try {
              const outcomes = await Promise.allSettled([
                recoverRecentComments(db, async (connection, ids) => {
                  const pages = await listRecentManychatComments(connection, ids);
                  scanned = pages.reduce((n, page) => n + page.length, 0);
                  return pages;
                }),
                recoverDirectReplies(db, listRecoveredDirectMessages),
                recoverMuseInbox(),
              ]);
              recovery = outcomes.map(o => o.status === 'fulfilled' ? o.value :
                ['expired','permissions','invalid_parameter','config','consent'].includes(o.reason?.reason)
                  ? o.reason.reason : /^P?\w{4,8}$/.test(String(o.reason?.code ?? '')) ? String(o.reason.code) : 'unavailable');
              if (outcomes.some((result) => result.status === "rejected"))
                console.warn("MiniChat: recuperação parcial indisponível.");
            } catch {
              // Recovery is best effort. Existing queue processing keeps its normal result.
              console.warn("MiniChat: recuperação de comentários indisponível.");
            }
          }
          // Drain fresh requests in this invocation. The normal claim RPC still
          // owns leases, opt-outs, the follow check and final deduplication.
          if (recovery.some(count => typeof count === "number" && count > 0)) {
            while (processed < 10 && Date.now() < deadline - 1000) {
              const result = await runManychatStep(rpc, sendManychat);
              if (result === "idle") break;
              processed++;
            }
          }
          const publicReply = Date.now() < deadline ? await replyMusePublic().catch(()=>"unavailable") : "deferred";
          return Response.json({ processed, scanned, recovery, publicReply });
        } catch {
          return Response.json({ error: "Não foi possível atualizar a fila." }, { status: 503 });
        }
      },
    },
  },
});
