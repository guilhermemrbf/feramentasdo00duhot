import { createTikTokStaging } from "./tiktok-staging.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PostkitDatabase } from "./postkit-database";

export function mousefyTikTokMedia() {
  const secret = process.env.TIKTOK_MEDIA_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) return;
  return createTikTokStaging({
    supabase: supabaseAdmin as unknown as SupabaseClient<PostkitDatabase>,
    publicOrigin: "https://mousefy.online",
    secret,
  });
}

export async function serveTikTokMedia(request: Request, token: string) {
  const url = new URL(request.url);
  if (
    url.origin === "https://mousefy.online" &&
    !url.search &&
    url.pathname === "/api/social/tiktok/media/" + token
  ) {
    const media = mousefyTikTokMedia();
    if (media) return media.download(request, token);
  }
  return new Response(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });
}
