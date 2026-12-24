import { createServerFn } from "@tanstack/react-start";
import { getRequest, setCookie } from "@tanstack/react-start/server";
import { z } from "zod";
import { requirePlatformAccess } from "@/integrations/supabase/platform-middleware";

const workspace = z.object({ workspaceId: z.string().uuid() });

export const startSocialOAuth = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(workspace.extend({ provider: z.enum(["youtube", "tiktok"]) }))
  .handler(async ({ data, context }) => {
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
    const { data: allowed, error } = await context.supabase.rpc("is_workspace_member", {
      target_workspace: data.workspaceId,
    });
    if (error || allowed !== true) throw new Error("Acesso à operação indisponível.");

    const { readSocialConnections } = await import("@/lib/social-oauth.server");
    return readSocialConnections(data.workspaceId);
  });

export const disconnectSocialConnection = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(workspace.extend({ connectionId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    const { data: allowed, error } = await context.supabase.rpc("has_workspace_role", {
      target_workspace: data.workspaceId,
      allowed_roles: ["owner", "admin", "editor"],
    });
    if (error || allowed !== true) throw new Error("Acesso à operação indisponível.");

    const { removeSocialConnection } = await import("@/lib/social-oauth.server");
    return removeSocialConnection(data.workspaceId, data.connectionId);
  });
