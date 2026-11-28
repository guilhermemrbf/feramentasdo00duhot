import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requirePlatformAccess } from "@/integrations/supabase/platform-middleware";

export const manageMousefyTelegramLicense = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(
    z.discriminatedUnion("action", [
      z.object({ action: z.literal("status") }),
      z.object({ action: z.literal("issue") }),
      z.object({
        action: z.literal("release"),
        telegramId: z.string().regex(/^[1-9][0-9]{0,18}$/),
      }),
    ]),
  )
  .handler(async ({ context, data }) => {
    const { manageTelegramLicense } = await import("@/lib/telegram-license.server");
    return manageTelegramLicense(context.userId, data);
  });
