import { createServerFn } from "@tanstack/react-start";
import { getRequest, setCookie } from "@tanstack/react-start/server";
import { z } from "zod";
import { requirePlatformAccess } from "@/integrations/supabase/platform-middleware";
import {
  hasAvailableSocialProviders,
  isSocialProviderAvailable,
  SOCIAL_PROVIDER_COMING_SOON,
} from "@/lib/social-availability";

const workspace = z.object({ workspaceId: z.string().uuid() });

export const startSocialOAuth = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(workspace.extend({ provider: z.enum(["youtube", "tiktok"]) }))
  .handler(async ({ data, context }) => {
    if (!isSocialProviderAvailable(data.provider)) throw new Error(SOCIAL_PROVIDER_COMING_SOON);

    const { data: allowed, error } = await context.supabase.rpc("has_workspace_role", {
      target_workspace: data.workspaceId,
      allowed_roles: ["owner", "admin", "editor"],
    });
    if (error || allowed !== true) throw new Error("Acesso à operação indisponível.");

    const { beginSocialOAuth, socialOAuthCookie } = await import("@/lib/social-oauth.server");
    const { authorizationUrl, state, verifier } = await beginSocialOAuth(
      data.provider,
      data.workspaceId,
      context.userId,
      new URL(getRequest().url).origin,
    );
    const cookie = socialOAuthCookie(data.provider, state);
    setCookie(cookie.name, verifier, cookie.options);
    return { authorizationUrl };
  });

export const listSocialConnections = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(workspace)
  .handler(async ({ data, context }) => {
    const { isTikTokOAuthPilotAllowed } = await import("@/lib/tiktok-oauth-pilot.server");
    const tiktokPilot = await isTikTokOAuthPilotAllowed(data.workspaceId, context.userId);
    if (!tiktokPilot && !hasAvailableSocialProviders()) {
      return { configured: { youtube: false, tiktok: false }, accounts: [] };
    }

    if (tiktokPilot) {
      const { socialQueueActorAllowed } = await import("@/lib/social-queue.server");
      if (!(await socialQueueActorAllowed(data.workspaceId, context.userId)))
        throw new Error("Acesso à operação indisponível.");
    } else {
      const { data: allowed, error } = await context.supabase.rpc("is_workspace_member", {
        target_workspace: data.workspaceId,
      });
      if (error || allowed !== true) throw new Error("Acesso à operação indisponível.");
    }

    const { readSocialConnections } = await import("@/lib/social-oauth.server");
    return readSocialConnections(data.workspaceId, tiktokPilot);
  });

export const disconnectSocialConnection = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(
    workspace.extend({
      connectionId: z.string().uuid(),
      provider: z.enum(["youtube", "tiktok"]).default("youtube"),
    }),
  )
  .handler(async ({ data, context }) => {
    if (data.provider === "tiktok") {
      const { isTikTokOAuthPilotAllowed } = await import("@/lib/tiktok-oauth-pilot.server");
      if (!(await isTikTokOAuthPilotAllowed(data.workspaceId, context.userId)))
        throw new Error(SOCIAL_PROVIDER_COMING_SOON);
    } else if (!isSocialProviderAvailable(data.provider)) {
      throw new Error(SOCIAL_PROVIDER_COMING_SOON);
    }

    const { socialQueueActorAllowed } = await import("@/lib/social-queue.server");
    if (!(await socialQueueActorAllowed(data.workspaceId, context.userId)))
      throw new Error("Acesso à operação indisponível.");

    const { removeSocialConnection } = await import("@/lib/social-oauth.server");
    return removeSocialConnection(data.workspaceId, data.connectionId, data.provider);
  });
