import { createFileRoute } from "@tanstack/react-router";
import { deleteCookie, getCookie } from "@tanstack/react-start/server";

import { isSocialProviderAvailable, SOCIAL_PROVIDER_COMING_SOON } from "@/lib/social-availability";

export const Route = createFileRoute("/api/social/$provider/oauth/callback")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const { provider } = params;
        if (provider !== "youtube" && provider !== "tiktok") {
          return new Response(null, { status: 404 });
        }
        if (!isSocialProviderAvailable(provider)) {
          return new Response(SOCIAL_PROVIDER_COMING_SOON, {
            status: 403,
            headers: {
              "Cache-Control": "no-store",
              "Content-Type": "text/plain; charset=utf-8",
              "Referrer-Policy": "no-referrer",
            },
          });
        }
        function result(reason?: "denied" | "invalid_state" | "connection_failed") {
          const params = new URLSearchParams({
            provider,
            section: "accounts",
            social_oauth: reason ? "error" : "success",
            ...(reason ? { reason } : {}),
          });
          return new Response(null, {
            status: 303,
            headers: {
              Location: `/automacao-instagram?${params}`,
              "Cache-Control": "no-store",
              "Referrer-Policy": "no-referrer",
            },
          });
        }
        try {
          const { socialOAuthConfig } = await import("@/lib/social-oauth-protocol.server");
          const config = socialOAuthConfig(provider);
          const url = new URL(request.url);
          const state = url.searchParams.get("state");
          if (url.origin !== config.callbackUrl.origin || !state || !/^[\w-]{32}$/.test(state))
            return result("invalid_state");

          const { consumeSocialState, finishSocialOAuth, socialOAuthCookie } =
            await import("@/lib/social-oauth.server");
          const cookie = socialOAuthCookie(provider, state);
          const verifier = getCookie(cookie.name);
          deleteCookie(cookie.name, cookie.options);
          if (!verifier || !/^[\w-]{43}$/.test(verifier)) return result("invalid_state");

          const authorization = await consumeSocialState(provider, state, verifier);
          if (!authorization) return result("invalid_state");
          if (url.searchParams.has("error")) return result("denied");
          const code = url.searchParams.get("code");
          if (!code || code.length > 4096) return result("invalid_state");

          await finishSocialOAuth(
            provider,
            authorization.workspace_id,
            authorization.user_id,
            code,
            verifier,
          );
          return result();
        } catch {
          return result("connection_failed");
        }
      },
    },
  },
});
