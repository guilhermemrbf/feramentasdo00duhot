export function isInstagramPublicationConfirmed(post: {
  status: string;
  meta_media_id: string | null;
  published_at: string | null;
}): boolean {
  return post.status === "published" && Boolean(post.meta_media_id && post.published_at);
}

export function upcomingInstagramStatus(
  scheduledAt: string | null,
  processing: boolean,
  now = Date.now(),
): string {
  if (processing) return "Em processamento";
  if (scheduledAt && Date.parse(scheduledAt) < now) return "Em atraso";
  return "Agendado";
}
