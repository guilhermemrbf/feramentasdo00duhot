import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { matchesManychatKeyword } from "./manychat-rules.ts";

export const recoveryAccountId = "a8f7399a-b8d9-4852-be42-bb30b07b8ae7";
const windowMs = 24 * 60 * 60 * 1000;
const maxReels = 3;
const manualMuseMediaId = "18496451350128522";
const manualMuseCommentIds = new Set([
  "18162653233516205",
  "18114363434305941",
  "18438427594148938",
]);

export type RecentComment = {
  id: string;
  senderId: string;
  text: string;
  timestamp: string;
};

export function selectRecoveredComments(
  comments: RecentComment[],
  keywords: string[],
  ownerId: string,
  publishedAt: string,
  now: number,
  existing: { sender_id: string; external_comment_id: string | null; body: string }[],
  optedOut: Set<string>,
) {
  const matches = (body: string) =>
    keywords.some((keyword) => matchesManychatKeyword(body, keyword));
  const seenSenders = new Set(existing.filter(({ body }) => matches(body)).map((e) => e.sender_id));
  const seenIds = new Set(existing.map((e) => e.external_comment_id));
  const oldest = Math.max(now - windowMs, Date.parse(publishedAt));

  return [...comments]
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp) || a.id.localeCompare(b.id))
    .filter((comment) => {
      const posted = Date.parse(comment.timestamp);
      if (
        !(posted >= oldest && posted <= now) ||
        comment.senderId === ownerId ||
        optedOut.has(comment.senderId) ||
        seenIds.has(comment.id) ||
        seenSenders.has(comment.senderId) ||
        !matches(comment.text)
      )
        return false;
      seenSenders.add(comment.senderId);
      seenIds.add(comment.id);
      return true;
    });
}

async function recoveryConnection(db: SupabaseClient, nowIso: string) {
  const { data: connection, error: connectionError } = await db
    .from("manychat_connections")
    .select("id,workspace_id,ig_user_id,instagram_accounts!inner(username,connection_status)")
    .eq("account_id", recoveryAccountId)
    .eq("status", "connected")
    .eq("instagram_accounts.username", "guimr__")
    .eq("instagram_accounts.connection_status", "connected")
    .gt("expires_at", nowIso)
    .or("retry_at.is.null,retry_at.lte." + nowIso)
    .maybeSingle();
  if (connectionError) throw connectionError;
  return connection;
}

export async function recoverRecentComments(
  db: SupabaseClient,
  list: (connectionId: string, mediaIds: string[]) => Promise<RecentComment[][]>,
  now = Date.now(),
) {
  const nowIso = new Date(now).toISOString();
  const connection = await recoveryConnection(db, nowIso);
  if (!connection) return 0;

  const { data: posts, error: postsError } = await db
    .from("manychat_gmr_recent_reels")
    .select("id,meta_media_id,published_at")
    .eq("workspace_id", connection.workspace_id)
    .eq("instagram_account_id", recoveryAccountId)
    .eq("content_type", "reel")
    .eq("status", "published")
    .not("meta_media_id", "is", null)
    .gt("published_at", new Date(now - windowMs).toISOString())
    .lte("published_at", nowIso)
    .order("published_at", { ascending: false })
    .limit(maxReels);
  if (postsError) throw postsError;
  if (!posts?.length) return 0;

  const { data: rules, error: rulesError } = await db
    .from("manychat_rules")
    .select("scheduled_post_id,media_id,keyword")
    .eq("workspace_id", connection.workspace_id)
    .eq("connection_id", connection.id)
    .eq("active", true)
    .in(
      "media_id",
      posts.map((post) => post.meta_media_id),
    );
  if (rulesError) throw rulesError;

  const targets = posts.flatMap((post) => {
    const keywords = (rules ?? [])
      .filter(
        (rule) =>
          rule.media_id === post.meta_media_id &&
          (!rule.scheduled_post_id || rule.scheduled_post_id === post.id),
      )
      .map((rule) => rule.keyword);
    return keywords.length ? [{ ...post, keywords }] : [];
  });
  if (!targets.length) return 0;

  const pages = await list(
    connection.id,
    targets.map((target) => target.meta_media_id),
  );
  let recovered = 0;
  for (const [index, target] of targets.entries()) {
    const page = pages[index] ?? [];
    const manuallyHandled =
      target.meta_media_id === manualMuseMediaId
        ? new Set(
            page
              .filter((comment) => manualMuseCommentIds.has(comment.id))
              .map((comment) => comment.senderId),
          )
        : new Set<string>();
    const comments = page.filter((comment) => !manuallyHandled.has(comment.senderId));
    if (!comments.length) continue;
    const senderIds = [...new Set(comments.map((comment) => comment.senderId))];
    const [events, contacts] = await Promise.all([
      db
        .from("manychat_events")
        .select("sender_id,external_comment_id,body")
        .eq("workspace_id", connection.workspace_id)
        .eq("connection_id", connection.id)
        .eq("kind", "comment")
        .eq("media_id", target.meta_media_id)
        .in("sender_id", senderIds)
        .limit(1001),
      db
        .from("manychat_contacts")
        .select("sender_id")
        .eq("workspace_id", connection.workspace_id)
        .eq("connection_id", connection.id)
        .eq("opted_out", true)
        .in("sender_id", senderIds),
    ]);
    if (events.error || contacts.error) throw events.error ?? contacts.error;
    // Fail closed if the result reaches PostgREST's default row limit.
    if ((events.data?.length ?? 0) >= 1000) continue;
    const eligible = selectRecoveredComments(
      comments,
      target.keywords,
      connection.ig_user_id,
      target.published_at,
      now,
      events.data ?? [],
      new Set(contacts.data?.map((c) => c.sender_id)),
    );
    if (!eligible.length) continue;
    const { data, error } = await db
      .from("manychat_events")
      .upsert(
        eligible.map((comment) => ({
          workspace_id: connection.workspace_id,
          connection_id: connection.id,
          event_key: "recovered-comment:" + target.meta_media_id + ":" + comment.senderId,
          kind: "comment",
          sender_id: comment.senderId,
          external_comment_id: comment.id,
          media_id: target.meta_media_id,
          body: comment.text,
          occurred_at: new Date(comment.timestamp).toISOString(),
        })),
        { ignoreDuplicates: true, onConflict: "connection_id,event_key" },
      )
      .select("id");
    if (error?.code === "23505") continue; // The webhook already inserted a comment from this page.
    if (error) throw error;
    recovered += data?.length ?? 0;
  }
  return recovered;
}

export type DirectMessage = {
  id: string;
  senderId: string;
  recipientIds: string[];
  text: string;
  timestamp: string;
};

export function eligibleRecoveredReplies(
  messages: DirectMessage[],
  senderId: string,
  ownerId: string,
  waitingSince: string,
  now: number,
) {
  const threshold = Math.max(Date.parse(waitingSince), now - windowMs);
  return messages.filter((message) => {
    const sent = Date.parse(message.timestamp);
    const text = message.text.trim().normalize("NFKC").toLowerCase();
    return (
      message.senderId === senderId &&
      message.recipientIds.includes(ownerId) &&
      sent > threshold &&
      sent <= now &&
      /^(quero receber|já segui|ja segui)$|^(parar|pare|sair|stop|cancelar|descadastrar|remover)[\s\p{P}]*$/u.test(
        text,
      )
    );
  });
}

export async function recoverDirectReplies(
  db: SupabaseClient,
  list: (connectionId: string, senderId: string) => Promise<DirectMessage[]>,
  now = Date.now(),
) {
  const connection = await recoveryConnection(db, new Date(now).toISOString());
  if (!connection) return 0;
  const cutoff = new Date(now - windowMs).toISOString();
  const { data: contacts, error } = await db
    .from("manychat_contacts")
    .select("sender_id,waiting_rule,waiting_since")
    .eq("workspace_id", connection.workspace_id)
    .eq("connection_id", connection.id)
    .eq("opted_out", false)
    .gt("waiting_since", cutoff)
    .not("waiting_rule", "is", null)
    .order("waiting_since")
    .limit(25);
  if (error) throw error;
  if (!contacts?.length) return 0;
  const [source, rules] = await Promise.all([
    db
      .from("manychat_events")
      .select("sender_id,rule_id,event_key")
      .eq("workspace_id", connection.workspace_id)
      .eq("connection_id", connection.id)
      .eq("kind", "comment")
      .eq("status", "accepted")
      .gt("occurred_at", cutoff)
      .in(
        "sender_id",
        contacts.map((contact) => contact.sender_id),
      )
      .order("occurred_at", { ascending: false }),
    db
      .from("manychat_rules")
      .select("id,updated_at")
      .eq("workspace_id", connection.workspace_id)
      .eq("connection_id", connection.id)
      .eq("active", true)
      .eq("delivery_mode", "follow")
      .in("id", [...new Set(contacts.map((contact) => contact.waiting_rule))]),
  ]);
  if (source.error || rules.error) throw source.error ?? rules.error;
  const targets = contacts.filter((contact) => {
    const lastAcceptedComment = source.data?.find((event) => event.sender_id === contact.sender_id);
    return (
      lastAcceptedComment?.rule_id === contact.waiting_rule &&
      lastAcceptedComment?.event_key.startsWith("recovered-comment:") &&
      rules.data?.some(
        (rule) =>
          rule.id === contact.waiting_rule &&
          Date.parse(rule.updated_at) <= Date.parse(contact.waiting_since),
      )
    );
  });
  // Two conversations per invocation. Rotate the selection as the worker runs.
  const start = Math.floor(now / 60000) % Math.max(1, targets.length);
  const selected = [...targets.slice(start), ...targets.slice(0, start)].slice(0, 2);
  const results = await Promise.allSettled(
    selected.map(async (contact) => {
      const messages = await list(connection.id, contact.sender_id);
      return eligibleRecoveredReplies(
        messages,
        contact.sender_id,
        connection.ig_user_id,
        contact.waiting_since,
        now,
      ).map((message) => ({
        workspace_id: connection.workspace_id,
        connection_id: connection.id,
        event_key: "message:" + createHash("sha256").update(message.id).digest("hex"),
        kind: "message",
        sender_id: contact.sender_id,
        body: message.text,
        occurred_at: new Date(message.timestamp).toISOString(),
      }));
    }),
  );
  const rows = results.flatMap((result) => (result.status === "fulfilled" ? result.value : []));
  if (!rows.length && results.some((result) => result.status === "rejected"))
    throw new Error("Consulta de respostas do MiniChat indisponível.");
  if (!rows.length) return 0;
  const saved = await db
    .from("manychat_events")
    .upsert(rows, { ignoreDuplicates: true, onConflict: "connection_id,event_key" })
    .select("id");
  if (saved.error) throw saved.error;
  return saved.data?.length ?? 0;
}
