import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requirePlatformAccess } from "@/integrations/supabase/platform-middleware";
import { driveFolderId } from "@/lib/instagram-drive";

const input = z.object({
  workspaceId: z.string().uuid(),
  accountId: z.string().uuid(),
  action: z.enum(["prepare", "import"]),
  folderUrl: z.string().max(400),
});

export const importTikTokDrive = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(input)
  .handler(async ({ data, context }) => {
    const denied = "A importação está disponível para o proprietário do piloto TikTok.";
    try {
      const { isTikTokOAuthPilotAllowed } = await import("@/lib/tiktok-oauth-pilot.server");
      if (!(await isTikTokOAuthPilotAllowed(data.workspaceId, context.userId)))
        return { error: denied };

      const { getSocialConnection } = await import("@/lib/social-oauth.server");
      const connection = await getSocialConnection(data.workspaceId, data.accountId, "tiktok");
      if (connection.status === "reconnect_required")
        return { error: "Reconecte a conta antes de importar vídeos." };
      const folderId = driveFolderId(data.folderUrl);
      if (!folderId) return { error: "Cole o link de uma pasta do Google Drive." };

      const drive = await import("@/lib/instagram-drive.server");
      const email = drive.driveIntegrationEmail();
      if (!email) return { error: "A integração com o Google Drive ainda não está disponível." };

      const marker = drive.driveFolderChallenge(
        data.workspaceId,
        context.userId,
        "tiktok:" + data.accountId + ":" + folderId,
      );
      if (data.action === "prepare") return { email, marker };

      const scan = await drive.createDriveReader().scan(folderId, marker);
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data: imported, error } = await (supabaseAdmin as unknown as SupabaseClient).rpc(
        "sync_social_account_drive_library",
        {
          p_workspace: data.workspaceId,
          p_account: data.accountId,
          p_provider: "tiktok",
          p_actor: context.userId,
          p_folder: folderId,
          p_files: scan.files,
        },
      );
      if (error?.code === "42501") return { error: denied };
      if (error || typeof imported !== "number")
        return { error: "Não foi possível salvar a biblioteca. Tente novamente." };
      return { imported, skipped: scan.skipped, folderName: scan.name, folderId };
    } catch (reason) {
      const { DriveLibraryError } = await import("@/lib/instagram-drive.server");
      return {
        error:
          reason instanceof DriveLibraryError
            ? reason.message
            : "Não foi possível importar vídeos do Google Drive. Tente novamente.",
      };
    }
  });
