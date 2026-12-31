import { fetchTikTokPublishStatus } from "./automatic-post-tiktok.server.ts";
import { youtubeCoverInput } from "./social-queue.ts";
type Verdict = "published" | "blocked" | "pending" | "review" | "cover_review";

const RECEIPT_REVIEW_AFTER_MS = 24 * 60 * 60 * 1000;

export async function reconcilePublicationReceipt(
  publishAt: string,
  check: () => Promise<Verdict | undefined>,
  now = Date.now(),
): Promise<Exclude<Verdict, "pending"> | undefined> {
  let verdict: Verdict | undefined;
  try {
    verdict = await check();
  } catch {
    // A failed status check cannot establish whether the provider accepted the video.
  }
  if (verdict && verdict !== "pending") return verdict;
  if (now - Date.parse(publishAt) >= RECEIPT_REVIEW_AFTER_MS) return "review";
}
export async function publicationVerdict(
  provider: "youtube" | "tiktok",
  accessToken: string,
  id: string,
  request: typeof fetch = fetch,
  privacyStatus: "public" | "private" = "public",
  cover?: string,
): Promise<Verdict> {
  if (provider === "tiktok") {
    const { status } = await fetchTikTokPublishStatus({ accessToken, publishId: id }, request);
    if (status === "PUBLISH_COMPLETE") return "published";
    if (status === "FAILED") return "blocked";
    return "pending";
  }
  const url = new URL("https://www.googleapis.com/youtube/v3/videos");
  url.search = new URLSearchParams({ part: cover ? "status,processingDetails" : "status", id }).toString();
  const response = await request(url, {
    headers: { Authorization: "Bearer " + accessToken },
    redirect: "error",
  });
  if (!response.ok) throw new Error("Não foi possível consultar o YouTube.");
  const item = (await response.json()).items?.[0];
  if (item?.id !== id || !item.status) return "review";
  if (["failed", "rejected", "deleted"].includes(item.status.uploadStatus)) return "blocked";
  if (privacyStatus === "private" && (item.status.privacyStatus !== "private" || item.status.publishAt != null))
    return "review";
  if (item.status.uploadStatus !== "processed" || item.status.privacyStatus !== privacyStatus)
    return "pending";
  if (!cover) return "published";
  const processing = item.processingDetails?.processingStatus;
  if (processing === "failed" || processing === "terminated") return "cover_review";
  if (processing !== "succeeded") return "pending";

  const validated = youtubeCoverInput.safeParse(cover);
  if (!validated.success) return "cover_review";
  const base64 = validated.data.slice("data:image/jpeg;base64,".length);
  const jpeg = Buffer.from(base64, "base64");
  if (
    jpeg.length < 5 ||
    jpeg.toString("base64") !== base64 ||
    jpeg[jpeg.length - 2] !== 0xff ||
    jpeg[jpeg.length - 1] !== 0xd9
  ) return "cover_review";

  const thumbnail = new URL("https://youtube.googleapis.com/upload/youtube/v3/thumbnails/set");
  thumbnail.search = new URLSearchParams({ videoId: id, uploadType: "media" }).toString();
  const uploaded = await request(thumbnail, {
    method: "POST",
    headers: { Authorization: "Bearer " + accessToken, "Content-Type": "image/jpeg" },
    body: new Blob([new Uint8Array(jpeg)], { type: "image/jpeg" }),
    redirect: "error",
  });
  if (uploaded.ok) return "published";
  return uploaded.status === 429 || uploaded.status >= 500 ? "pending" : "cover_review";
}
