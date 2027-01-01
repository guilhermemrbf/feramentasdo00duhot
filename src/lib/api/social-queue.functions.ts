import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requirePlatformAccess } from "@/integrations/supabase/platform-middleware";
import { socialQueueScope, socialScheduleInput } from "@/lib/social-queue";

import { isSocialProviderAvailable, SOCIAL_PROVIDER_COMING_SOON } from "@/lib/social-availability";

const unavailable = { error: SOCIAL_PROVIDER_COMING_SOON };
const workspaceInput = socialQueueScope.pick({ workspaceId: true });
const denied = "Seu acesso não permite editar a fila deste espaço de trabalho.";

async function queueProviderAllowed(
  provider: "youtube" | "tiktok",
  workspaceId: string,
  userId: string,
) {
  if (provider !== "tiktok") return isSocialProviderAvailable(provider);
  const { isTikTokOAuthPilotAllowed } = await import("@/lib/tiktok-oauth-pilot.server");
  return isTikTokOAuthPilotAllowed(workspaceId, userId);
}

export const listSocialQueue = createServerFn({ method: "GET" })
  .middleware([requirePlatformAccess])
  .validator(socialQueueScope.extend({ accountId: z.string().uuid().optional(), includeMetrics:z.boolean().optional() }))
  .handler(async ({ data, context }) => {
    if (!(await queueProviderAllowed(data.provider, data.workspaceId, context.userId))) {
      return { ...unavailable, publishingEnabled: false, media: [], jobs: [] };
    }
    try {
      const queue = await import("@/lib/social-queue.server");
      if (!(await queue.socialQueueActorAllowed(data.workspaceId, context.userId)))
        return { error: denied, publishingEnabled: false, media: [], jobs: [] };
      return await queue.loadSocialQueue(
        data.workspaceId,
        data.provider,
        context.userId,
        data.accountId,
        data.includeMetrics,
      );
    } catch {
      return {
        error: "Não foi possível abrir a biblioteca e a fila.",
        publishingEnabled: false,
        media: [],
        jobs: [],
      };
    }
  });

export const scheduleSocialPost = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(socialScheduleInput)
  .handler(async ({ data, context }) => {
    if (!(await queueProviderAllowed(data.provider, data.workspaceId, context.userId)))
      return unavailable;
    if (data.provider === "tiktok" && data.settings.privacyLevel !== "SELF_ONLY")
      return { error: "O piloto do TikTok permite publicar apenas para você." };
    try {
      const queue = await import("@/lib/social-queue.server");
      if (!(await queue.socialQueueActorAllowed(data.workspaceId, context.userId)))
        return { error: denied };
      return await queue.enqueueSocialPost(data, context.userId);
    } catch (error) {
      const { DriveLibraryError } = await import("@/lib/instagram-drive.server");
      if (error instanceof DriveLibraryError) return { error: error.message };
      return {
        error:
          "Não foi possível validar o vídeo ou a conta selecionada. Confira o Drive e a conexão.",
      };
    }
  });

export const cancelSocialPost = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(socialQueueScope.extend({ id: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    if (!(await queueProviderAllowed(data.provider, data.workspaceId, context.userId)))
      return unavailable;
    try {
      const queue = await import("@/lib/social-queue.server");
      if (!(await queue.socialQueueActorAllowed(data.workspaceId, context.userId)))
        return { error: denied };
      return await queue.removeSocialPost(data.workspaceId, data.provider, data.id, context.userId);
    } catch {
      return { error: "Não foi possível cancelar o agendamento." };
    }
  });

export const cancelSocialAccountQueue = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(socialQueueScope.extend({ accountId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    if (!(await queueProviderAllowed(data.provider, data.workspaceId, context.userId)))
      return unavailable;
    try {
      const queue = await import("@/lib/social-queue.server");
      if (!(await queue.socialQueueActorAllowed(data.workspaceId, context.userId)))
        return { error: denied };
      return await queue.removeSocialAccountQueue(
        data.workspaceId,
        data.provider,
        data.accountId,
        context.userId,
      );
    } catch {
      return { error: "Não foi possível cancelar a fila desta conta." };
    }
  });

export const previewSocialMedia = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(
    socialQueueScope.extend({
      jobId: z.string().uuid().optional(),
      accountId: z.string().uuid(),
      mediaAssetId: z.string().uuid(),
    }),
  )
  .handler(async ({ data, context }) => {
    if (!(await queueProviderAllowed(data.provider, data.workspaceId, context.userId)))
      return unavailable;
    try {
      const queue = await import("@/lib/social-queue.server");
      if (!(await queue.socialQueueActorAllowed(data.workspaceId, context.userId)))
        return { error: denied };
      return await queue.previewQueueMedia(
        data.workspaceId,
        data.mediaAssetId,
        data.provider,
        data.accountId,
        context.userId,
        data.jobId,
      );
    } catch {
      return { error: "Não foi possível carregar a prévia deste vídeo do Drive." };
    }
  });

export const getTikTokOptions = createServerFn({ method: "GET" })
  .middleware([requirePlatformAccess])
  .validator(workspaceInput.extend({ accountId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    if (!(await queueProviderAllowed("tiktok", data.workspaceId, context.userId)))
      return unavailable;
    try {
      const queue = await import("@/lib/social-queue.server");
      if (!(await queue.socialQueueActorAllowed(data.workspaceId, context.userId)))
        return { error: denied };
      const creator = await queue.loadTikTokOptions(data.workspaceId, data.accountId);
      return {
        creator: {
          ...creator,
          privacyLevels: creator.privacyLevels.filter((level) => level === "SELF_ONLY"),
        },
      };
    } catch {
      return {
        error: "O TikTok não retornou as opções desta conta. Confira a conexão e tente novamente.",
      };
    }
  });
