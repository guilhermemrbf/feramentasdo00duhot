const maxBytes = 50 * 1024 * 1024;

export function downloadInfo(message, sizeLimit = maxBytes) {
  const rawMedia = message?.raw?.media;
  if (message?.isContentProtected || rawMedia?.ttlSeconds ||
      !["messageMediaPhoto", "messageMediaDocument"].includes(rawMedia?._)) return null;
  const media = message.media;
  if (!media || !Number.isSafeInteger(media.fileSize) ||
      media.fileSize < 1 || media.fileSize > sizeLimit || !Number.isSafeInteger(message.id)) return null;
  const original = media.fileName || (media.type === "photo" ? "foto.jpg" : "arquivo");
  const safeName = original.replace(/[^\p{L}\p{N}._ -]/gu, "_").slice(0, 130);
  return { filename: message.id + "-" + safeName, media };
}
