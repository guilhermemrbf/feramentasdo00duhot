import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requirePlatformAccess } from "@/integrations/supabase/platform-middleware";

export const downloadToolPackage = createServerFn({ method: "POST" })
  .middleware([requirePlatformAccess])
  .validator(
    z.enum([
      "connector",
      "downloader",
      "downloaderFirefox",
      "connectFirefox",
      "telegramFirefox",
      "telegramChrome",
    ]),
  )
  .handler(async ({ data }) => {
    const { toolPackageResponse } = await import("@/lib/tool-packages.server");
    return toolPackageResponse(data);
  });
