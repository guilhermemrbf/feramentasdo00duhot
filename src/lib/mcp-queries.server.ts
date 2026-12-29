import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

import { schemas } from "./mcp-operations.server.ts";
import { parseReelDirectFlow } from "./reel-schedule-direct.ts";
const preview = schemas.mousefy_schedule_reel.omit({ confirmed: true, requestId: true });
const uuid = z.string().uuid();
const page = {
  offset: z.number().int().min(0).max(1000000).default(0),
  limit: z.number().int().min(1).max(25).default(10),
};
const account = { accountId: uuid, ...page };
const definitions = {
  mousefy_preview_reel: [
    "Prévia sem gravação. Confere conta, vídeo, capa e dados do Direct. Não reserva horário nem cota.",
    preview,
  ],
  mousefy_accounts: [
    "Lista perfis Instagram conectados. Use o id como accountId.",
    z.strictObject(page),
  ],
  mousefy_library: [
    "Lista arquivos da biblioteca da conta, use sharedCovers para capas compartilhadas, sem links privados.",
    z.strictObject({
      ...account,
      assetId: uuid.optional(),
      sharedCovers: z.boolean().default(false),
    }),
  ],
  mousefy_posts: [
    "Consulta Reels e Stories, legenda, capa, falhas e próximas tentativas. Use o horário retornado para mover ou cancelar.",
    z.strictObject({
      ...account,
      postId: uuid.optional(),
      kind: z.enum(["reel", "story"]).optional(),
      status: z
        .enum([
          "draft",
          "scheduled",
          "processing",
          "published",
          "failed",
          "paused",
          "cancelled",
          "needs_review",
        ])
        .optional(),
      from: z.iso.datetime({ offset: true }).optional(),
      until: z.iso.datetime({ offset: true }).optional(),
    }),
  ],
  mousefy_story_reminders: [
    "Lista lembretes de Stories com estado e horário, separados das publicações automáticas.",
    z.strictObject(account),
  ],
  mousefy_post_metrics: [
    "Consulta as medições de uma publicação, da mais recente à mais antiga.",
    z.strictObject({ ...account, postId: uuid }),
  ],
  mousefy_direct_rules: [
    "Consulta regras, palavra-chave e vínculo com a fila do Direct. Filtre por postId ou ruleId.",
    z.strictObject({ ...account, postId: uuid.optional(), ruleId: uuid.optional() }),
  ],
  mousefy_direct_events: [
    "Audita eventos do Direct sem expor conversas nem dados dos destinatários.",
    z.strictObject({ ...account, ruleId: uuid.optional() }),
  ],
  mousefy_schedule_settings: [
    "Consulta horários, intervalos e limites configurados na conta.",
    z.strictObject(account),
  ],
} as const;
export const queryTools = Object.entries(definitions).map(([name, [description, schema]]) => ({
  name,
  description,
  inputSchema: z.toJSONSchema(schema, { target: "draft-7", io: "input" }),
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
}));
const invalid = {
  ok: false,
  mensagem: "Confira os argumentos e a conta conectada no espaço autorizado.",
};
export async function runQuery(db: SupabaseClient, wid: string, name: string, args: unknown) {
  if (!Object.hasOwn(definitions, name)) return invalid;
  const parsed = definitions[name as keyof typeof definitions][1].safeParse(args);
  if (!parsed.success) return invalid;
  const { offset, limit } = "limit" in parsed.data ? parsed.data : { offset: 0, limit: 1 };
  const select = (table: string, fields: string) =>
    db.from(table).select(fields).eq("workspace_id", wid);
  const accounts = select(
    "instagram_accounts",
    "id,username,display_name,connection_status,last_verified_at",
  ).eq("connection_status", "connected");
  async function list(query: typeof accounts, sort: string, ascending = false) {
    const { data, error } = await query
      .order(sort, { ascending })
      .order("id")
      .range(offset, offset + limit);
    if (error || !data) throw Error("Consulta indisponível");
    return {
      ok: true,
      items: data.slice(0, limit),
      nextOffset: data.length > limit ? offset + limit : null,
    };
  }
  if (name === "mousefy_accounts") return list(accounts, "username", true);
  if (!("accountId" in parsed.data)) return invalid;
  const { accountId } = parsed.data;
  const found = await accounts.eq("id", accountId).maybeSingle();
  if (found.error || !found.data) return invalid;
  if (name === "mousefy_preview_reel") {
    const draft = preview.parse(args);
    if (Date.parse(draft.scheduledAt) <= Date.now()) return invalid;
    const flow = draft.direct ? parseReelDirectFlow(draft.direct) : null;
    if (flow && !flow.payload) return { ok: false, mensagem: flow.error };
    const media = () =>
      db
        .from("media_assets")
        .select("id,original_filename,mime_type,reel_account_id")
        .eq("workspace_id", wid)
        .is("archived_at", null)
        .in("status", ["uploaded", "ready"]);
    const [video, cover] = await Promise.all([
      media()
        .eq("id", draft.assetId)
        .eq("reel_account_id", accountId)
        .like("mime_type", "video/%")
        .maybeSingle(),
      media()
        .eq("id", draft.coverAssetId)
        .eq("mime_type", "image/jpeg")
        .or("reel_account_id.is.null,reel_account_id.eq." + accountId)
        .maybeSingle(),
    ]);
    if (video.error || cover.error || !video.data || !cover.data) return invalid;
    if (flow) {
      const direct = await select("manychat_connections", "id")
        .eq("account_id", accountId)
        .eq("status", "connected")
        .gt("expires_at", new Date().toISOString())
        .maybeSingle();
      if (direct.error || !direct.data)
        return { ok: false, mensagem: "Confira a autorização do Direct." };
    }
    return {
      ok: true,
      preview: true,
      saved: false,
      account: found.data,
      video: video.data.original_filename,
      cover: cover.data.original_filename,
      draft,
      notice:
        "Prévia sem reserva. Disponibilidade, cota e permissão de escrita serão verificadas ao agendar.",
    };
  }
  const filter = parsed.data as Record<string, unknown>;
  const owned = (table: string, fields: string) =>
    select(table, fields).eq("instagram_account_id", accountId);
  switch (name) {
    case "mousefy_library": {
      const q = select(
        "media_assets",
        "id,original_filename,mime_type,status,duration_seconds,width,height,import_position,created_at",
      ).is("archived_at", null);
      if ("sharedCovers" in parsed.data && parsed.data.sharedCovers)
        q.is("reel_account_id", null).eq("mime_type", "image/jpeg");
      else q.eq("reel_account_id", accountId);
      if (filter.assetId) q.eq("id", filter.assetId);
      return list(q, "original_filename", true);
    }
    case "mousefy_posts": {
      const q = owned(
        "posts",
        "id,content_type,caption,first_comment,hashtags,cover_asset_id,media_asset_id,reel_publish_mode,status,scheduled_at,timezone,published_at,attempt_count,last_error_code,next_attempt_at,permalink",
      );
      if (filter.kind) q.eq("content_type", filter.kind);
      if (filter.status) q.eq("status", filter.status);
      if (filter.postId) q.eq("id", filter.postId);
      if (filter.from) q.gte("scheduled_at", filter.from);
      if (filter.until) q.lt("scheduled_at", filter.until);
      return list(q, "scheduled_at", filter.status === "scheduled" || !!filter.from);
    }
    case "mousefy_schedule_settings":
      return list(
        owned(
          "publishing_schedules",
          "id,name,enabled,daily_limit,minimum_interval_minutes,timezone,time_slots,created_at",
        ),
        "created_at",
      );
    case "mousefy_story_reminders":
      return list(
        owned("instagram_story_reminders", "id,filename,scheduled_at,state,link_title"),
        "scheduled_at",
        true,
      );
    case "mousefy_post_metrics": {
      const post = await owned("posts", "id").eq("id", filter.postId).maybeSingle();
      if (post.error || !post.data) return invalid;
      return list(
        select(
          "post_metrics_snapshots",
          "id,captured_at,views,reach,likes,comments,saves,shares",
        ).eq("post_id", filter.postId),
        "captured_at",
      );
    }
    case "mousefy_direct_rules":
    case "mousefy_direct_events": {
      const conn = await db
        .from("manychat_connections")
        .select("id")
        .eq("workspace_id", wid)
        .eq("account_id", accountId)
        .eq("status", "connected")
        .gt("expires_at", new Date().toISOString())
        .maybeSingle();
      if (conn.error || !conn.data)
        return { ok: false, mensagem: "Confira se o Direct está autorizado nesta conta." };
      const rules = name === "mousefy_direct_rules";
      const q = (
        rules
          ? select(
              "manychat_rules",
              "id,name,keyword,media_id,scheduled_post_id,delivery_mode,active,gmr_enabled,gmr_invite,created_at",
            )
          : select("manychat_events", "id,kind,status,rule_id,occurred_at")
      ).eq("connection_id", conn.data.id);
      if (filter.ruleId) q.eq(rules ? "id" : "rule_id", filter.ruleId);
      if (filter.postId) q.eq("scheduled_post_id", filter.postId);
      return list(q, rules ? "created_at" : "occurred_at");
    }
    default:
      return invalid;
  }
}
