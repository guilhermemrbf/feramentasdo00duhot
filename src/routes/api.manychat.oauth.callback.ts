import { createFileRoute } from "@tanstack/react-router";
import { deleteCookie, getCookie } from "@tanstack/react-start/server";

export const Route = createFileRoute("/api/manychat/oauth/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { manychatOAuthCookie, mousefyOAuthCallback } =
          await import("@/lib/instagram-oauth.server");
        const flow = await mousefyOAuthCallback("direct", request.url);
        if (flow.kind === "relay") return flow.response;
        let result = "failed";
        if (flow.kind === "complete") {
          const { complete } = await import("@/lib/manychat-meta.server");
          const { name, options } = manychatOAuthCookie(new URL(request.url).origin);
          result = await complete(flow.params, getCookie(name)).catch(() => "failed");
          deleteCookie(name, options);
        }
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
