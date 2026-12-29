const apiBase = "https://open.tiktokapis.com/v2/post/publish/";
// Keep both transfer methods within the same product limit as single-chunk file upload.
export const TIKTOK_MAX_UPLOAD_BYTES = 64_000_000;

const privacyLevels = [
  "PUBLIC_TO_EVERYONE",
  "MUTUAL_FOLLOW_FRIENDS",
  "FOLLOWER_OF_CREATOR",
  "SELF_ONLY",
] as const;

export type TikTokPrivacyLevel = (typeof privacyLevels)[number];

export type TikTokCreatorInfo = {
  creatorUsername: string;
  creatorNickname: string;
  creatorAvatarUrl: string | null;
  privacyLevels: TikTokPrivacyLevel[];
  commentsDisabled: boolean;
  duetDisabled: boolean;
  stitchDisabled: boolean;
  maxVideoDurationSeconds: number;
};

export type TikTokPostConsent = {
  creatorUsername: string;
  privacyLevel: TikTokPrivacyLevel;
  title: string;
  allowComments: boolean;
  allowDuet: boolean;
  allowStitch: boolean;
  brandOrganic: boolean;
  brandedContent: boolean;
  isAigc: boolean;
  acceptedMusicUsage: boolean;
  acceptedBrandedContentPolicy?: boolean;
  videoCoverTimestampMs?: number;
};

type Credentials = { accessToken: string };

export class TikTokPostingError extends Error {
  readonly code: string;
  readonly logId?: string;
  readonly publishId?: string;
  readonly outcome: "rejected" | "ambiguous";

  constructor(
    code: string,
    logId?: string,
    publishId?: string,
    outcome: "rejected" | "ambiguous" = publishId ? "ambiguous" : "rejected",
  ) {
    super(`TikTok Content Posting API: ${code}`);
    this.name = "TikTokPostingError";
    this.code = code;
    this.logId = logId;
    this.publishId = publishId;
    this.outcome = outcome;
  }
}

type ApiEnvelope = {
  data?: Record<string, unknown>;
  error?: { code?: string; log_id?: string };
};

async function postJson(
  endpoint: string,
  accessToken: string,
  body: object,
  fetcher: typeof fetch,
) {
  if (!accessToken?.trim()) throw new TikTokPostingError("missing_access_token");

  const uncertainOutcome = endpoint === "video/init/" ? "ambiguous" : "rejected";
  const response = await fetcher(apiBase + endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json; charset=UTF-8",
    },
    body: JSON.stringify(body),
    redirect: "error",
  }).catch(() => {
    throw new TikTokPostingError("request_failed", undefined, undefined, uncertainOutcome);
  });
  const payload: ApiEnvelope | null = await response.json().catch(() => null);
  if (!response.ok || payload?.error?.code !== "ok") {
    const providerCode = payload?.error?.code;
    const providerRejected =
      typeof providerCode === "string" && providerCode !== "ok" && providerCode !== "";
    throw new TikTokPostingError(
      providerRejected ? providerCode : `unexpected_response_${response.status}`,
      payload?.error?.log_id,
      undefined,
      providerRejected && response.status < 500 ? "rejected" : uncertainOutcome,
    );
  }
  if (!payload.data || typeof payload.data !== "object" || Array.isArray(payload.data)) {
    throw new TikTokPostingError("missing_response_data", undefined, undefined, uncertainOutcome);
  }
  return payload.data;
}

function isPrivacyLevel(value: unknown): value is TikTokPrivacyLevel {
  return privacyLevels.some((level) => level === value);
}

export async function queryTikTokCreatorInfo(
  { accessToken }: Credentials,
  fetcher: typeof fetch = fetch,
): Promise<TikTokCreatorInfo> {
  const data = await postJson("creator_info/query/", accessToken, {}, fetcher);
  const duration = data.max_video_post_duration_sec;
  const options = data.privacy_level_options;
  if (
    typeof data.creator_username !== "string" ||
    !data.creator_username.trim() ||
    typeof data.creator_nickname !== "string" ||
    !Array.isArray(options) ||
    typeof duration !== "number" ||
    !Number.isSafeInteger(duration) ||
    duration <= 0 ||
    typeof data.comment_disabled !== "boolean" ||
    typeof data.duet_disabled !== "boolean" ||
    typeof data.stitch_disabled !== "boolean"
  ) {
    throw new TikTokPostingError("invalid_creator_info");
  }
  return {
    creatorUsername: data.creator_username,
    creatorNickname: data.creator_nickname,
    creatorAvatarUrl: typeof data.creator_avatar_url === "string" ? data.creator_avatar_url : null,
    privacyLevels: options.filter(isPrivacyLevel),
    commentsDisabled: data.comment_disabled,
    duetDisabled: data.duet_disabled,
    stitchDisabled: data.stitch_disabled,
    maxVideoDurationSeconds: duration,
  };
}

type VideoMetadata = {
  mimeType: string;
  durationSeconds: number;
  width?: number;
  height?: number;
  framesPerSecond?: number;
  codec?: string;
};

type VideoMedia = VideoMetadata &
  ({ source?: "FILE_UPLOAD"; bytes: ArrayBuffer } | PullVideoMedia);
type PullVideoMedia = { source: "PULL_FROM_URL"; url: string; sizeBytes: number };

function parsePullUrl(raw: string | undefined): URL | null {
  const url = typeof raw === "string" ? URL.parse(raw) : null;
  if (
    !url ||
    url.protocol !== "https:" ||
    url.href !== raw ||
    url.username ||
    url.password ||
    url.port ||
    raw.includes("?") ||
    raw.includes("#") ||
    !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*$/u.test(url.hostname) ||
    !/^\/(?:[A-Za-z0-9._~-]+\/)*[A-Za-z0-9._~-]*$/u.test(url.pathname)
  ) {
    return null;
  }
  return url;
}

function requireVerifiedPullUrl(mediaUrl: string, serverPrefix?: string): string {
  const prefix = parsePullUrl(serverPrefix);
  if (!prefix || prefix.pathname === "/" || !prefix.pathname.endsWith("/")) {
    throw new TikTokPostingError("invalid_verified_video_url_prefix");
  }
  const video = parsePullUrl(mediaUrl);
  if (
    !video ||
    video.origin !== prefix.origin ||
    !video.pathname.startsWith(prefix.pathname) ||
    video.pathname.endsWith("/")
  ) {
    throw new TikTokPostingError("invalid_pull_video_url");
  }
  return video.href;
}

export function validateTikTokVideo({
  sizeBytes,
  mimeType,
  durationSeconds,
  width,
  height,
  framesPerSecond,
  codec,
}: VideoMetadata & { sizeBytes: number }): void {
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > TIKTOK_MAX_UPLOAD_BYTES) {
    throw new TikTokPostingError("unsupported_file_size");
  }
  if (!["video/mp4", "video/quicktime", "video/webm"].includes(mimeType)) {
    throw new TikTokPostingError("unsupported_media_type");
  }
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || durationSeconds > 600) {
    throw new TikTokPostingError("invalid_video_duration");
  }
  if (width !== undefined || height !== undefined) {
    for (const dimension of [width, height]) {
      if (
        typeof dimension !== "number" ||
        !Number.isInteger(dimension) ||
        dimension < 360 ||
        dimension > 4096
      ) {
        throw new TikTokPostingError("unsupported_video_dimensions");
      }
    }
  }
  if (
    framesPerSecond !== undefined &&
    (!Number.isFinite(framesPerSecond) || framesPerSecond < 23 || framesPerSecond > 60)
  ) {
    throw new TikTokPostingError("unsupported_video_frame_rate");
  }
  if (codec !== undefined && !["h264", "hevc", "h265", "vp8", "vp9"].includes(codec)) {
    throw new TikTokPostingError("unsupported_video_codec");
  }
}

export function validateTikTokConsent(consent: TikTokPostConsent, durationSeconds: number): void {
  const toggles = [
    consent?.allowComments,
    consent?.allowDuet,
    consent?.allowStitch,
    consent?.brandOrganic,
    consent?.brandedContent,
    consent?.isAigc,
  ];
  if (
    consent?.acceptedMusicUsage !== true ||
    typeof consent.creatorUsername !== "string" ||
    !consent.creatorUsername.trim() ||
    !isPrivacyLevel(consent.privacyLevel) ||
    typeof consent.title !== "string" ||
    consent.title.length > 2200 ||
    toggles.some((toggle) => typeof toggle !== "boolean")
  ) {
    throw new TikTokPostingError("explicit_consent_required");
  }
  if (consent.brandedContent) {
    if (!["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS"].includes(consent.privacyLevel)) {
      throw new TikTokPostingError("invalid_branded_content_privacy");
    }
    if (consent.acceptedBrandedContentPolicy !== true) {
      throw new TikTokPostingError("branded_content_consent_required");
    }
  }
  const cover = consent.videoCoverTimestampMs;
  if (
    cover !== undefined &&
    (!Number.isInteger(cover) || cover < 0 || cover >= durationSeconds * 1000)
  ) {
    throw new TikTokPostingError("invalid_video_cover_timestamp");
  }
}

export async function publishTikTokVideo(
  {
    accessToken,
    media,
    consent,
    verifiedVideoUrlPrefix,
  }: Credentials & {
    media: VideoMedia;
    consent: TikTokPostConsent;
    /** A TikTok-verified directory URL from server configuration only. */
    verifiedVideoUrlPrefix?: string;
  },
  fetcher: typeof fetch = fetch,
): Promise<{ publishId: string }> {
  const byteLength = media.source === "PULL_FROM_URL" ? media.sizeBytes : media.bytes.byteLength;
  validateTikTokVideo({ ...media, sizeBytes: byteLength });
  validateTikTokConsent(consent, media.durationSeconds);
  const sourceInfo =
    media.source === "PULL_FROM_URL"
      ? {
          source: "PULL_FROM_URL",
          video_url: requireVerifiedPullUrl(media.url, verifiedVideoUrlPrefix),
        }
      : {
          source: "FILE_UPLOAD",
          video_size: byteLength,
          chunk_size: byteLength,
          total_chunk_count: 1,
        };

  const creator = await queryTikTokCreatorInfo({ accessToken }, fetcher);
  if (creator.creatorUsername !== consent.creatorUsername) {
    throw new TikTokPostingError("creator_changed");
  }
  if (!creator.privacyLevels.includes(consent.privacyLevel)) {
    throw new TikTokPostingError("privacy_level_unavailable");
  }
  if (media.durationSeconds > creator.maxVideoDurationSeconds) {
    throw new TikTokPostingError("creator_video_duration_exceeded");
  }
  if (
    (creator.commentsDisabled && consent.allowComments) ||
    (creator.duetDisabled && consent.allowDuet) ||
    (creator.stitchDisabled && consent.allowStitch)
  ) {
    throw new TikTokPostingError("creator_interaction_unavailable");
  }

  const data = await postJson(
    "video/init/",
    accessToken,
    {
      post_info: {
        title: consent.title,
        privacy_level: consent.privacyLevel,
        disable_comment: !consent.allowComments,
        disable_duet: !consent.allowDuet,
        disable_stitch: !consent.allowStitch,
        brand_organic_toggle: consent.brandOrganic,
        brand_content_toggle: consent.brandedContent,
        is_aigc: consent.isAigc,
        video_cover_timestamp_ms: consent.videoCoverTimestampMs,
      },
      source_info: sourceInfo,
    },
    fetcher,
  );
  const publishId = data.publish_id;
  if (typeof publishId !== "string" || !publishId.trim() || publishId.length > 64) {
    throw new TikTokPostingError("missing_publish_id", undefined, undefined, "ambiguous");
  }
  if (media.source === "PULL_FROM_URL") return { publishId };

  const uploadUrl = typeof data.upload_url === "string" ? URL.parse(data.upload_url) : null;
  if (
    uploadUrl?.origin !== "https://open-upload.tiktokapis.com" ||
    uploadUrl.username ||
    uploadUrl.password
  ) {
    throw new TikTokPostingError("invalid_upload_url", undefined, publishId);
  }

  const result = await fetcher(uploadUrl, {
    method: "PUT",
    headers: {
      "Content-Type": media.mimeType,
      "Content-Length": String(byteLength),
      "Content-Range": `bytes 0-${byteLength - 1}/${byteLength}`,
    },
    body: media.bytes,
    redirect: "error",
  }).catch(() => {
    throw new TikTokPostingError("upload_request_failed", undefined, publishId);
  });
  if (result.status !== 201) {
    throw new TikTokPostingError(`upload_response_${result.status}`, undefined, publishId);
  }
  return { publishId };
}

export async function fetchTikTokPublishStatus(
  { accessToken, publishId }: Credentials & { publishId: string },
  fetcher: typeof fetch = fetch,
): Promise<{ status: string; failReason: string | null; uploadedBytes: number | null }> {
  if (!publishId?.trim() || publishId.length > 64) {
    throw new TikTokPostingError("invalid_publish_id");
  }
  const data = await postJson("status/fetch/", accessToken, { publish_id: publishId }, fetcher);
  if (typeof data.status !== "string" || !data.status) {
    throw new TikTokPostingError("missing_publish_status");
  }
  return {
    status: data.status,
    failReason: typeof data.fail_reason === "string" ? data.fail_reason : null,
    uploadedBytes: typeof data.uploaded_bytes === "number" ? data.uploaded_bytes : null,
  };
}
