import { createFileRoute } from "@tanstack/react-router";
import { deleteCookie, getCookie } from "@tanstack/react-start/server";

export const Route = createFileRoute("/api/manychat/oauth/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { manychatOAuthCookie, mousefyOAuthCallback, oauthAttemptCookie } =
          await import("@/lib/instagram-oauth.server");
        const flow = await mousefyOAuthCallback("direct", request.url);
        if (flow.kind === "relay") return flow.response;
        let result = "failed";
        if (flow.kind === "complete") {
          const { complete } = await import("@/lib/manychat-meta.server");
          const { name, options } = manychatOAuthCookie(new URL(request.url).origin);
          const state = flow.providerState ?? flow.params.get("state");
          if (state) {
            const attempt = await oauthAttemptCookie(name, state);
            const scoped = getCookie(attempt);
            result = await complete(flow.params, scoped ?? getCookie(name)).catch(() => "failed");
            if (scoped) deleteCookie(attempt, options);
            else if (result !== "failed") deleteCookie(name, options);
          }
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
