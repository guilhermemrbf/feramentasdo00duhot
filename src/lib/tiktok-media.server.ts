import { createTikTokStaging } from "./tiktok-staging.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PostkitDatabase } from "./postkit-database";

const publicOrigin = "https://mousefy.online";
const verifiedPrefix = publicOrigin + "/api/social/tiktok/media/";

// The private pilot is enabled only by the operator in production. An explicit
// environment override can stop it independently of the scheduler.
export async function mousefyTikTokMedia() {
  if (
    process.env.TIKTOK_OAUTH_PILOT_ENABLED !== "true" ||
    process.env.VERCEL_ENV !== "production" ||
    (process.env.AUTOMATIC_POST_TIKTOK_ENABLED ?? "true") !== "true"
  )
    return;
  const { data, error } = await (supabaseAdmin as unknown as SupabaseClient)
    .rpc("tiktok_pilot_media_config")
    .maybeSingle();
  const config = data as { prefix?: string; media_key?: string } | null;
  if (
    error ||
    config?.prefix !== verifiedPrefix ||
    typeof config.media_key !== "string" ||
    Buffer.byteLength(config.media_key) < 32
  )
    return;
  return createTikTokStaging({
    supabase: supabaseAdmin as unknown as SupabaseClient<PostkitDatabase>,
    publicOrigin,
    secret: config.media_key,
  });
}

export async function serveTikTokMedia(request: Request, token: string) {
  const url = new URL(request.url);
  if (
    url.origin === publicOrigin &&
    !url.search &&
    url.pathname === "/api/social/tiktok/media/" + token
  ) {
    const media = await mousefyTikTokMedia();
    if (media) return media.download(request, token);
  }
  return new Response(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });
}
