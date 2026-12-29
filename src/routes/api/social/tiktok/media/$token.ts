import { createFileRoute } from "@tanstack/react-router";

async function serve({ request, params }: { request: Request; params: { token: string } }) {
  const { serveTikTokMedia } = await import("@/lib/tiktok-media.server");
  return serveTikTokMedia(request, params.token);
}

export const Route = createFileRoute("/api/social/tiktok/media/$token")({
  server: { handlers: { GET: serve, HEAD: serve } },
});
