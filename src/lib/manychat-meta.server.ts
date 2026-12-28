import { resolveGmrKeyword } from "./manychat-gmr-variants.ts";
import { readRecoveredDirectMessages, recoveryAccountId, recoveryAccounts } from "./manychat-comment-recovery.server";
import { randomBytes, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  decryptInstagramToken,
  encryptInstagramToken,
  getInstagramOAuthBaseConfig,
  mousefyOAuthProviderState,
} from "./instagram-oauth.server";
import {
  instagramUnifiedAuthorizationUrl,
  readInstagramUnifiedGrant,
} from "./instagram-unified-login.server";
import {
  publisherAccount,
  publisherId,
  publisherConfig,
  publisherSecret,
  publisherPrefix,
  matchesProvider,
  stateSignature,
  consent,
  digest,
  graph,
  id,
  MetaError,
  oauthTokens,
  profileAndSubscribe,
  sendAction,
  sendFollow,
  subscribe,
  unifiedPermissions,
  type GraphHost,
  type Received,
} from "./manychat-meta-core.server";

const db = supabaseAdmin as unknown as SupabaseClient;
const graphHost = (): GraphHost =>
  process.env.MANYCHAT_UNIFIED_LOGIN_CONFIG_ID ? "graph.facebook.com" : "graph.instagram.com";
const binding = (workspace: string, account: string) =>
  (graphHost() === "graph.facebook.com" ? "manychat-unified:" : "manychat:") +
  workspace +
  ":" +
  account;
const expires = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();
const managers = ["owner", "admin", "editor"];
export const path = "/api/manychat/oauth/callback";
function config(publisher: boolean) {
  const { appBaseUrl, facebookGraphBaseUrl } = getInstagramOAuthBaseConfig();
  const {
    MANYCHAT_UNIFIED_LOGIN_CONFIG_ID,
    MANYCHAT_META_APP_ID,
    MANYCHAT_INSTAGRAM_APP_ID,
    MANYCHAT_INSTAGRAM_APP_SECRET,
    MANYCHAT_WEBHOOK_APP_SECRET,
    MANYCHAT_WEBHOOK_VERIFY_TOKEN,
  } = process.env;
  const configId = publisher ? publisherConfig : MANYCHAT_UNIFIED_LOGIN_CONFIG_ID;
  const client_id = publisher
    ? publisherId
    : configId
      ? MANYCHAT_META_APP_ID
      : MANYCHAT_INSTAGRAM_APP_ID;
  const client_secret = publisher
    ? publisherSecret()
    : configId
      ? MANYCHAT_WEBHOOK_APP_SECRET
      : MANYCHAT_INSTAGRAM_APP_SECRET;
  if (configId && !/^\d+$/.test(configId))
    throw new Error("Revise a configuração do Login Unificado.");
  if (
    !client_id ||
    !client_secret ||
    !MANYCHAT_WEBHOOK_APP_SECRET ||
    !MANYCHAT_WEBHOOK_VERIFY_TOKEN
  )
    throw new Error("Configure o app do Instagram e o webhook do Mousefy Direct.");
  const redirect_uri = new URL(path, appBaseUrl).href;
  return { configId, client_id, client_secret, redirect_uri, facebookGraphBaseUrl };
}
type Target = { workspaceId: string; accountId: string };
async function account({ workspaceId, accountId }: Target, user: string) {
  const { data: member } = await db
    .from("workspace_members")
    .select("role")
    .eq("workspace_id", workspaceId)
    .eq("user_id", user)
    .in("role", managers)
    .maybeSingle();
  const owner = member
    ? null
    : (
        await db
          .from("workspaces")
          .select("id")
          .eq("id", workspaceId)
          .eq("owner_id", user)
          .maybeSingle()
      ).data;
  if (!member && !owner) throw new Error("Você precisa de permissão para gerenciar esta conta.");
  const { data } = await db
    .from("instagram_accounts")
    .select("instagram_user_id,connection_status,username")
    .eq("id", accountId)
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (!data) throw new Error("A conta não está neste espaço.");
  return data;
}
export async function begin(target: Target, user: string, origin: string) {
  const selected = await account(target, user);
  if (selected.connection_status !== "connected")
    throw new Error("Reconecte primeiro o Instagram deste espaço.");
  const app = config(publisherAccount(selected.username));
  const nonce = randomBytes(32).toString("hex"),
    bind = randomBytes(32).toString("hex");
  const state =
    nonce +
    "." +
    stateSignature(
      app.client_secret,
      nonce,
      bind,
      target.workspaceId,
      target.accountId,
      selected.instagram_user_id,
      app.client_id,
      app.configId,
    );
  await db.from("manychat_oauth_states").delete().eq("user_id", user).lt("expires_at", expires(0));
  const { error } = await db.from("manychat_oauth_states").insert({
    state_hash: digest(state + bind),
    workspace_id: target.workspaceId,
    account_id: target.accountId,
    user_id: user,
    expires_at: expires(600),
  });
  if (error) throw new Error("Não foi possível iniciar a conexão.");
  const providerState = await mousefyOAuthProviderState("direct", origin, state);
  const url = app.configId
    ? instagramUnifiedAuthorizationUrl(
        providerState,
        { appId: app.client_id, callbackUrl: app.redirect_uri },
        app.configId,
      )
    : consent(providerState, { client_id: app.client_id, redirect_uri: app.redirect_uri }).href;
  return { url, bind };
}
export async function complete(params: URLSearchParams, bind?: string) {
  const nonce = z.string().regex(/^[a-f0-9]{64}$/);
  const state = z
    .string()
    .regex(/^[a-f0-9]{64}\.[a-f0-9]{64}$/)
    .parse(params.get("state"));
  const { data: ticket } = await db
    .from("manychat_oauth_states")
    .delete()
    .eq("state_hash", digest(state + nonce.parse(bind)))
    .gt("expires_at", expires(0))
    .select("workspace_id,account_id,user_id")
    .single();
  if (!ticket) return "failed";
  if (params.has("error")) return "denied";
  const { workspace_id, account_id, user_id } = ticket;
  const approval = await db.rpc("platform_approved_user", { p_user: user_id });
  if (approval.error || approval.data !== true) return "failed";
  const selected = await account({ workspaceId: workspace_id, accountId: account_id }, user_id);
  if (selected.connection_status !== "connected") return "failed";
  const code = z.string().min(1).max(4096).parse(params.get("code"));
  const publisher = publisherAccount(selected.username);
  const app = config(publisher);
  const [random, signature] = state.split(".");
  const expected = stateSignature(
    app.client_secret,
    random,
    nonce.parse(bind),
    workspace_id,
    account_id,
    selected.instagram_user_id,
    app.client_id,
    app.configId,
  );
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return "failed";
  let accessToken: string;
  let expiresAt: string;
  if (app.configId) {
    const grant = await readInstagramUnifiedGrant(
      code,
      {
        appId: app.client_id,
        appSecret: app.client_secret,
        callbackUrl: app.redirect_uri,
        facebookGraphBaseUrl: app.facebookGraphBaseUrl,
      },
      app.configId,
      unifiedPermissions,
    );
    if (
      !grant.accounts.some(
        ({ id, username }) =>
          id === selected.instagram_user_id && publisherAccount(username) === publisher,
      )
    )
      return "failed";
    accessToken = grant.token;
    // Require periodic reauthorization even when Meta returns a grant without an expiry.
    expiresAt = grant.expiry ?? expires(60 * 86400);
    await subscribe(accessToken, selected.instagram_user_id, "graph.facebook.com");
  } else {
    const token = await oauthTokens(code, {
      client_id: app.client_id,
      client_secret: app.client_secret,
      redirect_uri: app.redirect_uri,
    });
    accessToken = token.access_token;
    expiresAt = expires(token.expires_in);
    await profileAndSubscribe(accessToken, selected.instagram_user_id);
  }
  const access_token_ciphertext = await encryptInstagramToken(
    accessToken,
    publisher
      ? publisherPrefix + binding(workspace_id, account_id)
      : binding(workspace_id, account_id),
  );
  const { error } = await db.from("manychat_connections").upsert(
    {
      workspace_id,
      account_id,
      ig_user_id: selected.instagram_user_id,
      status: "connected",
      access_token_ciphertext: publisher
        ? publisherPrefix + access_token_ciphertext
        : access_token_ciphertext,
      expires_at: expiresAt,
      updated_at: expires(0),
    },
    { onConflict: "workspace_id,account_id" },
  );
  return error ? "failed" : "connected";
}
export async function disconnect(target: Target, user: string) {
  await account(target, user);
  const { error } = await db
    .from("manychat_connections")
    .update({
      status: "disconnected",
      access_token_ciphertext: null,
      expires_at: null,
      updated_at: expires(0),
    })
    .eq("workspace_id", target.workspaceId)
    .eq("account_id", target.accountId)
    .select("id")
    .single();
  if (error) throw new Error("Não foi possível desconectar esta conta.");
  return { ok: true };
}
async function withCredential<T>(
  connectionId: string,
  run: (token: string, account: string, host: GraphHost, scope: { workspace_id: string; account_id: string }) => Promise<T>,
) {
  const { data: c, error } = await db
    .from("manychat_connections")
    .select("workspace_id,account_id,ig_user_id,access_token_ciphertext,expires_at")
    .eq("id", connectionId)
    .eq("status", "connected")
    .maybeSingle();
  if (error) throw new MetaError("Não foi possível consultar a conexão.", "retry");
  if (!c?.access_token_ciphertext) throw new MetaError("Conta desconectada.");
  try {
    if (!c.expires_at || Date.parse(c.expires_at) <= Date.now())
      throw new MetaError("Reconecte o Instagram.", "permanent", "expired");
    const publisher = matchesProvider(c.access_token_ciphertext, true);
    const prefix = publisher ? publisherPrefix : "";
    return await run(
      await decryptInstagramToken(
        c.access_token_ciphertext.slice(prefix.length),
        prefix + binding(c.workspace_id, c.account_id),
      ),
      id.parse(c.ig_user_id),
      publisher ? "graph.facebook.com" : graphHost(),
      { workspace_id: c.workspace_id, account_id: c.account_id },
    );
  } catch (e) {
    if (e instanceof MetaError && e.reason === "expired")
      await db
        .from("manychat_connections")
        .update({ status: "expired", access_token_ciphertext: null, updated_at: expires(0) })
        .eq("id", connectionId)
        .eq("expires_at", c.expires_at);
    throw e;
  }
}
export function sendManychat(
  input: {
    connectionId: string;
    follow?: boolean;
    directOpen?: boolean;
    buttons?: { title: string; url: string }[];
    type: "private" | "message";
    recipient: string;
    text: string;
  },
  check: () => Promise<boolean>,
) {
  return withCredential(input.connectionId, async (token, account, host) =>
    input.directOpen && input.type === "message" && input.follow
      ? sendAction(token, account, {type:"message",recipient:input.recipient,text:input.text,prompt:"want"},check,host)
          .then(pending=>({pending}))
      : input.follow
      ? sendFollow(token, account, input, check, host)
      : sendAction(token, account, input, check, host),
  );
}

export function listRecoveredDirectMessages(connectionId: string, senderId: string) {
  return withCredential(connectionId, (token, account, host) =>
    readRecoveredDirectMessages(
      (path) => graph(path, token, "GET", undefined, false, host),
      account,
      senderId,
    ),
  );
}

export function listManychatMedia(connectionId: string) {
  return withCredential(connectionId, async (token, account, host) => {
    const result = await graph(
      account + "/media?fields=id,caption,media_type,media_product_type,permalink&limit=50",
      token,
      "GET",
      undefined,
      false,
      host,
    );
    return z
      .object({
        data: z.array(
          z.object({
            id,
            caption: z.string().optional(),
            media_type: z.string(),
            media_product_type: z.string(),
            permalink: z.string().url().startsWith("https://").optional(),
          }),
        ),
      })
      .parse(result)
      .data.filter((m) => ["FEED", "REELS"].includes(m.media_product_type));
  });
}
export function listRecentManychatComments(connectionId: string, mediaIds: string[]) {
  const schema = z.object({
    data: z
      .array(
        z.object({
          id,
          from: z.object({ id }).nullish(),
          text: z.string().nullish(),
          timestamp: z.string().nullish(),
        }),
      )
      .max(100),
  });
  return withCredential(connectionId, async (token, account, host) =>
    Promise.all(
      mediaIds.slice(0, 3).map(async (mediaId) => {
        const result = await graph(
          id.parse(mediaId) + "/comments?fields=id,from,text,timestamp&limit=100",
          token,
          "GET",
          undefined,
          false,
          host,
        );
        return schema.parse(result).data.flatMap((entry) =>
          entry.from && entry.from.id !== account && entry.text && entry.timestamp
            ? [
                {
                  id: entry.id,
                  senderId: entry.from.id,
                  text: entry.text,
                  timestamp: entry.timestamp,
                },
              ]
            : [],
        );
      }),
    ),
  );
}

export async function saveEvents(events: Received[], publisher: boolean) {
  const ids = [...new Set(events.map((e) => e.account))];
  for (let i = 0; i < ids.length; i += 75) {
    const { data, error } = await db
      .from("manychat_connections")
      .select("id,workspace_id,account_id,ig_user_id,access_token_ciphertext")
      .in("ig_user_id", ids.slice(i, i + 75))
      .eq("status", "connected")
      .gt("expires_at", expires(0));
    if (error) throw new Error("Falha ao localizar a conta.");
    const byAccount = new Map(
      data
        .filter((c) => matchesProvider(c.access_token_ciphertext, publisher))
        .map((c) => [c.ig_user_id, c]),
    );
    const rows = events.flatMap((e) => {
      const c = byAccount.get(e.account);
      return c
        ? [
            {
              workspace_id: c.workspace_id,
              connection_id: c.id,
              event_key: e.key,
              kind: e.kind,
              sender_id: e.sender,
              external_comment_id: e.commentId ?? null,
              media_id: e.mediaId ?? null,
              body: e.text,
              occurred_at: e.occurredAt,
            },
          ]
        : [];
    });
    const comments = rows.filter((row) => row.kind === "comment");
    for (const connection of byAccount.values()) {
      if (!recoveryAccounts.includes(connection.account_id)) continue;
      const relevant = comments.filter((c) => c.connection_id === connection.id && c.media_id);
      if (!relevant.length) continue;
      const { data: rules, error: ruleError } = await db
        .from("manychat_rules")
        .select("media_id,keyword")
        .eq("connection_id", connection.id)
        .eq("workspace_id", connection.workspace_id)
        .eq("active", true)
        .in("media_id", [...new Set(relevant.map((c) => c.media_id!))]);
      if (ruleError) throw new Error("Falha ao consultar palavras do Reel.");
      for (const row of relevant) {
        const keys = (rules ?? []).filter((r) => r.media_id === row.media_id).map((r) => r.keyword);
        row.body = resolveGmrKeyword(row.body, keys) ?? row.body;
      }
    }
    const messages = rows.filter((row) => row.kind === "message");
    for (const [batch, onConflict] of [
      [comments, "connection_id,external_comment_id"],
      [messages, "connection_id,event_key"],
    ] as const) {
      if (!batch.length) continue;
      const saved = await db
        .from("manychat_events")
        .upsert(batch, { ignoreDuplicates: true, onConflict });
      if (saved.error) throw new Error("Falha ao salvar os eventos.");
    }
  }
}

import { pollMuseInbox } from "./manychat-muse-inbox.server";

export async function recoverMuseInbox() {
  const {data: config,error} = await db.from("muse_entry_config")
    .select("connection_id,starts_at").eq("connection_id","bd7ce4c5-c390-43bb-be0a-16fa04f411dc").maybeSingle();
  if(error) throw error;
  if(!config) return 0;
  const now=Date.now();
  return withCredential(config.connection_id,async(token,owner,host)=>{
    const incoming=await pollMuseInbox(path=>graph(path,token,"GET",undefined,false,host),
      owner,Math.max(Date.parse(config.starts_at),now-15*60000),now,Date.now);
    if(!incoming.length) return 0;
    const {data:connection,error:err}=await db.from("manychat_connections").select("workspace_id")
      .eq("id",config.connection_id).eq("account_id",recoveryAccountId).eq("status","connected").single();
    if(err||!connection) throw new Error("Conexão MUSE indisponível");
    const {data,error:saveError}=await db.from("manychat_events").upsert(incoming.map(m=>({
      workspace_id:connection.workspace_id,connection_id:config.connection_id,event_key:"message:"+digest(m.id),
      kind:"message",sender_id:m.senderId,body:m.text.trim().normalize("NFKC"),occurred_at:m.timestamp,
    })),{onConflict:"connection_id,event_key",ignoreDuplicates:true}).select("id");
    if(saveError) throw saveError;
    return data?.length??0;
  });
}

const confirmedDirectReply =
  "Te mandei no Direct! 😊 Se não aparecer, confere em Solicitações e em Solicitações ocultas.";

export async function replyManychatPublic() {
  const { data: confirmed, error: claimError } = await db.rpc("gmr_public_claim");
  if (claimError) throw claimError;
  if (confirmed) {
    return sendPublicReply(
      confirmed,
      confirmed.dmAccepted === false
        ? "Não consegui te enviar a mensagem. Me manda " + confirmed.keyword.toLocaleUpperCase("pt-BR") + " pelo Direct, por favor. 😊"
        : confirmedDirectReply,
      (accountId) => accountId === confirmed.account,
    );
  }

  const { data: job, error } = await db.rpc("muse_public_claim");
  if (error) throw error;
  if (!job) return "idle";
  return sendPublicReply(
    job,
    confirmedDirectReply,
    (accountId) => accountId === recoveryAccountId && job.connection === "bd7ce4c5-c390-43bb-be0a-16fa04f411dc",
  );
}

async function sendPublicReply(
  job: { id: string; connection: string; comment: string; auditSender?: string },
  text: string,
  accountAllowed: (id: string) => boolean,
) {
  let reply: string | null = null;
  let result = "uncertain";
  try {
    reply = await withCredential(job.connection, async (token, account, host, scope) => {
      if (!accountAllowed(scope.account_id)) throw new Error("Conta inválida");
      if (job.auditSender) {
        const read = (path: string) => graph(path, token, "GET", undefined, false, host);
        const empty = z.object({data:z.array(z.unknown()).length(0),paging:z.object({next:z.unknown().optional()}).optional()});
        const inbox = await read(account + "/conversations?platform=instagram&limit=10&user_id=" + id.parse(job.auditSender));
        const page = z.object({data:z.array(z.object({id:z.string().min(1)})),paging:z.object({next:z.unknown().optional()}).optional()});
        const threads = page.parse(inbox);
        if(threads.paging?.next || threads.data.length>1) throw new Error("Consulta parcial");
        if (threads.data.length) {
          const thread = threads.data[0].id;
          if(!/^[a-zA-Z0-9_+=:/.$-]{3,512}$/.test(thread)) throw new Error("Identificador inválido");
          const history = z.object({messages:z.object({data:z.array(z.object({
            from:z.object({id:z.string()}),created_time:z.string(),message:z.string().optional()
          }))})}).parse(await read(encodeURIComponent(thread)+"?fields=messages.limit(25){from,created_time,message}"));
          const {data:event,error:lookup}=await db.from("manychat_events").select("occurred_at").eq("id",job.id).single();
          if(lookup || !event || !Number.isFinite(Date.parse(event.occurred_at))) throw new Error("Evento inválido");
          const msgs=history.messages.data;
          if(!msgs.length || msgs.some(m=>!Number.isFinite(Date.parse(m.created_time)) || (m.from.id!==account && m.from.id!==job.auditSender))) throw new Error("Histórico incompleto");
          const recent=msgs.filter(m=>Date.parse(m.created_time)>=Date.parse(event.occurred_at)-60000);
          const outgoing=recent.filter(m=>m.from.id===account);
          if(recent.length) {
            console.warn("Direct audit",job.id.slice(0,8),outgoing.some(m=>/aqui est[aá] o guia|guia completo/i.test(m.message??""))?"guide":outgoing.length?"outgoing":"incoming");
            throw new Error("Conversa ativa");
          }
        }
        const replies = await read(id.parse(job.comment) + "/replies?fields=id&limit=50");
        const replyPage = empty.safeParse(replies); if (!replyPage.success || replyPage.data.paging?.next) {
          console.warn("Direct audit",job.id.slice(0,8),"existing replies or incomplete page");
          throw new Error("Revisão das respostas necessária");
        }
        const {data,error}=await db.from("manychat_events").select("id").eq("connection_id",job.connection)
          .eq("sender_id",job.auditSender).neq("id",job.id).limit(1);
        if(error || !data || data.length) throw new Error("Nova interação");
      }
      return sendAction(token, account, { type: "public", recipient: job.comment, text }, undefined, host);
    });
    result = "accepted";
  } catch (error) {
    if(job.auditSender) console.warn("Direct audit status",job.id.slice(0,8),error instanceof MetaError ? error.kind : error instanceof z.ZodError ? "schema" : "blocked");
    if (error instanceof MetaError && error.kind === "permanent") result = "failed";
  }
  const saved = await db.from("muse_public_replies")
    .update({ result, reply_id: reply })
    .eq("event_id", job.id);
  if (saved.error) throw saved.error;
  return result;
}
