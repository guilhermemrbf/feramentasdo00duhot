import { createServerFn } from "@tanstack/react-start";
import { setCookie } from "@tanstack/react-start/server";
import { z } from "zod";
import { requirePlatformAccess } from "@/integrations/supabase/platform-middleware";

const target = z.object({ workspaceId: z.string().uuid(), accountId: z.string().uuid() });
export const startManychatConnection = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(target)
  .handler(async ({ data, context }) => {
    const { begin, cookie, path } = await import("@/lib/manychat-meta.server");
    const { url, bind } = await begin(data, context.userId);
    setCookie(cookie, bind, { httpOnly: true, sameSite: "lax", secure: true, path, maxAge: 600 });
    return { url };
  });
export const disconnectManychatConnection = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(target)
  .handler(async ({ data, context }) => {
    const { disconnect } = await import("@/lib/manychat-meta.server");
    return disconnect(data, context.userId);
  });
