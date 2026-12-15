import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  decryptInstagramToken,
  encryptInstagramToken,
  getInstagramOAuthBaseConfig,
} from "./instagram-oauth.server";
import {
  consent,
  digest,
  graph,
  id,
  MetaError,
  oauthTokens,
  profileAndSubscribe,
  sendAction,
  type Received,
} from "./manychat-meta-core.server";

const db = supabaseAdmin as unknown as SupabaseClient;
const binding = (workspace: string, account: string) => "manychat:" + workspace + ":" + account;
const expires = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();
const managers = ["owner", "admin", "editor"];
export const cookie = "manychat_consent";
export const path = "/api/manychat/oauth/callback";
function config() {
  const { appBaseUrl } = getInstagramOAuthBaseConfig();
  const {
    MANYCHAT_INSTAGRAM_APP_ID: client_id,
    MANYCHAT_INSTAGRAM_APP_SECRET: client_secret,
    MANYCHAT_WEBHOOK_APP_SECRET,
    MANYCHAT_WEBHOOK_VERIFY_TOKEN,
  } = process.env;
  if (
    !client_id ||
    !client_secret ||
    !MANYCHAT_WEBHOOK_APP_SECRET ||
    !MANYCHAT_WEBHOOK_VERIFY_TOKEN
  )
    throw new Error("Configure o app do Instagram e o webhook do ManyChat.");
  return { client_id, client_secret, redirect_uri: new URL(path, appBaseUrl).href };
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
    .select("instagram_user_id,connection_status")
    .eq("id", accountId)
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (!data) throw new Error("A conta não está neste espaço.");
  return data;
}
export async function begin(target: Target, user: string) {
  const app = config();
  const selected = await account(target, user);
  if (selected.connection_status !== "connected")
    throw new Error("Reconecte primeiro o Instagram deste espaço.");
  const state = randomBytes(32).toString("hex"),
    bind = randomBytes(32).toString("hex");
  await db.from("manychat_oauth_states").delete().eq("user_id", user).lt("expires_at", expires(0));
  const { error } = await db.from("manychat_oauth_states").insert({
    state_hash: digest(state + bind),
    workspace_id: target.workspaceId,
    account_id: target.accountId,
    user_id: user,
    expires_at: expires(600),
  });
  if (error) throw new Error("Não foi possível iniciar a conexão.");
  return { url: consent(state, app).href, bind };
}
export async function complete(params: URLSearchParams, bind?: string) {
  const nonce = z.string().regex(/^[a-f0-9]{64}$/);
  const state = nonce.parse(params.get("state"));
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
  const token = await oauthTokens(z.string().min(1).max(4096).parse(params.get("code")), config());
  const access_token_ciphertext = await encryptInstagramToken(
    token.access_token,
    binding(workspace_id, account_id),
  );
  await profileAndSubscribe(token.access_token, selected.instagram_user_id);
  const { error } = await db.from("manychat_connections").upsert(
    {
      workspace_id,
      account_id,
      ig_user_id: selected.instagram_user_id,
      status: "connected",
      access_token_ciphertext,
      expires_at: expires(token.expires_in),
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
  run: (token: string, account: string) => Promise<T>,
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
    return await run(
      await decryptInstagramToken(c.access_token_ciphertext, binding(c.workspace_id, c.account_id)),
      id.parse(c.ig_user_id),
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
    type: "private" | "message";
    recipient: string;
    text: string;
  },
  check: () => Promise<boolean>,
) {
  return withCredential(input.connectionId, (token, account) =>
    sendAction(token, account, input, check),
  );
}
export function listManychatMedia(connectionId: string) {
  return withCredential(connectionId, async (token, account) => {
    const result = await graph(
      account + "/media?fields=id,caption,media_type,media_product_type,permalink&limit=50",
      token,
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
export async function saveEvents(events: Received[]) {
  const ids = [...new Set(events.map((e) => e.account))];
  for (let i = 0; i < ids.length; i += 75) {
    const { data, error } = await db
      .from("manychat_connections")
      .select("id,workspace_id,ig_user_id")
      .in("ig_user_id", ids.slice(i, i + 75))
      .eq("status", "connected")
      .gt("expires_at", expires(0));
    if (error) throw new Error("Falha ao localizar a conta.");
    const byAccount = new Map(data.map((c) => [c.ig_user_id, c]));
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
    if (rows.length) {
      const saved = await db
        .from("manychat_events")
        .upsert(rows, { ignoreDuplicates: true, onConflict: "connection_id,event_key" });
      if (saved.error) throw new Error("Falha ao salvar os eventos.");
    }
  }
}
