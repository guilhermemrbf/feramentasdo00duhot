import { createTikTokStaging } from "./tiktok-staging.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PostkitDatabase } from "./postkit-database";

const publicOrigin = "https://mousefy.online";
const verifiedPrefix = publicOrigin + "/api/social/tiktok/media/";

export function isMousefyTikTokMediaConfigured() {
  return (
    process.env.TIKTOK_VERIFIED_VIDEO_URL_PREFIX === verifiedPrefix &&
    Buffer.byteLength(process.env.TIKTOK_MEDIA_SECRET ?? "") >= 32
  );
}

function mediaStaging() {
  const secret = process.env.TIKTOK_MEDIA_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) return;
  return createTikTokStaging({
    supabase: supabaseAdmin as unknown as SupabaseClient<PostkitDatabase>,
    publicOrigin,
    secret,
  });
}

export function mousefyTikTokMedia() {
  if (isMousefyTikTokMediaConfigured()) return mediaStaging();
}

export async function serveTikTokMedia(request: Request, token: string) {
  const url = new URL(request.url);
  if (
    url.origin === publicOrigin &&
    !url.search &&
    url.pathname === "/api/social/tiktok/media/" + token
  ) {
    const media = mediaStaging();
    if (media) return media.download(request, token);
  }
  return new Response(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });
}
