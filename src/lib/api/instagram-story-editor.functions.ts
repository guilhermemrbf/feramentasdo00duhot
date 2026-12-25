import { instagramQueueQuotaMessage } from "@/lib/instagram-queue-capacity";
import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requirePlatformAccess } from "@/integrations/supabase/platform-middleware";
import type { PostkitDatabase } from "@/lib/postkit-database";
import { prepareStoryEditorItem, storyBatchLimit } from "@/lib/instagram-story-layout";

const scopeInput = z.object({ workspaceId: z.string().uuid(), accountId: z.string().uuid() });
const mediaMime = z.enum(["image/jpeg", "image/png", "video/mp4", "video/quicktime"]);
const sticker = z.object({
  value: z.string().max(2048),
  title: z.string().max(60).optional(),
  x: z.number().finite(),
  y: z.number().finite(),
});
const item = z.object({
  assetId: z.string().uuid(),
  scheduledAt: z.string().datetime({ offset: true }),
  stickers: z.object({
    link: sticker.optional(),
    mention: sticker.optional(),
    hashtag: sticker.optional(),
    text: sticker.optional(),
  }),
  audience: z.enum(["story", "close_friends"]),
});
type Scope = z.infer<typeof scopeInput>;
export type DriveStoryMedia = {
  assetId: string;
  filename: string;
  mime: z.infer<typeof mediaMime>;
  size: number;
  available: boolean;
};

async function authorizeStoryScope(db: SupabaseClient, scope: Scope) {
  const { data: allowed, error } = await db.rpc("has_workspace_role", {
    target_workspace: scope.workspaceId,
    allowed_roles: ["owner", "admin", "editor"],
  });
  if (error || !allowed) throw new Error("Seu acesso não permite editar esta biblioteca.");
  const { data: account, error: accountError } = await db
    .from("instagram_accounts")
    .select("id")
    .eq("id", scope.accountId)
    .eq("workspace_id", scope.workspaceId)
    .eq("connection_status", "connected")
    .maybeSingle();
  if (accountError || !account) throw new Error("Reconecte a conta do Instagram.");
}
async function editorDb() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as SupabaseClient<PostkitDatabase>;
}
async function getSource(db: SupabaseClient<PostkitDatabase>, scope: Scope) {
  const { data, error } = await db
    .from("instagram_drive_sources")
    .select("folder_id,library_folder_id")
    .eq("workspace_id", scope.workspaceId)
    .eq("account_id", scope.accountId)
    .eq("content_kind", "story")
    .maybeSingle();
  if (error) throw new Error("Não foi possível abrir a pasta.");
  return data;
}

export const listDriveStoryEditor = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(scopeInput)
  .handler(async ({ data, context }): Promise<DriveStoryMedia[]> => {
    await authorizeStoryScope(context.supabase as unknown as SupabaseClient, data);
    const db = await editorDb();
    const source = await getSource(db, data);
    if (!source) return [];
    const [assets, used] = await Promise.all([
      db
        .from("media_assets")
        .select("id,original_filename,mime_type,size_bytes")
        .eq("workspace_id", data.workspaceId)
        .eq("reel_account_id", data.accountId)
        .eq("import_batch_id", source.library_folder_id)
        .like("storage_path", "drive/story/%")
        .is("archived_at", null)
        .in("status", ["ready", "uploaded"])
        .order("import_position")
        .range(0, 999),
      db.rpc("used_drive_story_assets", {
        p_workspace: data.workspaceId,
        p_account: data.accountId,
      }),
    ]);
    if (assets.error || used.error) throw new Error("Não foi possível listar os Stories do Drive.");
    const { currentStoryFileIds } = await import("./instagram-story-library.server");
    const current = await currentStoryFileIds(
      db,
      data,
      source.folder_id,
      assets.data.map((asset) => asset.id),
    );
    const unavailable = new Set(used.data);
    return assets.data.flatMap((a) => {
      const parsed = mediaMime.safeParse(a.mime_type);
      return current.has(a.id) && parsed.success
        ? [
            {
              assetId: a.id,
              filename: a.original_filename,
              mime: parsed.data,
              size: a.size_bytes,
              available: !unavailable.has(a.id),
            },
          ]
        : [];
    });
  });

export const previewDriveStoryEditor = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(scopeInput.extend({ assetId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    await authorizeStoryScope(context.supabase as unknown as SupabaseClient, data);
    const db = await editorDb();
    const source = await getSource(db, data);
    if (!source) throw new Error("Conecte a pasta de Stories.");
    const [file, asset] = await Promise.all([
      db
        .from("instagram_drive_files")
        .select("folder_id,file_id,revision,checksum,size_bytes")
        .eq("media_asset_id", data.assetId)
        .eq("workspace_id", data.workspaceId)
        .eq("account_id", data.accountId)
        .eq("content_kind", "story")
        .eq("folder_id", source.folder_id)
        .maybeSingle(),
      db
        .from("media_assets")
        .select("mime_type")
        .eq("id", data.assetId)
        .eq("workspace_id", data.workspaceId)
        .eq("reel_account_id", data.accountId)
        .like("storage_path", "drive/story/%")
        .is("archived_at", null)
        .in("status", ["ready", "uploaded"])
        .maybeSingle(),
    ]);
    const mime = mediaMime.safeParse(asset.data?.mime_type);
    if (file.error || asset.error || !file.data || !mime.success)
      throw new Error("A mídia não está mais na pasta vinculada.");
    const { stageDriveStoryPreview } = await import("@/lib/instagram-drive-publishing.server");
    return stageDriveStoryPreview(db, data, file.data, mime.data);
  });

export const scheduleDriveStoryEditor = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(
    scopeInput.extend({
      programId: z.string().uuid(),
      items: z.array(item).min(1).max(storyBatchLimit),
      forceAssisted: z.boolean().default(false),
    }),
  )
  .handler(async ({ data, context }) => {
    await authorizeStoryScope(context.supabase as unknown as SupabaseClient, data);
    const db = await editorDb();
    const rows = data.items.map((entry) => ({
      asset_id: entry.assetId,
      scheduled_at: entry.scheduledAt,
      ...prepareStoryEditorItem(entry.stickers, entry.audience, data.forceAssisted),
    }));
    const { data: count, error } = await db.rpc("schedule_drive_story_editor", {
      p_id: data.programId,
      p_workspace: data.workspaceId,
      p_account: data.accountId,
      p_actor: context.userId,
      p_items: rows,
    });
    if (error) {
      const quotaMessage = instagramQueueQuotaMessage(error.message);
      if (quotaMessage) throw new Error(quotaMessage);
      const messages: Record<string, string> = {
        story_program_pending:
          "Esta conta já tem uma fila de Stories pendente. Conclua-a antes de iniciar outro lote.",
        story_media_already_used:
          "Há mídia de um lote anterior nesta seleção. Use Repetir lote ou escolha arquivos novos.",
        story_cycle_media_unavailable:
          "Um arquivo não está mais disponível no Drive. Atualize a biblioteca.",
        story_cycle_slots_unavailable: "Há outro agendamento no mesmo horário.",
        invalid_story_program: "Confira os arquivos e os horários futuros da programação.",
      };
      throw new Error(
        messages[error.message] ?? "Não foi possível salvar a programação. Tente novamente.",
      );
    }
    return { count, assisted: rows.filter((row) => row.assisted).length };
  });
