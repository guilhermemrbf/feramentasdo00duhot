import { createFileRoute } from "@tanstack/react-router";
import { deleteCookie, getCookie } from "@tanstack/react-start/server";

export const Route = createFileRoute("/api/manychat/oauth/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { complete, cookie, path } = await import("@/lib/manychat-meta.server");
        const result = await complete(new URL(request.url).searchParams, getCookie(cookie)).catch(
          () => "failed",
        );
        deleteCookie(cookie, { path });
        return new Response(null, {
          status: 303,
          headers: {
            Location: "/manychat?instagram=" + result,
            "Cache-Control": "no-store",
            "Referrer-Policy": "no-referrer",
          },
        });
      },
    },
  },
});
