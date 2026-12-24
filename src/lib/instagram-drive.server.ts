import { createHash, createHmac } from "node:crypto";
import { JWT } from "google-auth-library";
import { DrivePublishError, driveFileLimit, driveVideoMaxBytes } from "./instagram-drive.ts";

const folderMime = "application/vnd.google-apps.folder";
const metadataFields =
  "id,name,mimeType,trashed,size,parents,md5Checksum,headRevisionId,capabilities(canDownload),videoMediaMetadata(width,height,durationMillis)";
const idPattern = /^[\w-]{10,120}$/;
const safeVersion = /^[\w-]{1,200}$/;
const checksumPattern = /^[a-f0-9]{32}$/;

type DriveFile = {
  id: string;
  name: string;
  mimeType: string;
  trashed?: boolean;
  size?: string;
  parents?: string[];
  md5Checksum?: string;
  headRevisionId?: string;
  capabilities?: { canDownload?: boolean };
  videoMediaMetadata?: { width?: number; height?: number; durationMillis?: string };
};

export type DriveMediaMime = "video/mp4" | "video/quicktime" | "image/jpeg" | "image/png";
type DriveContentKind = "reel" | "story";

export type DriveLibraryEntry = {
  file_id: string;
  revision: string;
  checksum: string;
  size_bytes: number;
  filename: string;
  mime: DriveMediaMime;
};

export class DriveLibraryError extends Error {}

async function driveReadError(response: Response) {
  const body = (await response.json().catch(() => null)) as {
    error?: { errors?: { reason?: string }[] };
  } | null;
  const quota = body?.error?.errors?.some(({ reason }) =>
    [
      "downloadQuotaExceeded",
      "rateLimitExceeded",
      "userRateLimitExceeded",
      "dailyLimitExceeded",
    ].includes(reason ?? ""),
  );
  if (response.status === 429 || quota) return new DrivePublishError("drive_rate_limit");
  if (response.status === 404) return new DrivePublishError("drive_file_not_found");
  if (response.status === 403) return new DrivePublishError("drive_download_denied");
  return new DrivePublishError("drive_transfer");
}

let credentials: JWT | undefined;

export function driveIntegrationEmail() {
  return process.env.GOOGLE_DRIVE_SERVICE_ACCOUNT_PRIVATE_KEY?.trim() &&
    process.env.INSTAGRAM_OAUTH_STATE_SECRET?.trim()
    ? process.env.GOOGLE_DRIVE_SERVICE_ACCOUNT_EMAIL?.trim() || null
    : null;
}

export function driveFolderChallenge(workspaceId: string, accountId: string, folderId: string) {
  const secret = process.env.INSTAGRAM_OAUTH_STATE_SECRET;
  if (!secret) throw new DriveLibraryError("O Google Drive ainda não está ativado.");
  const token = createHmac("sha256", secret)
    .update(`instagram-drive-folder/v1|${workspaceId}|${accountId}|${folderId}`)
    .digest("hex")
    .slice(0, 32);
  return `MOUSEHOT-${token}`;
}

async function driveToken() {
  const email = driveIntegrationEmail();
  if (!email) throw new DriveLibraryError("O Google Drive ainda não está ativado.");
  credentials ??= new JWT({
    email,
    key: process.env.GOOGLE_DRIVE_SERVICE_ACCOUNT_PRIVATE_KEY!.trim().replace(/\\n/g, "\n"),
    scopes: ["https://www.googleapis.com/auth/drive.readonly"],
  });
  const { token } = await credentials.getAccessToken().catch(() => ({ token: null }));
  if (!token) throw new DriveLibraryError("A integração com o Google Drive está indisponível.");
  return token;
}

export function driveLibraryEntry(
  file: DriveFile,
  folderId: string,
  content: DriveContentKind = "reel",
): DriveLibraryEntry | null {
  const size = Number(file.size);
  const checksum = file.md5Checksum?.toLowerCase() ?? "";
  if (
    !idPattern.test(file.id) ||
    !safeVersion.test(file.headRevisionId ?? "") ||
    !checksumPattern.test(checksum) ||
    !Number.isSafeInteger(size) ||
    size < 1 ||
    size > driveVideoMaxBytes ||
    file.trashed ||
    !file.parents?.includes(folderId) ||
    !file.capabilities?.canDownload ||
    !file.name ||
    !(
      (["video/mp4", "video/quicktime"].includes(file.mimeType) &&
        /\.(mp4|mov)$/i.test(file.name)) ||
      (content === "story" &&
        ((file.mimeType === "image/jpeg" && /\.jpe?g$/i.test(file.name)) ||
          (file.mimeType === "image/png" && /\.png$/i.test(file.name))))
    )
  )
    return null;
  return {
    file_id: file.id,
    revision: file.headRevisionId!,
    checksum,
    size_bytes: size,
    filename: file.name.slice(0, 200),
    mime: file.mimeType as DriveMediaMime,
  };
}

export function createDriveReader(token = driveToken, fetcher = fetch) {
  async function request(
    path: string,
    params: Record<string, string>,
    signal: AbortSignal,
    range?: string,
  ) {
    const url = new URL("https://www.googleapis.com/drive/v3/files" + path);
    url.search = new URLSearchParams({ ...params, supportsAllDrives: "true" }).toString();
    return fetcher(url, {
      signal,
      redirect: "error",
      headers: { Authorization: "Bearer " + (await token()), ...(range ? { Range: range } : {}) },
    });
  }

  async function metadata(id: string, signal: AbortSignal) {
    if (!idPattern.test(id)) throw new DriveLibraryError("Identificador do Drive inválido.");
    const response = await request("/" + id, { fields: metadataFields }, signal);
    if (response.status === 403 || response.status === 404) return null;
    if (!response.ok) throw new DriveLibraryError("O Google Drive não respondeu. Tente novamente.");
    return (await response.json()) as DriveFile;
  }

  async function list(query: string, fields: string, signal: AbortSignal, pageToken = "") {
    const response = await request(
      "",
      {
        q: query,
        fields: `nextPageToken,incompleteSearch,files(${fields})`,
        pageSize: "100",
        includeItemsFromAllDrives: "true",
        ...(pageToken ? { pageToken } : {}),
      },
      signal,
    );
    if (!response.ok) throw new DriveLibraryError("Não foi possível listar os arquivos da pasta.");
    const data = (await response.json()) as {
      files?: DriveFile[];
      nextPageToken?: string;
      incompleteSearch?: boolean;
    };
    if (!Array.isArray(data.files) || data.incompleteSearch)
      throw new DriveLibraryError("O Google Drive não retornou a lista completa. Tente novamente.");
    return { files: data.files, next: data.nextPageToken };
  }

  async function validateMedia(
    folderId: string,
    expected: Pick<DriveLibraryEntry, "file_id" | "revision" | "checksum" | "size_bytes">,
    signal: AbortSignal,
    content: DriveContentKind = "reel",
    expectedMime?: DriveMediaMime,
  ) {
    if (!idPattern.test(expected.file_id)) throw new DrivePublishError("drive_unavailable");
    const detail = await request("/" + expected.file_id, { fields: metadataFields }, signal);
    if (!detail.ok) throw await driveReadError(detail);
    const file = (await detail.json()) as DriveFile;
    if (file.trashed) throw new DrivePublishError("drive_file_not_found");
    if (typeof file.name !== "string" || !file.name) throw new DrivePublishError("drive_changed");
    let current = driveLibraryEntry(file, folderId, content);
    if (!file.parents?.includes(folderId)) {
      if (!idPattern.test(folderId)) throw new DrivePublishError("drive_folder_access");
      const access = await request("/" + folderId, { fields: "id,mimeType,trashed" }, signal);
      if (!access.ok) {
        const issue = await driveReadError(access);
        if (issue.code === "drive_file_not_found" || issue.code === "drive_download_denied")
          throw new DrivePublishError("drive_folder_access");
        throw issue;
      }
      const directory = (await access.json()) as DriveFile;
      if (directory.id !== folderId || directory.mimeType !== folderMime || directory.trashed)
        throw new DrivePublishError("drive_folder_access");
      // A leitura individual pode omitir os pais. Confirme pelo ID na lista
      // da pasta autorizada antes de baixar, mesmo se houver nomes duplicados.
      const name = file.name.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
      const query = `'${folderId}' in parents and trashed = false and name = '${name}'`;
      let next = "";
      const visited = new Set<string>();
      for (;;) {
        const page = await list(query, "id", signal, next);
        if (page.files.some(({ id }) => id === expected.file_id)) break;
        if (!page.next) throw new DrivePublishError("drive_file_moved");
        if (visited.has(page.next) || visited.size >= 25)
          throw new DrivePublishError("drive_transfer");
        visited.add(page.next);
        next = page.next;
      }
      current = driveLibraryEntry({ ...file, parents: [folderId] }, folderId, content);
    }
    if (!file.capabilities?.canDownload) throw new DrivePublishError("drive_download_denied");
    if (
      !current ||
      (expectedMime !== undefined && current.mime !== expectedMime) ||
      current.revision !== expected.revision ||
      current.checksum !== expected.checksum ||
      current.size_bytes !== expected.size_bytes
    )
      throw new DrivePublishError("drive_changed");
    return { mime: current.mime, video: file.videoMediaMetadata };
  }

  async function openMedia(
    folderId: string,
    expected: Pick<DriveLibraryEntry, "file_id" | "revision" | "checksum" | "size_bytes">,
    signal: AbortSignal,
    range?: string,
    content: DriveContentKind = "reel",
    expectedMime?: DriveMediaMime,
  ) {
    const current = await validateMedia(folderId, expected, signal, content, expectedMime);
    const response = await request("/" + expected.file_id, { alt: "media" }, signal, range);
    if (!response.ok) throw await driveReadError(response);
    if (!response.body) throw new DrivePublishError("drive_transfer");
    return { body: response.body, mime: current.mime };
  }

  return {
    async inspectVideo(
      folderId: string,
      expected: Pick<DriveLibraryEntry, "file_id" | "revision" | "checksum" | "size_bytes">,
      mime: "video/mp4" | "video/quicktime",
      signal = AbortSignal.timeout(12_000),
    ) {
      const { video } = await validateMedia(folderId, expected, signal, "reel", mime);
      const duration = Number(video?.durationMillis) / 1000;
      const width = video?.width ?? 0;
      const height = video?.height ?? 0;
      if (
        !Number.isFinite(duration) ||
        duration <= 0 ||
        !Number.isSafeInteger(width) ||
        width <= 0 ||
        !Number.isSafeInteger(height) ||
        height <= 0
      )
        throw new DriveLibraryError("O Google Drive ainda não tem os dados técnicos deste vídeo.");
      return { duration, width, height };
    },
    async scan(folderId: string, marker?: string, content: DriveContentKind = "reel") {
      const signal = AbortSignal.timeout(25_000);
      const folder = await metadata(folderId, signal);
      if (!folder || folder.trashed || folder.mimeType !== folderMime)
        throw new DriveLibraryError(
          "Compartilhe a pasta do Google Drive com o e-mail da integração como Leitor.",
        );
      const parent = `'${folderId}' in parents and trashed = false`;
      if (marker) {
        if (!/^MOUSEHOT-[a-f0-9]{32}$/.test(marker))
          throw new DriveLibraryError("Confirmação de pasta inválida.");
        const proof = await list(
          `${parent} and mimeType = '${folderMime}' and name = '${marker}'`,
          "id,name",
          signal,
        );
        if (!proof.files.some((item) => item.name === marker))
          throw new DriveLibraryError(
            "Crie a subpasta com o nome de confirmação dentro da pasta vinculada.",
          );
      }
      const mediaQuery =
        content === "story"
          ? "mimeType = 'video/mp4' or mimeType = 'video/quicktime' or mimeType = 'image/jpeg' or mimeType = 'image/png'"
          : "mimeType = 'video/mp4' or mimeType = 'video/quicktime'";
      const files = new Map<string, DriveLibraryEntry>();
      let skipped = 0;
      let pageToken = "";
      const tokens = new Set<string>();
      do {
        const page = await list(`${parent} and (${mediaQuery})`, metadataFields, signal, pageToken);
        for (const item of page.files) {
          const entry = driveLibraryEntry(
            item.parents?.length ? item : { ...item, parents: [folderId] },
            folderId,
            content,
          );
          if (entry) files.set(entry.file_id, entry);
          else skipped++;
        }
        if (
          files.size > driveFileLimit ||
          tokens.size >= 25 ||
          (page.next && tokens.has(page.next))
        )
          throw new DriveLibraryError("Use uma pasta com até 1.000 arquivos para esta biblioteca.");
        pageToken = page.next ?? "";
        if (pageToken) tokens.add(pageToken);
      } while (pageToken);
      return {
        name: folder.name?.trim().slice(0, 180) || "Google Drive",
        files: [...files.values()],
        skipped,
      };
    },

    async download(
      folderId: string,
      expected: Pick<DriveLibraryEntry, "file_id" | "revision" | "checksum" | "size_bytes">,
      signal: AbortSignal,
      mime?: DriveMediaMime,
    ) {
      const resource = await openMedia(
        folderId,
        expected,
        signal,
        undefined,
        mime?.startsWith("image/") ? "story" : "reel",
        mime,
      );
      return verifyDriveVideoStream(resource.body, expected, resource.mime);
    },
    async checkDownload(
      folderId: string,
      expected: Pick<DriveLibraryEntry, "file_id" | "revision" | "checksum" | "size_bytes">,
      signal = AbortSignal.timeout(12_000),
      content: DriveContentKind = "reel",
    ) {
      const reader = (
        await openMedia(folderId, expected, signal, "bytes=0-0", content)
      ).body.getReader();
      try {
        const result = await reader.read();
        if (!result.value?.byteLength) throw new DrivePublishError("drive_transfer");
      } finally {
        await reader.cancel().catch(() => {});
      }
    },
  };
}

export function verifyDriveVideoStream(
  body: ReadableStream<Uint8Array>,
  expected: Pick<DriveLibraryEntry, "checksum" | "size_bytes">,
  mime: DriveMediaMime = "video/mp4",
) {
  const hash = createHash("md5");
  const prefix = new Uint8Array(12);
  let received = 0;
  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        if (received < prefix.length)
          prefix.set(chunk.subarray(0, prefix.length - received), received);
        received += chunk.byteLength;
        if (received > expected.size_bytes) throw new DrivePublishError("drive_changed");
        hash.update(chunk);
        controller.enqueue(chunk);
      },
      flush() {
        if (received !== expected.size_bytes || hash.digest("hex") !== expected.checksum)
          throw new DrivePublishError("drive_changed");
        const valid =
          mime === "image/jpeg"
            ? received >= 3 && prefix[0] === 255 && prefix[1] === 216 && prefix[2] === 255
            : mime === "image/png"
              ? received >= 8 &&
                [137, 80, 78, 71, 13, 10, 26, 10].every((value, i) => prefix[i] === value)
              : received >= prefix.length &&
                new TextDecoder("ascii").decode(prefix.subarray(4, 8)) === "ftyp";
        if (!valid) throw new DrivePublishError("drive_transfer");
      },
    }),
  );
}
