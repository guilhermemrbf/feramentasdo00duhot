import { fetchTikTokPublishStatus } from "./automatic-post-tiktok.server.ts";
type Verdict = "published" | "blocked" | "pending" | "review";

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
): Promise<Verdict> {
  if (provider === "tiktok") {
    const { status } = await fetchTikTokPublishStatus({ accessToken, publishId: id }, request);
    if (status === "PUBLISH_COMPLETE") return "published";
    if (status === "FAILED") return "blocked";
    return "pending";
  }
  const url = new URL("https://www.googleapis.com/youtube/v3/videos");
  url.search = new URLSearchParams({ part: "status", id }).toString();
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
  return item.status.uploadStatus === "processed" && item.status.privacyStatus === privacyStatus
    ? "published"
    : "pending";
}
