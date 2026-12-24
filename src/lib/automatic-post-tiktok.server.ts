const apiBase = "https://open.tiktokapis.com/v2/post/publish/";
// The adapter sends a single chunk and keeps it in memory.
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
};

type Credentials = { accessToken: string };

export class TikTokPostingError extends Error {
  readonly code: string;
  readonly logId?: string;
  readonly publishId?: string;

  constructor(code: string, logId?: string, publishId?: string) {
    super(`TikTok Content Posting API: ${code}`);
    this.name = "TikTokPostingError";
    this.code = code;
    this.logId = logId;
    this.publishId = publishId;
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

  const response = await fetcher(apiBase + endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json; charset=UTF-8",
    },
    body: JSON.stringify(body),
    redirect: "error",
  }).catch(() => {
    throw new TikTokPostingError("request_failed");
  });
  const payload: ApiEnvelope | null = await response.json().catch(() => null);
  if (!response.ok || payload?.error?.code !== "ok") {
    const providerCode = payload?.error?.code;
    throw new TikTokPostingError(
      providerCode && providerCode !== "ok" ? providerCode : `unexpected_response_${response.status}`,
      payload?.error?.log_id,
    );
  }
  if (!payload.data || typeof payload.data !== "object") {
    throw new TikTokPostingError("missing_response_data");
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
    !data.creator_username ||
    typeof data.creator_nickname !== "string" ||
    !Array.isArray(options) ||
    typeof duration !== "number" ||
    !Number.isFinite(duration) ||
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

type VideoMedia = { bytes: ArrayBuffer; mimeType: string; durationSeconds: number };

export async function publishTikTokVideo(
  { accessToken, media, consent }: Credentials & { media: VideoMedia; consent: TikTokPostConsent },
  fetcher: typeof fetch = fetch,
): Promise<{ publishId: string }> {
  const byteLength = media.bytes.byteLength;
  if (byteLength < 1 || byteLength > TIKTOK_MAX_UPLOAD_BYTES) {
    throw new TikTokPostingError("unsupported_file_size");
  }
  if (!["video/mp4", "video/quicktime", "video/webm"].includes(media.mimeType)) {
    throw new TikTokPostingError("unsupported_media_type");
  }
  if (!Number.isFinite(media.durationSeconds) || media.durationSeconds <= 0) {
    throw new TikTokPostingError("invalid_video_duration");
  }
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
    !consent.creatorUsername ||
    !isPrivacyLevel(consent.privacyLevel) ||
    typeof consent.title !== "string" ||
    consent.title.length > 2200 ||
    toggles.some((toggle) => typeof toggle !== "boolean")
  ) {
    throw new TikTokPostingError("explicit_consent_required");
  }
  if (consent.brandedContent && consent.privacyLevel === "SELF_ONLY") {
    throw new TikTokPostingError("invalid_branded_content_privacy");
  }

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
      },
      source_info: {
        source: "FILE_UPLOAD",
        video_size: byteLength,
        chunk_size: byteLength,
        total_chunk_count: 1,
      },
    },
    fetcher,
  );
  const publishId = data.publish_id;
  if (typeof publishId !== "string" || !publishId) {
    throw new TikTokPostingError("missing_publish_id");
  }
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
