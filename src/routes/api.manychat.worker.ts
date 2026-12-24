import { fastLane } from "@/lib/manychat-fast.server";
import { createFileRoute } from "@tanstack/react-router";
import type { SupabaseClient } from "@supabase/supabase-js";
import { authorizedWorker, runGmrStep, runManychatStep } from "@/lib/manychat-engine.server";
import {
  recoverMuseInbox, replyManychatPublic,
  listRecentManychatComments,
  listRecoveredDirectMessages,
  sendManychat,
} from "@/lib/manychat-meta.server";
import {
  recoverDirectReplies,
  recoverRecentComments,
  recoveryAccounts,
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
          const started = Date.now();
          const timings = [0,0,0];
          const timed = (i:number, fn:()=>Promise<number>) => async () => {
            try { return await fn(); } finally { timings[i]=Date.now()-started; }
          };
          const drain = async () => {
            while (processed < 10 && Date.now() < deadline) {
              const result = await runManychatStep(rpc, sendManychat);
              if (result === "idle") break;
              processed++;
            }
          };
          const outcomes = await fastLane([
            timed(0,async ()=>(await Promise.all(recoveryAccounts.map(accountId=>recoverRecentComments(db, async (connection, ids) => {
              const pages = await listRecentManychatComments(connection, ids);
              scanned += pages.reduce((n, page) => n + page.length, 0);
              return pages;
            }, Date.now(), Date.now,accountId)))).reduce((sum,n)=>sum+n,0)),
            // Keep inbox recovery on the original 15s cadence for both profiles.
            timed(1, async () => {
              if (new URL(request.url).searchParams.get("fast") === "1") return 0;
              const now = Date.now();
              const recovered = await Promise.all(
                recoveryAccounts.map((accountId) =>
                  recoverDirectReplies(db, listRecoveredDirectMessages, now, Date.now, accountId),
                ),
              );
              return recovered.reduce((sum, count) => sum + count, 0);
            }),
            timed(2,recoverMuseInbox),
            // Pick up webhook events and old retries while Graph is reading.
            async () => 1,
          ],drain);
          outcomes.pop();
          recovery = outcomes.map(o => o.status === 'fulfilled' ? o.value :
                ['expired','permissions','invalid_parameter','config','consent'].includes(o.reason?.reason)
                  ? o.reason.reason : /^P?\w{4,8}$/.test(String(o.reason?.code ?? '')) ? String(o.reason.code) : 'unavailable');
          const elapsed = Date.now()-started;
          while (allowed.length && processed<10 && Date.now()<deadline-1500) {
            const rule=await rpc("gmr_next_rule",{p_rules:allowed});
            if (!rule || await runGmrStep(rpc,sendManychat,rule)==="idle") break;
            processed++;
          }
          const publicReply = Date.now() < deadline
            ? await replyManychatPublic().catch(() => "unavailable")
            : "deferred";
          return Response.json({ processed, scanned, recovery, publicReply, timings, elapsed });
        } catch {
          return Response.json({ error: "Não foi possível atualizar a fila." }, { status: 503 });
        }
      },
    },
  },
});
