import { createServerFn } from "@tanstack/react-start";
import { getRequest, setCookie } from "@tanstack/react-start/server";
import { z } from "zod";
import { requirePlatformAccess } from "@/integrations/supabase/platform-middleware";

export const startInstagramOAuth = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(
    z.object({
      workspaceId: z.string().uuid(),
      mode: z
        .enum(["instagram_login", "facebook_login", "instagram_unified_login"])
        .default("instagram_unified_login"),
      analytics: z.boolean().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const { data: canManageWorkspace, error } = await context.supabase.rpc("has_workspace_role", {
      target_workspace: data.workspaceId,
      allowed_roles: ["owner", "admin", "editor"],
    });
    if (error || !canManageWorkspace) throw new Error("Workspace access denied.");

    const {
      createInstagramOAuthState,
      facebookAuthorizationUrl,
      getInstagramOAuthBaseConfig,
      getInstagramOAuthConfig,
      instagramAuthorizationUrl,
      instagramOAuthCookieOptions,
      instagramOAuthCookieName,
      oauthAttemptCookie,
      mousefyOAuthOrigin,
      mousefyOAuthProviderState,
    } = await import("@/lib/instagram-oauth.server");
    const { canUsePlatformInstagramApp, readWorkspaceApp, platformInstagramAppRevision } =
      await import("@/lib/instagram-workspace-app.server");
    const app = await readWorkspaceApp(data.workspaceId);
    if (
      !app?.app_id &&
      !(await canUsePlatformInstagramApp(context.supabase, data.workspaceId, !!app))
    ) {
      throw new Error("Cadastre o app Meta da operação em Primeiros passos antes de conectar.");
    }
    if (app?.app_id && data.mode !== "instagram_unified_login") {
      throw new Error("Use o Login Unificado para conectar com o app Meta da operação.");
    }
    const { getInstagramUnifiedConfigId, instagramUnifiedAuthorizationUrl } =
      await import("@/lib/instagram-unified-login.server");
    const appId = app?.app_id ?? getInstagramOAuthConfig().appId;
    const configId = app?.login_config_id ?? getInstagramUnifiedConfigId(appId);
    const appRevision = app?.app_id ? app.revision : platformInstagramAppRevision(appId, configId);

    const origin = mousefyOAuthOrigin(getRequest().url);
    const rawState = await createInstagramOAuthState({
      workspaceId: data.workspaceId,
      userId: context.userId,
      mode: data.mode,
      analytics: data.analytics,
      appRevision,
    });
    const state = await mousefyOAuthProviderState("instagram", origin, rawState);
    let authorizationUrl: string;
    if (data.mode === "instagram_unified_login") {
      const { callbackUrl } = getInstagramOAuthBaseConfig();
      authorizationUrl = instagramUnifiedAuthorizationUrl(state, { appId, callbackUrl }, configId);
    } else {
      authorizationUrl =
        data.mode === "facebook_login"
          ? facebookAuthorizationUrl(state, data.analytics)
          : instagramAuthorizationUrl(state, data.analytics);
    }
    const attempt = await oauthAttemptCookie(instagramOAuthCookieName(), state);
    setCookie(attempt, state, instagramOAuthCookieOptions());
    // The isolated desktop connector still requires the fixed name in its own browser.
    return {
      authorizationUrl,
      attemptId: attempt.slice(-22),
      cookie: {
        name: instagramOAuthCookieName(),
        value: state,
        url: origin,
        maxAge: 600,
      },
    };
  });
