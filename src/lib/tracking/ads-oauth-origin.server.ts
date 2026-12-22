import { createHmac, timingSafeEqual } from "node:crypto";
import { trackingToken } from "./attribution.ts";

const platformOrigin = "https://mousefy.online";

export function adsOAuthHost(url: URL, redirect: string) {
  if (url.origin === new URL(redirect).origin) return "canonical";
  if (url.origin === platformOrigin) return "platform";
  return null;
}

function signPlatformState(state: string, redirect: string, key: Buffer) {
  return createHmac("sha256", key)
    .update("ads-oauth-platform:" + redirect + ":" + state)
    .digest("base64url");
}

export function adsOAuthProviderState(
  state: string,
  host: ReturnType<typeof adsOAuthHost>,
  redirect: string,
  key: Buffer,
) {
  return host === "platform" ? state + "." + signPlatformState(state, redirect, key) : state;
}

export function adsOAuthCallback(url: URL, redirect: string, key: Buffer) {
  const host = adsOAuthHost(url, redirect);
  const [state, signature, ...extra] = (url.searchParams.get("state") ?? "").split(".");
  if (!host || !trackingToken.test(state) || extra.length) return {};
  if (signature === undefined) return host === "canonical" ? { state } : {};
  if (!trackingToken.test(signature)) return {};
  const expected = signPlatformState(state, redirect, key);
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return {};
  if (host === "platform") return { state };

  const next = new URL(new URL(redirect).pathname, platformOrigin);
  if (next.origin === url.origin) return {};
  next.searchParams.set("state", state + "." + signature);
  const code = url.searchParams.get("code");
  if (url.searchParams.has("error")) next.searchParams.set("error", "denied");
  else if (code && code.length <= 4096) next.searchParams.set("code", code);
  return {
    relay: new Response(null, {
      status: 303,
      headers: {
        Location: next.href,
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      },
    }),
  };
}
