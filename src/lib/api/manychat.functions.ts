import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requirePlatformAccess } from "@/integrations/supabase/platform-middleware";
import { safeManychatLink } from "@/lib/manychat-rules";

const workspace = z.object({ workspaceId: z.string().uuid() });
const connection = workspace.extend({ connectionId: z.string().uuid() });
const ruleInput = connection.extend({
  ruleId: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(120),
  keyword: z.string().trim().min(1).max(80),
  mediaId: z
    .string()
    .regex(/^\d{1,40}$/)
    .nullable(),
  scheduledPostId: z.string().uuid().nullable().optional(),
  deliveryMode: z.enum(["legacy", "direct", "buttons", "follow"]).default("legacy"),
  deliveryText: z.string().trim().max(640).default(""),
  buttons: z
    .array(
      z.object({ title: z.string().trim().min(1).max(20), url: z.string().trim().min(1).max(900) }),
    )
    .max(3)
    .default([]),
  openingMessage: z.string().trim().min(1).max(900),
  responseUrl: z.string().trim().min(1).max(900),
});
const editRoles = ["owner", "admin", "editor"];

async function canEdit(client: SupabaseClient, workspaceId: string) {
  const { data, error } = await client.rpc("has_workspace_role", {
    target_workspace: workspaceId,
    allowed_roles: editRoles,
  });
  if (error) throw new Error("Não foi possível conferir o acesso ao espaço.");
  return data === true;
}

async function requireMember(client: SupabaseClient, workspaceId: string) {
  const { data, error } = await client.rpc("is_workspace_member", {
    target_workspace: workspaceId,
  });
  if (error || data !== true) throw new Error("Você não tem acesso a esse espaço.");
}

async function requireEditor(client: SupabaseClient, workspaceId: string) {
  if (!(await canEdit(client, workspaceId))) {
    throw new Error("Você pode consultar as regras. Peça a um gestor para fazer alterações.");
  }
}

async function serverDatabase() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as SupabaseClient;
}

const connectionColumns = "id,account_id,status,expires_at";
const ruleColumns =
  "id,connection_id,name,keyword,media_id,scheduled_post_id,delivery_mode,delivery_text,buttons,opening_message,response_url,active,gmr_enabled,gmr_invite";
const eventColumns = "id,kind,status,reason,rule_id,occurred_at";

export type ManychatConnection = {
  id: string;
  account_id: string;
  status: string;
  expires_at: string | null;
};
export type ManychatRule = {
  id: string;
  connection_id: string;
  name: string;
  keyword: string;
  media_id: string | null;
  scheduled_post_id: string | null;
  delivery_mode: "legacy" | "direct" | "buttons" | "follow";
  delivery_text: string;
  buttons: { title: string; url: string }[];
  opening_message: string;
  response_url: string;
  active: boolean;
  gmr_enabled: boolean;
  gmr_invite: boolean;
};
export type ManychatEvent = {
  id: string;
  kind: string;
  status: string;
  reason: string | null;
  rule_id: string | null;
  occurred_at: string;
};

async function requireConnection(workspaceId: string, connectionId: string, mustBeActive: boolean) {
  const db = await serverDatabase();
  const { data, error } = await db
    .from("manychat_connections")
    .select(connectionColumns)
    .eq("id", connectionId)
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (error || !data) throw new Error("Conexão indisponível neste espaço.");
  if (
    mustBeActive &&
    (data.status !== "connected" || !data.expires_at || Date.parse(data.expires_at) <= Date.now())
  ) {
    throw new Error("Reconecte a conta do Instagram antes de continuar.");
  }
  return db;
}

export const getManychatAvailability = createServerFn({ method: "GET" }).handler(() => {
  const env = process.env;
  const instagramLogin = env.MANYCHAT_INSTAGRAM_APP_ID && env.MANYCHAT_INSTAGRAM_APP_SECRET;
  const unifiedLogin = env.MANYCHAT_UNIFIED_LOGIN_CONFIG_ID && env.MANYCHAT_META_APP_ID;
  return Boolean(
    (env.MANYCHAT_UNIFIED_LOGIN_CONFIG_ID ? unifiedLogin : instagramLogin) &&
    env.MANYCHAT_WEBHOOK_APP_SECRET &&
    env.MANYCHAT_WEBHOOK_VERIFY_TOKEN &&
    env.MANYCHAT_WORKER_SECRET,
  );
});

export const getManychatWorkspace = createServerFn({ method: "GET" })
  .middleware([requirePlatformAccess])
  .validator(workspace)
  .handler(async ({ data, context }) => {
    const userDb = context.supabase as unknown as SupabaseClient;
    await requireMember(userDb, data.workspaceId);
    const db = await serverDatabase();
    const [accounts, connections, editable] = await Promise.all([
      userDb
        .from("instagram_accounts")
        .select("id,username,display_name,connection_status")
        .eq("workspace_id", data.workspaceId)
        .eq("connection_status", "connected")
        .order("username")
        .limit(1000),
      db
        .from("manychat_connections")
        .select(connectionColumns)
        .eq("workspace_id", data.workspaceId)
        .limit(1000),
      canEdit(userDb, data.workspaceId),
    ]);
    if (accounts.error || connections.error)
      throw new Error("Não foi possível abrir as contas do Mousefy Direct.");
    const connectedIds = new Set(accounts.data?.map((account) => account.id));
    return {
      accounts: (accounts.data ?? []) as {
        id: string;
        username: string;
        display_name: string | null;
        connection_status: string;
      }[],
      connections: ((connections.data ?? []) as ManychatConnection[]).filter((item) =>
        connectedIds.has(item.account_id),
      ),
      editable,
    };
  });

export const setPublicCommentReplies = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(connection.extend({ enabled: z.boolean() }))
  .handler(async ({ data, context }) => {
    await requireEditor(context.supabase as unknown as SupabaseClient, data.workspaceId);
    const db = await requireConnection(data.workspaceId, data.connectionId, data.enabled);
    const {data: target,error} = await db.from("manychat_connections").select("account_id")
      .eq("id", data.connectionId).eq("workspace_id", data.workspaceId).single();
    if (error || !target?.account_id) throw new Error("Confira a conta conectada.");
    const result = await db.from("direct_public_preferences").upsert({
      account_id: target.account_id, enabled: data.enabled, starts_at: new Date().toISOString(),
    }, {onConflict:"account_id"});
    if (result.error) throw new Error("Não foi possível atualizar as respostas públicas.");
    return {enabled:data.enabled};
  });

export const getManychatActivity = createServerFn({ method: "GET" })
  .middleware([requirePlatformAccess])
  .validator(connection)
  .handler(async ({ data, context }) => {
    await requireMember(context.supabase as unknown as SupabaseClient, data.workspaceId);
    const db = await requireConnection(data.workspaceId, data.connectionId, false);
    const {data: target} = await db.from("manychat_connections").select("account_id")
      .eq("id", data.connectionId).eq("workspace_id", data.workspaceId).maybeSingle();
    const publicReplies = target?.account_id ? await db.from("direct_public_preferences")
      .select("enabled").eq("account_id",target.account_id).maybeSingle() : null;
    const [rules, events] = await Promise.all([
      db
        .from("manychat_rules")
        .select(ruleColumns)
        .eq("workspace_id", data.workspaceId)
        .eq("connection_id", data.connectionId)
        .order("created_at", { ascending: false })
        .limit(100),
      db
        .from("manychat_events")
        .select(eventColumns)
        .eq("workspace_id", data.workspaceId)
        .eq("connection_id", data.connectionId)
        .order("occurred_at", { ascending: false })
        .limit(30),
    ]);
    if (rules.error || events.error)
      throw new Error("Não foi possível carregar regras e histórico.");
    const allowed = (await import("../gmr-access.server")).gmrRuleIds();
    return {
      publicReplies: !publicReplies || publicReplies.error ? null : publicReplies.data?.enabled === true,
      followupIds: (rules.data ?? [])
        .filter((r) => (r.media_id || r.scheduled_post_id) && allowed.includes(r.id))
        .map((r) => r.id as string),
      rules: (rules.data ?? []) as ManychatRule[],
      events: (events.data ?? []) as ManychatEvent[],
    };
  });

export const getManychatMedia = createServerFn({ method: "GET" })
  .middleware([requirePlatformAccess])
  .validator(connection)
  .handler(async ({ data, context }) => {
    await requireEditor(context.supabase as unknown as SupabaseClient, data.workspaceId);
    await requireConnection(data.workspaceId, data.connectionId, true);
    const { listManychatMedia } = await import("@/lib/manychat-meta.server");
    return listManychatMedia(data.connectionId);
  });

export const saveManychatRule = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(ruleInput)
  .handler(async ({ data, context }) => {
    await requireEditor(context.supabase as unknown as SupabaseClient, data.workspaceId);
    const db = await requireConnection(data.workspaceId, data.connectionId, true);
    const responseUrl = safeManychatLink(data.responseUrl);
    if (!responseUrl) throw new Error("Use um link HTTPS com um domínio válido.");
    const keyword = data.keyword.normalize("NFKC").trim().toLowerCase();
    if (!keyword || keyword.length > 80) throw new Error("Revise a palavra-chave.");
    const buttons = data.buttons.map(({ title, url }) => {
      const href = safeManychatLink(url);
      if (!href) throw new Error("Confira o endereço HTTPS de cada botão.");
      return { title, url: href };
    });
    if (data.scheduledPostId && data.mediaId) throw new Error("Selecione apenas uma publicação.");
    if (
      data.deliveryMode === "direct" &&
      (buttons.length
        ? data.openingMessage.length > 640 ||
          buttons[0].url !== responseUrl ||
          new Set(buttons.map((b) => b.url)).size !== buttons.length ||
          [data.openingMessage, ...buttons.map((b) => b.title + " " + b.url)].join("\n").length >
            1000
        : data.openingMessage.length + responseUrl.length >= 1000)
    )
      throw new Error("Encurte a mensagem ou o endereço do material.");
    if (
      (data.deliveryMode === "buttons" || data.deliveryMode === "follow") &&
      (!data.deliveryText ||
        buttons[0]?.url !== responseUrl ||
        new Set(buttons.map((b) => b.url)).size !== buttons.length)
    )
      throw new Error("Preencha o texto e use um destino diferente por botão.");
    const values = {
      ...(data.ruleId ? { gmr_enabled: false } : {}),
      scheduled_post_id: data.scheduledPostId ?? null,
      delivery_mode: data.deliveryMode,
      delivery_text: data.deliveryText,
      buttons: data.deliveryMode === "legacy" ? [] : buttons,
      name: data.name,
      keyword,
      media_id: data.mediaId,
      opening_message: data.openingMessage,
      response_url: responseUrl,
      updated_at: new Date().toISOString(),
    };
    const mutation = data.ruleId
      ? db
          .from("manychat_rules")
          .update(values)
          .eq("workspace_id", data.workspaceId)
          .eq("connection_id", data.connectionId)
          .eq("id", data.ruleId)
          .eq("active", false)
      : db.from("manychat_rules").insert({
          ...values,
          workspace_id: data.workspaceId,
          connection_id: data.connectionId,
          active: false,
        });
    const result = await mutation.select("id").maybeSingle();
    if (result.error || !result.data)
      throw new Error("Não foi possível salvar a regra. Pause a regra antes de editar.");
    return { id: result.data.id as string };
  });

export const setManychatRuleActive = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(connection.extend({ ruleId: z.string().uuid(), active: z.boolean() }))
  .handler(async ({ data, context }) => {
    await requireEditor(context.supabase as unknown as SupabaseClient, data.workspaceId);
    const db = await requireConnection(data.workspaceId, data.connectionId, data.active);
    if (data.active && !process.env.MANYCHAT_WORKER_SECRET) {
      throw new Error("O processamento do Mousefy Direct ainda não foi configurado.");
    }
    const result = await db
      .from("manychat_rules")
      .update({
        active: data.active,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.ruleId)
      .eq("workspace_id", data.workspaceId)
      .eq("connection_id", data.connectionId)
      .select("id")
      .maybeSingle();
    if (result.error?.code === "23505")
      throw new Error("Já existe uma regra ativa para essa palavra-chave e publicação.");
    if (result.error || !result.data) throw new Error("Não foi possível alterar essa regra.");
    return { ok: true };
  });

export const setMuseFollowup = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(
    connection.extend({ ruleId: z.string().uuid(), enabled: z.boolean(), invite: z.boolean() }),
  )
  .handler(async ({ data, context }) => {
    await requireEditor(context.supabase as unknown as SupabaseClient, data.workspaceId);
    if (data.enabled && !(await import("../gmr-access.server")).gmrRuleIds().includes(data.ruleId))
      throw new Error("Esta regra não está autorizada para acompanhamento.");
    const db = await requireConnection(data.workspaceId, data.connectionId, data.enabled);
    const result = await db
      .from("manychat_rules")
      .update({ gmr_enabled: data.enabled, gmr_invite: data.invite })
      .eq("workspace_id", data.workspaceId)
      .eq("connection_id", data.connectionId)
      .eq("id", data.ruleId)
      .or("media_id.not.is.null,scheduled_post_id.not.is.null")
      .eq("active", true)
      .in("delivery_mode", ["buttons", "follow"])
      .select("id")
      .maybeSingle();
    if (result.error || !result.data) throw new Error("Confira a conexão e a regra ativa do Reel.");
    return { ok: true };
  });
