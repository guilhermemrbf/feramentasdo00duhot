import { createServerFn } from "@tanstack/react-start";
import { getRequest, setCookie } from "@tanstack/react-start/server";
import { z } from "zod";
import { requirePlatformAccess } from "@/integrations/supabase/platform-middleware";

const target = z.object({ workspaceId: z.string().uuid(), accountId: z.string().uuid() });
export const startManychatConnection = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(target)
  .handler(async ({ data, context }) => {
    const { manychatOAuthCookie, mousefyOAuthOrigin, oauthAttemptCookie } = await import("@/lib/instagram-oauth.server");
    const { begin } = await import("@/lib/manychat-meta.server");
    const origin = mousefyOAuthOrigin(getRequest().url);
    const { url, bind } = await begin(data, context.userId, origin);
    const { name, options } = manychatOAuthCookie(origin);
    const state = new URL(url).searchParams.get("state");
    if (!state) throw new Error("Não foi possível iniciar a autorização do Direct.");
    setCookie(await oauthAttemptCookie(name, state), bind, options);
    return { url };
  });
export const disconnectManychatConnection = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(target)
  .handler(async ({ data, context }) => {
    const { disconnect } = await import("@/lib/manychat-meta.server");
    return disconnect(data, context.userId);
  });
