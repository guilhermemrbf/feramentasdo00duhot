import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveGmrKeyword } from "./manychat-gmr-variants.ts";

export const recoveryAccountId = "a8f7399a-b8d9-4852-be42-bb30b07b8ae7";
const windowMs = 24 * 60 * 60 * 1000;
export const secondAccountId = "c9c34359-9b7e-4fd9-8200-76a8586b7026";
const recoveryUsernames = new Map([
  [recoveryAccountId, "guimr__"],
  [secondAccountId, "iaguimr__"],
  ["cf1bbbbe-2394-4885-8661-7982441b3c40", "iaguimr_"],
]);
export const recoveryAccounts = [...recoveryUsernames.keys()];
export function rotateReels<T>(items:T[],now:number){
 if(items.length<=3)return items;
 const rest=items.slice(1);
 const offset=(Math.floor(now/15000)*2)%rest.length;
 return [items[0],rest[offset],rest[(offset+1)%rest.length]];
}
const manualMuseMediaId = "18496451350128522";
// Skip only the original manual deliveries and superseded repeats. Never block a whole profile.
const manualMuseCommentIds = new Set([
  "18162653233516205",
  "18114363434305941",
  "18438427594148938",
  "18163125478508892",
  "17967018063079515",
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
  const matches = (body: string) => resolveGmrKeyword(body, keywords) !== null;
  const seenSenders = new Set(existing.filter(({ body }) => matches(body)).map((e) => e.sender_id));
  const seenIds = new Set(existing.map((e) => e.external_comment_id));
  const published = Date.parse(publishedAt);

  return [...comments]
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp) || a.id.localeCompare(b.id))
    .filter((comment) => {
      const posted = Date.parse(comment.timestamp);
      if (
        !(posted > now - windowMs && posted >= published && posted <= now) ||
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

async function recoveryConnection(db: SupabaseClient, nowIso: string, accountId = recoveryAccountId) {
  const username = recoveryUsernames.get(accountId);
  if (!username) return null;
  const { data: connection, error: connectionError } = await db
    .from("manychat_connections")
    .select("id,workspace_id,ig_user_id,instagram_accounts!inner(username,connection_status)")
    .eq("account_id", accountId)
    .eq("status", "connected")
    .eq("instagram_accounts.username", username)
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
  clock: () => number = () => now,
  accountId = recoveryAccountId,
) {
  const nowIso = new Date(now).toISOString();
  const connection = await recoveryConnection(db, nowIso, accountId);
  if (!connection) return 0;

  const { data: optIn, error: optInError } = await db
    .from("gmr_public_reply_accounts")
    .select("account_id")
    .eq("account_id", accountId)
    .maybeSingle();
  if (!optInError && !optIn) return 0;

  const primary = optInError ? null : await db
    .from("posts")
    .select("id,meta_media_id,published_at,scheduled_rules:manychat_rules!manychat_post_space!inner(media_id)")
    .eq("workspace_id", connection.workspace_id)
    .eq("instagram_account_id", accountId)
    .eq("content_type", "reel")
    .eq("status", "published")
    .eq("scheduled_rules.connection_id", connection.id)
    .eq("scheduled_rules.active", true)
    .not("meta_media_id", "is", null)
    .lte("published_at", nowIso)
    .order("published_at", { ascending: false })
    .limit(100);
  // Older installations may expose only the original opt-in filtered view.
  // Keep the previous recovery path if direct table access or embedding fails.
  const legacy = !primary || primary.error ? await db
    .from("manychat_gmr_recent_reels")
    .select("id,meta_media_id,published_at")
    .eq("workspace_id", connection.workspace_id)
    .eq("instagram_account_id", accountId)
    .eq("content_type", "reel")
    .eq("status", "published")
    .not("meta_media_id", "is", null)
    .gt("published_at", new Date(now - windowMs).toISOString())
    .lte("published_at", nowIso)
    .order("published_at", { ascending: false })
    .limit(100) : null;
  if (legacy?.error) throw legacy.error;
  const matchingPosts = legacy ? legacy.data : primary?.data?.filter((post) =>
    post.scheduled_rules.some((rule) => rule.media_id === post.meta_media_id),
  );
  if (!matchingPosts?.length) return 0;

  const { data: rules, error: rulesError } = await db
    .from("manychat_rules")
    .select("scheduled_post_id,media_id,keyword")
    .eq("workspace_id", connection.workspace_id)
    .eq("connection_id", connection.id)
    .eq("active", true)
    .in(
      "media_id",
      matchingPosts.map((post) => post.meta_media_id),
    );
  if (rulesError) throw rulesError;

  const eligiblePosts = matchingPosts.flatMap((post) => {
    const keywords = (rules ?? [])
      .filter(
        (rule) =>
          rule.media_id === post.meta_media_id &&
          (!rule.scheduled_post_id || rule.scheduled_post_id === post.id),
      )
      .map((rule) => rule.keyword);
    return keywords.length ? [{ ...post, keywords }] : [];
  });
  const targets = rotateReels(eligiblePosts, now);
  if (!targets.length) return 0;

  const pages = await list(
    connection.id,
    targets.map((target) => target.meta_media_id),
  );
  // Include interactions received while Graph was reading, but never future events.
  const observedAt = clock();
  let recovered = 0;
  for (const [index, target] of targets.entries()) {
    const page = pages[index] ?? [];
    const comments =
      target.meta_media_id === manualMuseMediaId
        ? page.filter((comment) => !manualMuseCommentIds.has(comment.id))
        : page;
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
      observedAt,
      events.data ?? [],
      new Set(contacts.data?.map((c) => c.sender_id)),
    );
    if (!eligible.length) continue;
    const rows = eligible.map((comment) => ({
      workspace_id: connection.workspace_id,
      connection_id: connection.id,
      event_key: "recovered-comment:" + target.meta_media_id + ":" + comment.senderId,
      kind: "comment",
      sender_id: comment.senderId,
      external_comment_id: comment.id,
      media_id: target.meta_media_id,
      body: resolveGmrKeyword(comment.text, target.keywords)!,
      occurred_at: new Date(comment.timestamp).toISOString(),
    }));
    const save = (items: typeof rows) =>
      db.from("manychat_events").upsert(items, {
        ignoreDuplicates: true,
        onConflict: "connection_id,external_comment_id",
      }).select("id");
    const batch = await save(rows);
    if (batch.error?.code !== "23505") {
      if (batch.error) throw batch.error;
      recovered += batch.data?.length ?? 0;
      continue;
    }

    // A parallel recovery can reserve the same sender under a different comment ID.
    // Isolate that collision so the other qualifying comments can still enter the queue.
    for (const row of rows) {
      const single = await save([row]);
      if (single.error?.code === "23505") continue;
      if (single.error) throw single.error;
      recovered += single.data?.length ?? 0;
    }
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

type GraphMessage = {
  id?: string;
  from?: { id?: string };
  to?: { data?: { id?: string }[] };
  message?: string;
  created_time?: string;
};

type GraphPage<T> = {
  data?: T[];
  paging?: { next?: string; cursors?: { after?: string } };
};

const opaqueGraphId = /^(?!\.{1,2}$)[A-Za-z0-9_.$+=:/-]{1,512}$/;
const messageFields = "id,from,to,message,created_time";

export async function readRecoveredDirectMessages(
  read: (path: string) => Promise<unknown>,
  ownerId: string,
  senderId: string,
): Promise<DirectMessage[]> {
  if (!/^\d{1,40}$/.test(ownerId) || !/^\d{1,40}$/.test(senderId)) return [];
  const lookup = new URLSearchParams({ platform: "instagram", user_id: senderId, limit: "1" });
  const conversations = (await read(ownerId + "/conversations?" + lookup)) as GraphPage<{
    id: string;
  }>;
  const conversationId = Array.isArray(conversations?.data) && conversations.data[0]?.id;
  if (typeof conversationId !== "string" || !opaqueGraphId.test(conversationId)) return [];
  const conversation = encodeURIComponent(conversationId);

  const first = new URLSearchParams({ fields: "messages.limit(12){" + messageFields + "}" });
  const result = (await read(conversation + "?" + first)) as {
    messages?: GraphPage<GraphMessage>;
  };
  const page = result?.messages;
  if (!Array.isArray(page?.data)) return [];
  let messages = page.data.slice(0, 12);
  const cursor = page.paging?.next && page.paging.cursors?.after;
  if (typeof cursor === "string" && cursor.length <= 2048) {
    const next = new URLSearchParams({ fields: messageFields, after: cursor, limit: "8" });
    try {
      const extra = (await read(conversation + "/messages?" + next)) as GraphPage<GraphMessage>;
      if (Array.isArray(extra?.data)) messages = [...messages, ...extra.data.slice(0, 8)];
    } catch {
      // A stale cursor must not discard the first page.
    }
  }

  const ids = new Set<string>();
  const records = messages.filter((message) => {
    if (typeof message?.id !== "string" || !opaqueGraphId.test(message.id) || ids.has(message.id))
      return false;
    ids.add(message.id);
    return true;
  });
  const incomplete = records.filter((message) => !message.from || !message.to).slice(0, 4);
  const details = await Promise.allSettled(
    incomplete.map(async (message) => {
      const query = new URLSearchParams({ fields: messageFields });
      const value = (await read(encodeURIComponent(message.id!) + "?" + query)) as GraphMessage;
      return value?.id === message.id ? value : message;
    }),
  );
  for (const [index, detail] of details.entries()) {
    if (detail.status === "fulfilled") records[records.indexOf(incomplete[index])] = detail.value;
  }
  return records.flatMap((message) =>
    message.from?.id === senderId &&
    Array.isArray(message.to?.data) &&
    message.to.data.some((person) => person?.id === ownerId) &&
    typeof message.message === "string" &&
    typeof message.created_time === "string"
      ? [
          {
            id: message.id!,
            senderId,
            recipientIds: [ownerId],
            text: message.message,
            timestamp: message.created_time,
          },
        ]
      : [],
  );
}

export function eligibleRecoveredReplies(
  messages: DirectMessage[],
  senderId: string,
  ownerId: string,
  waitingSince: string,
  now: number,
) {
  const threshold = Math.max(Date.parse(waitingSince), now - windowMs);
  return messages
    .filter((message) => {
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
    })
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
}

export async function recoverDirectReplies(
  db: SupabaseClient,
  list: (connectionId: string, senderId: string) => Promise<DirectMessage[]>,
  now = Date.now(),
  clock: () => number = () => now,
  accountId = recoveryAccountId,
) {
  const connection = await recoveryConnection(db, new Date(now).toISOString(), accountId);
  if (!connection) return 0;
  const cutoff = new Date(now - windowMs).toISOString();
  const { data: contacts, error } = await db
    .from("manychat_contacts")
    .select("sender_id,waiting_rule,waiting_since,waiting_url")
    .eq("workspace_id", connection.workspace_id)
    .eq("connection_id", connection.id)
    .eq("opted_out", false)
    .gt("waiting_since", cutoff)
    .not("waiting_rule", "is", null)
    .order("waiting_since")
    .limit(25);
  if (error) throw error;
  if (!contacts?.length) return 0;
  const waitingRules = [...new Set(contacts.map((contact) => contact.waiting_rule))];
  const [source, rules] = await Promise.all([
    db
      .from("manychat_events")
      .select("sender_id,rule_id,event_key,media_id,message_id,occurred_at,response_url")
      .eq("workspace_id", connection.workspace_id)
      .eq("connection_id", connection.id)
      .eq("kind", "comment")
      .eq("status", "accepted")
      .in("rule_id", waitingRules)
      .gt("occurred_at", cutoff)
      .in(
        "sender_id",
        contacts.map((contact) => contact.sender_id),
      )
      .order("occurred_at", { ascending: false }),
    db
      .from("manychat_rules")
      .select("id,updated_at,media_id")
      .eq("workspace_id", connection.workspace_id)
      .eq("connection_id", connection.id)
      .eq("active", true)
      .eq("delivery_mode", "follow")
      .in("id", waitingRules),
  ]);
  if (source.error || rules.error) throw source.error ?? rules.error;
  if ((source.data?.length ?? 0) >= 1000) return 0;
  const targets = contacts.filter((contact) => {
    const lastAcceptedComment = source.data?.find(
      (event) => event.sender_id === contact.sender_id && event.rule_id === contact.waiting_rule,
    );
    return (
      !!lastAcceptedComment &&
      !!lastAcceptedComment.message_id?.trim() &&
      !!contact.waiting_url &&
      lastAcceptedComment.response_url === contact.waiting_url &&
      Date.parse(lastAcceptedComment.occurred_at) <= Date.parse(contact.waiting_since) &&
      (lastAcceptedComment.event_key.startsWith("comment:") ||
        lastAcceptedComment.event_key.startsWith("recovered-comment:")) &&
      rules.data?.some(
        (rule) =>
          rule.id === contact.waiting_rule &&
          !!rule.media_id &&
          rule.media_id === lastAcceptedComment.media_id &&
          Date.parse(rule.updated_at) <= Date.parse(contact.waiting_since),
      )
    );
  });
  // Two conversations per invocation. Rotate the selection as the worker runs.
  const start = Math.floor(now / 15000) % Math.max(1, targets.length);
  const selected = [...targets.slice(start), ...targets.slice(0, start)].slice(0, 2);
  const results = await Promise.allSettled(
    selected.map(async (contact) => {
      const messages = await list(connection.id, contact.sender_id);
      return eligibleRecoveredReplies(
        messages,
        contact.sender_id,
        connection.ig_user_id,
        contact.waiting_since,
        clock(),
      ).map((message) => ({
        workspace_id: connection.workspace_id,
        connection_id: connection.id,
        event_key: "message:" + createHash("sha256").update(message.id).digest("hex"),
        kind: "message",
        rule_id: contact.waiting_rule,
        sender_id: contact.sender_id,
        body: message.text,
        occurred_at: new Date(message.timestamp).toISOString(),
      }));
    }),
  );
  const rows = results.flatMap((result) => (result.status === "fulfilled" ? result.value : []));
  const failed = results.find((r) => r.status === "rejected");
  if (!rows.length && failed?.status === "rejected") throw failed.reason;
  if (!rows.length) return 0;
  const saved = await db
    .from("manychat_events")
    .upsert(rows, { ignoreDuplicates: true, onConflict: "connection_id,event_key" })
    .select("id");
  if (saved.error) throw saved.error;
  return saved.data?.length ?? 0;
}
