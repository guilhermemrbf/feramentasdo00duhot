const uploadEndpoint = "https://www.googleapis.com/upload/youtube/v3/videos";
const supportedVideoTypes = new Set(["video/mp4", "video/quicktime"]);

export interface YouTubeShortInput {
  accessToken: string;
  title: string;
  description?: string;
  categoryId?: string;
  publishAt: string;
  privacyStatus?: "private" | "public";
  video: Blob;
  selfDeclaredMadeForKids: boolean;
}

export class YouTubeUploadError extends Error {
  readonly stage: "initiation" | "upload";
  readonly outcome: "rejected" | "ambiguous";
  readonly status?: number;
  readonly videoId?: string;

  constructor(
    stage: YouTubeUploadError["stage"],
    outcome: YouTubeUploadError["outcome"],
    status?: number,
    videoId?: string,
  ) {
    super(outcome === "ambiguous" ? "Resultado do envio ao YouTube incerto." : "Envio recusado pelo YouTube.");
    this.name = "YouTubeUploadError";
    this.stage = stage;
    this.outcome = outcome;
    this.status = status;
    this.videoId = videoId;
  }
}

export async function scheduleYouTubeShort(
  input: YouTubeShortInput,
  fetchImpl: typeof fetch = fetch,
): Promise<{ videoId: string; publishAt?: string }> {
  const privateOnly = input.privacyStatus === "private";
  const title = input.title.trim();
  const publishTime = Date.parse(input.publishAt);
  if (
    !input.accessToken.trim() ||
    !title ||
    [...title].length > 100 ||
    /[<>]/u.test(title) ||
    Buffer.byteLength(input.description ?? "") > 5_000 ||
    /[<>]/u.test(input.description ?? "") ||
    (input.categoryId !== undefined && !/^\d+$/u.test(input.categoryId)) ||
    (input.privacyStatus !== undefined && !["private", "public"].includes(input.privacyStatus)) ||
    typeof input.selfDeclaredMadeForKids !== "boolean"
  ) {
    throw new TypeError("Configuração inválida para envio ao YouTube.");
  }
  if (
    !/(?:Z|[+-]\d{2}:\d{2})$/iu.test(input.publishAt) ||
    !Number.isFinite(publishTime) ||
    (!privateOnly && publishTime <= Date.now())
  ) {
    throw new TypeError("Informe um horário futuro com fuso para agendar no YouTube.");
  }
  if (!input.video.size || !supportedVideoTypes.has(input.video.type)) {
    throw new TypeError("Informe um vídeo MP4 ou MOV válido para o YouTube.");
  }

  const publishAt = privateOnly ? undefined : new Date(publishTime).toISOString();
  const authorization = `Bearer ${input.accessToken}`;
  const endpoint = new URL(uploadEndpoint);
  endpoint.search = new URLSearchParams({
    uploadType: "resumable",
    part: "snippet,status",
    ...(privateOnly ? { notifySubscribers: "false" } : {}),
  }).toString();

  const initiation = await fetchImpl(endpoint, {
    method: "POST",
    redirect: "manual",
    headers: {
      Authorization: authorization,
      "Content-Type": "application/json",
      "X-Upload-Content-Length": String(input.video.size),
      "X-Upload-Content-Type": input.video.type,
    },
    body: JSON.stringify({
      snippet: {
        title,
        description: input.description ?? "",
        categoryId: input.categoryId ?? "22",
      },
      status: {
        privacyStatus: "private",
        publishAt,
        selfDeclaredMadeForKids: input.selfDeclaredMadeForKids,
      },
    }),
  }).catch(() => {
    throw new YouTubeUploadError("initiation", "rejected");
  });

  if (!initiation.ok) {
    throw new YouTubeUploadError("initiation", "rejected", initiation.status);
  }

  const location = initiation.headers.get("Location");
  const session = location && URL.canParse(location) ? new URL(location) : null;
  if (
    !session ||
    session.origin !== endpoint.origin ||
    session.pathname !== endpoint.pathname ||
    session.username ||
    session.password ||
    !session.searchParams.get("upload_id") ||
    (!privateOnly && publishTime <= Date.now())
  ) {
    throw new YouTubeUploadError("initiation", "rejected", initiation.status);
  }

  // A response can be lost after Google has accepted the video. The caller must
  // reconcile an ambiguous upload before trying to start a new upload session.
  const upload = await fetchImpl(session, {
    method: "PUT",
    redirect: "manual",
    headers: {
      Authorization: authorization,
      "Content-Type": input.video.type,
      "Content-Length": String(input.video.size),
    },
    body: input.video,
  }).catch(() => {
    throw new YouTubeUploadError("upload", "ambiguous");
  });

  if (!upload.ok) {
    const isDefinitiveRejection = [400, 401, 403, 413, 415, 422, 429].includes(upload.status);
    throw new YouTubeUploadError("upload", isDefinitiveRejection ? "rejected" : "ambiguous", upload.status);
  }

  const response = (await upload.json().catch(() => null)) as {
    id?: unknown;
    status?: { privacyStatus?: string; publishAt?: string };
  } | null;
  const videoId = typeof response?.id === "string" && response.id ? response.id : undefined;
  if (
    !videoId ||
    response?.status?.privacyStatus !== "private" ||
    (privateOnly
      ? response.status.publishAt != null
      : Date.parse(response.status.publishAt ?? "") !== publishTime)
  ) {
    throw new YouTubeUploadError("upload", "ambiguous", upload.status, videoId);
  }

  return publishAt ? { videoId, publishAt } : { videoId };
}
