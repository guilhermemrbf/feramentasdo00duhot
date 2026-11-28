import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/telegram-license")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { checkTelegramLicense } = await import("@/lib/telegram-license.server");
        return checkTelegramLicense(request);
      },
    },
  },
});
