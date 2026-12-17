import { graph, sendFollow, MetaError, digest } from "./manychat-meta-core.server.ts";
import type { SupabaseClient } from "@supabase/supabase-js";
const account = "17841426967743608",
  media = "18154095022503483",
  host = "graph.facebook.com";
const buttons = ["📘 GUIA COMPLETO", "🎬 COPIE MINHA SKILL", "🎁 PROMPTS GRÁTIS"].map(
  (title, i) => ({
    title,
    url: "https://gmr-guias.pages.dev/pdf/GMR-" + ["01", "30", "09"][i] + ".pdf",
  }),
);
type Person = { id: string; username?: string };
type Item = {
  id: string;
  from?: Person;
  username?: string;
  timestamp: string;
  created_time: string;
  text?: string;
  message?: string;
};
type Page = { data: Item[] };
type Trial = {
  recipient_id: string | null;
  comment_id: string;
  phase: string;
  actor: string;
  cursor_at: string | null;
};
const iso = () => new Date().toISOString();
export function eligible(page: Page, start: string) {
  const unique = new Map<string, string>();
  for (const c of page.data) {
    if (
      c.from?.id === account ||
      (c.username ?? c.from?.username)?.toLowerCase() === "marina.caliente" ||
      !/^\d+$/.test(c.id) ||
      !(Date.parse(c.timestamp) > Date.parse(start)) ||
      c.text?.normalize("NFKC").trim().toUpperCase() !== "MUSE"
    )
      continue;
    const username = (c.username ?? c.from?.username)?.toLowerCase();
    const actor =
      username && /^[a-z0-9_.]{1,30}$/.test(username)
        ? "u" + digest(username)
        : c.from?.id && /^\d{1,32}$/.test(c.from.id)
          ? c.from.id
          : "c" + c.id;
    if (!unique.has(actor)) unique.set(actor, c.id);
  }
  return Array.from(unique, ([actor, comment_id]) => ({ actor, comment_id }));
}
export async function runTrial(db: SupabaseClient, token: string) {
  const table = "manychat_cloud_trial",
    pilot = "manychat_cloud_pilot";
  const lease = new Date(Date.now() + 55000).toISOString();
  const { data: cfg, error: err } = await db
    .from(pilot)
    .update({ lease_until: lease })
    .eq("id", "muse")
    .lte("starts", iso())
    .gt("expires", iso())
    .or("lease_until.is.null,lease_until.lt." + iso())
    .select("*")
    .maybeSingle();
  if (err) throw Error("trial_config");
  if (!cfg) return;
  const mark = async (outcome: string, after_id: string | null = null) => {
    const r = await db
      .from(pilot)
      .update({ last_check: iso(), outcome, after_id, lease_until: null })
      .eq("id", "muse")
      .eq("lease_until", lease);
    if (r.error) throw Error("trial_status");
  };
  try {
    const get = async <T>(path: string) =>
      (await graph(path, token, "GET", undefined, false, host)) as T;
    const me = await get<Person>(account + "?fields=username");
    if (me.username !== "marina.caliente") throw Error("account");
    const page = await get<Page & { paging?: { next?: string; cursors?: { after?: string } } }>(
      media +
        "/comments?fields=id,from,username,timestamp,text&limit=100" +
        (cfg.after_id ? "&after=" + encodeURIComponent(cfg.after_id) : ""),
    );
    const next =
      page.paging?.next &&
      page.data.length &&
      page.data.every((c) => Date.parse(c.timestamp) > Date.parse(cfg.starts))
        ? (page.paging.cursors?.after ?? null)
        : null;
    const rows = eligible(page, cfg.starts).map((r) => ({
      ...r,
      recipient_id: page.data.find((c) => c.id === r.comment_id)?.from?.id ?? null,
    }));
    if (rows.length) {
      const r = await db.from(table).upsert(rows, { onConflict: "actor", ignoreDuplicates: true });
      if (r.error) throw Error("trial_enqueue");
    }
    const { data, error } = await db
      .from(table)
      .select("actor,comment_id,phase,cursor_at,recipient_id")
      .in("phase", ["ready", "waiting", "following"])
      .order("last_check", { ascending: true, nullsFirst: true })
      .limit(10);
    if (error) throw Error("trial_read");
    const trials = (data ?? []) as Trial[];
    const deadline = Date.now() + 15000;
    for (const t of trials) {
      if (Date.now() >= deadline || Date.parse(cfg.expires) <= Date.now()) break;
      const save = async (phase: string, patch: Record<string, unknown>) => {
        const result = await db
          .from(table)
          .update({ ...patch, last_check: iso() })
          .eq("actor", t.actor)
          .eq("phase", phase)
          .select("actor");
        if (result.error) throw Error("trial_write");
        return !!result.data?.length;
      };
      let locked = false;
      try {
        const first = t.phase === "ready";
        let actor = t.recipient_id;
        let recipient = "",
          cursor = "";
        if (first) {
          recipient = t.comment_id;
          cursor = iso();
        } else {
          if (!actor || !t.cursor_at) continue;
          const threads = await get<{ data: { id: string; participants: { data: Person[] } }[] }>(
            account +
              "/conversations?platform=instagram&user_id=" +
              actor +
              "&fields=id,participants",
          );
          const thread = threads.data.find((x) => x.participants.data.some((p) => p.id === actor));
          if (!thread) {
            await save(t.phase, { outcome: "thread_pending" });
            continue;
          }
          const res = await get<{ messages: Page }>(
            encodeURIComponent(thread.id) +
              "?fields=messages.limit(20){id,from,message,created_time}",
          );
          const incoming = res.messages.data.filter(
            (x) =>
              x.from?.id === actor &&
              Date.parse(x.created_time) > Date.parse(t.cursor_at!) &&
              Date.now() - Date.parse(x.created_time) < 86400000,
          );
          if (
            incoming.some((x) =>
              /^(sair|stop|parar|cancelar|não quero|pausar|humano|atendente|ajuda)\b/i.test(
                x.message?.trim() ?? "",
              ),
            )
          ) {
            await save(t.phase, { phase: "stopped", outcome: "optout" });
            continue;
          }
          const m = incoming.find((x) =>
            /^(quero receber|j[aá] segui)$/i.test(x.message?.trim() ?? ""),
          );
          if (!m) {
            await save(t.phase, {});
            continue;
          }
          recipient = actor;
          cursor = m.created_time;
        }
        if ((!first && !actor) || actor === account || (actor && !/^\d+$/.test(actor))) continue;
        locked = await save(t.phase, {
          phase: "sending",
          cursor_at: cursor,
          outcome: "pending",
        });
        if (!locked) continue;
        const verify = async () =>
          Date.parse(cfg.expires) > Date.now() &&
          Date.parse(lease) > Date.now() &&
          (await save("sending", {}));
        const sent = await sendFollow(
          token,
          account,
          first
            ? {
                type: "private",
                onRecipient: (value) => {
                  actor = value;
                },
                recipient,
                text: "Skill do Muse\n\nDescubra quais Reels trazem seguidores e como medir seus resultados. Toque em Quero receber ou escreva QUERO RECEBER.",
              }
            : {
                type: "message",
                recipient,
                text: "🔐 Aqui está o guia que você pediu!\n\nConfira o guia do Muse, a skill para testes de apps e os prompts grátis. Escolha por onde começar ↓",
                buttons,
              },
          verify,
          host,
        );
        const pending = typeof sent !== "string";
        await save("sending", {
          recipient_id: actor,
          phase: first ? (actor ? "waiting" : "review") : pending ? "following" : "sent",
          cursor_at: iso(),
          outcome: first
            ? actor
              ? "opening"
              : "recipient_missing"
            : pending
              ? "pending_follow"
              : "menu",
          last_follow: first || pending ? null : true,
        });
      } catch (e) {
        await save(locked ? "sending" : t.phase, {
          phase: locked ? "review" : t.phase,
          outcome: e instanceof MetaError ? e.reason : "error",
        });
      }
    }
    await mark("ok", next);
  } catch (e) {
    await mark(e instanceof MetaError ? e.reason : "error");
    throw e;
  }
}
