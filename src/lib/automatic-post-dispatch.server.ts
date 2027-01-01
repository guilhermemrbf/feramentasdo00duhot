import {
  publishTikTokVideo,
  validateTikTokVideo,
  validateTikTokConsent,
  TikTokPostingError,
  type TikTokPostConsent,
} from "./automatic-post-tiktok.server.ts";
import {
  scheduleYouTubeShort,
  YouTubeUploadError,
  type YouTubeShortInput,
} from "./automatic-post-youtube.server.ts";
import { driveVideoMaxBytes } from "./instagram-drive.ts";

type Provider = "youtube" | "tiktok";
type Claimed = {
  id: string;
  lease: string;
  state: "sending";
  workspace_id: string;
  media_asset_id: string;
  revision: string;
  external_account: string;
  publish_at: string;
  approved_by: string;
  approved_at: string;
} & (
  | { provider: "tiktok"; settings: TikTokPostConsent }
  | {
      provider: "youtube";
      settings: Pick<YouTubeShortInput, "title" | "description" | "selfDeclaredMadeForKids" | "privacyStatus">;
    }
);
type Source = {
  workspace_id: string;
  media_asset_id: string;
  revision: string;
  folder_id: string;
  file_id: string;
  checksum: string;
  size_bytes: number;
  mime: "video/mp4" | "video/quicktime";
  duration: number;
  width: number;
  height: number;
};
type Services = {
  // Resolve only after rechecking membership, subscription, grant and provider identity.
  authorize: (job: Claimed) => Promise<{
    workspace: string;
    account: string;
    provider: Provider;
    token: string;
    source: Source;
  } | null>;
  download: (
    folder: string,
    source: Source,
    signal: AbortSignal,
    mime: Source["mime"],
  ) => Promise<ReadableStream<Uint8Array>>;
  // Trusted server staging only. Never accept a URL from a scheduled job.
  tiktokStaging?: {
    verifiedVideoUrlPrefix: string;
    stage: (source: Source, bytes: ArrayBuffer) => Promise<string>;
  };
  fetch: typeof fetch;
};
type Receipt = {
  state: "processing" | "remote_scheduled" | "review" | "blocked";
  remote_id?: string;
  reason?: string;
};
export async function dispatchDestination(job: Claimed, services: Services): Promise<Receipt> {
  const at = Date.parse(job.publish_at),
    now = Date.now();
  const privateYouTube = job.provider === "youtube" && job.settings?.privacyStatus === "private";
  if (
    !Number.isFinite(at) ||
    !job.lease ||
    job.state !== "sending" ||
    !job.approved_by ||
    !(Date.parse(job.approved_at) < at) ||
    Date.parse(job.approved_at) > now ||
    (job.provider === "youtube" && !privateYouTube
      ? !(at > now && at - now <= 1800000)
      : (job.provider !== "tiktok" && !privateYouTube) || at > now || now - at > 900000)
  )
    return { state: "blocked", reason: "time_or_approval" };
  if (job.provider === "tiktok" && job.settings?.privacyLevel !== "SELF_ONLY")
    return { state: "blocked", reason: "private_pilot_only" };
  const grant = await services.authorize(job);
  if (
    !grant ||
    grant.workspace !== job.workspace_id ||
    grant.account !== job.external_account ||
    grant.provider !== job.provider ||
    !grant.token
  )
    return { state: "blocked", reason: "access" };
  const f = grant.source;
  if (
    f.workspace_id !== job.workspace_id ||
    f.media_asset_id !== job.media_asset_id ||
    f.revision !== job.revision ||
    !Number.isSafeInteger(f.size_bytes) ||
    f.size_bytes < 1 ||
    f.size_bytes > driveVideoMaxBytes ||
    !(f.duration > 0) ||
    (job.provider === "youtube" && (!(f.width > 0 && f.height >= f.width) || f.duration > 180))
  )
    return { state: "blocked", reason: "media" };
  if (job.provider === "tiktok") {
    try {
      validateTikTokVideo({
        sizeBytes: f.size_bytes,
        mimeType: f.mime,
        durationSeconds: f.duration,
        width: f.width,
        height: f.height,
      });
      validateTikTokConsent(job.settings, f.duration);
    } catch (e) {
      return { state: "blocked", reason: e instanceof TikTokPostingError ? e.code : "media" };
    }
    if (!services.tiktokStaging?.verifiedVideoUrlPrefix)
      return { state: "blocked", reason: "verified_staging_required" };
  }
  // Use createDriveReader().download: it verifies checksum and revision before the stream closes.
  let bytes: ArrayBuffer;
  try {
    const stream = await services.download(f.folder_id, f, AbortSignal.timeout(60000), f.mime);
    bytes = await new Response(stream).arrayBuffer();
  } catch {
    return { state: "blocked", reason: "drive_read" };
  }
  if (bytes.byteLength !== f.size_bytes) return { state: "blocked", reason: "drive_changed" };
  try {
    if (job.provider === "youtube") {
      if (privateYouTube && Date.now() - at > 900000)
        return { state: "blocked", reason: "time_or_approval" };
      const { title, description, selfDeclaredMadeForKids, privacyStatus } = job.settings;
      const r = await scheduleYouTubeShort(
        {
          title,
          description,
          selfDeclaredMadeForKids,
          privacyStatus,
          accessToken: grant.token,
          publishAt: job.publish_at,
          video: new Blob([bytes], { type: f.mime }),
        },
        services.fetch,
      );
      return { state: privateYouTube ? "processing" : "remote_scheduled", remote_id: r.videoId };
    }
    const staging = services.tiktokStaging;
    if (!staging) return { state: "blocked", reason: "verified_staging_required" };
    const url = await staging.stage(f, bytes);
    if (Date.now() - at > 900000) return { state: "blocked", reason: "time_or_approval" };
    const r = await publishTikTokVideo(
      {
        accessToken: grant.token,
        verifiedVideoUrlPrefix: staging.verifiedVideoUrlPrefix,
        media: {
          source: "PULL_FROM_URL",
          url,
          sizeBytes: bytes.byteLength,
          mimeType: f.mime,
          durationSeconds: f.duration,
          width: f.width,
          height: f.height,
        },
        consent: job.settings,
      },
      services.fetch,
    );
    return { state: "processing", remote_id: r.publishId };
  } catch (e) {
    if (e instanceof YouTubeUploadError)
      return {
        state: e.outcome === "ambiguous" ? "review" : "blocked",
        remote_id: e.videoId,
        reason: e.stage,
      };
    if (e instanceof TikTokPostingError)
      return {
        state: e.outcome === "ambiguous" ? "review" : "blocked",
        remote_id: e.publishId,
        reason: e.code,
      };
    return { state: "review", reason: "unconfirmed" };
  }
}
