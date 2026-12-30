import { createClient } from "@supabase/supabase-js";
import { setCookie } from "@tanstack/react-start/server";
import { z } from "zod";
import { beginSocialOAuth, socialOAuthCookie } from "./social-oauth.server";
import { readTikTokOAuthPilot } from "./tiktok-oauth-pilot.server";

const payload = z.strictObject({ workspaceId: z.string().uuid() });
const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

export async function startTikTokOAuthPilot(request: Request) {
  if (process.env.TIKTOK_OAUTH_PILOT_ENABLED !== "true")
    return new Response(null, { status: 404, headers });

  const token = request.headers
    .get("authorization")
    ?.match(/^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/i)?.[1];
  if (!token) return new Response(null, { status: 401, headers });

  const checkOnly = request.method === "GET";
  const data = payload.safeParse(
    checkOnly
      ? { workspaceId: new URL(request.url).searchParams.get("workspaceId") }
      : await request.json().catch(() => null),
  );
  if (!data.success) return new Response(null, { status: 400, headers });

  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!supabaseUrl || !supabaseKey) return new Response(null, { status: 503, headers });
  try {
    const supabase = createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data: identity, error } = await supabase.auth.getUser(token);
    if (error || !identity.user) return new Response(null, { status: 401, headers });

    const pilot = await readTikTokOAuthPilot();
    if (!pilot) return new Response(null, { status: 404, headers });
    if (
      pilot.workspaceId !== data.data.workspaceId.toLowerCase() ||
      pilot.userId !== identity.user.id
    ) {
      return new Response(null, { status: 403, headers });
    }
    if (checkOnly) return new Response(null, { status: 204, headers });
    const { authorizationUrl, state, verifier } = await beginSocialOAuth(
      "tiktok",
      pilot.workspaceId,
      pilot.userId,
      new URL(request.url).origin,
      true,
    );
    const cookie = socialOAuthCookie("tiktok", state, true);
    setCookie(cookie.name, verifier, cookie.options);
    return Response.json({ authorizationUrl }, { headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
