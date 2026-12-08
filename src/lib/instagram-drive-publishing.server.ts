import type { SupabaseClient } from "@supabase/supabase-js";
import type { LeasedInstagramPost, PostkitDatabase } from "./postkit-database";
import { createDriveReader, type DriveMediaMime } from "./instagram-drive.server.ts";
import { DrivePublishError } from "./instagram-drive.ts";

const stagingBucket = "postkit-drive-staging";

export async function cleanupDriveStaging(db: SupabaseClient<PostkitDatabase>, postId?: string) {
  const rows = db.from("instagram_drive_staging").select("path");
  const { data, error } = await (
    postId
      ? rows.eq("post_id", postId)
      : rows.lt("expires_at", new Date().toISOString()).order("expires_at")
  ).limit(50);
  if (error) return false;
  const paths = (data ?? []).map((row) => row.path);
  if (!paths.length) return true;
  const removed = await db.storage.from(stagingBucket).remove(paths);
  if (removed.error) return false;
  const removedRows = await db.from("instagram_drive_staging").delete().in("path", paths);
  return !removedRows.error;
}

export async function stageDriveMedia(
  db: SupabaseClient<PostkitDatabase>,
  post: LeasedInstagramPost,
  mime: DriveMediaMime,
  reader = createDriveReader(),
) {
  const scope = {
    workspaceId: post.workspace_id,
    accountId: post.instagram_account_id,
  };
  const file = await db
    .from("instagram_drive_files")
    .select("folder_id,file_id,revision,checksum,size_bytes,content_kind")
    .eq("media_asset_id", post.media_asset_id)
    .eq("workspace_id", scope.workspaceId)
    .eq("account_id", scope.accountId)
    .maybeSingle();
  if (file.error) throw new DrivePublishError("drive_transfer");
  if (!file.data) throw new DrivePublishError("drive_unavailable");
  const source = await db
    .from("instagram_drive_sources")
    .select("folder_id")
    .eq("workspace_id", scope.workspaceId)
    .eq("account_id", scope.accountId)
    .eq("content_kind", file.data.content_kind)
    .maybeSingle();
  if (source.error) throw new DrivePublishError("drive_transfer");
  if (file.data.folder_id !== source.data?.folder_id)
    throw new DrivePublishError("drive_unavailable");
  if (!post.worker_lease_id) throw new DrivePublishError("drive_transfer");
  const image = mime === "image/jpeg" || mime === "image/png";
  if (image && (file.data.content_kind !== "story" || post.content_type !== "story"))
    throw new DrivePublishError("drive_unavailable");

  const path = `${scope.workspaceId}/${post.id}/${post.worker_lease_id}.${image ? "jpg" : mime === "video/mp4" ? "mp4" : "mov"}`;
  const record = await db.from("instagram_drive_staging").insert({ path, post_id: post.id });
  if (record.error) throw new DrivePublishError("drive_transfer");
  try {
    const stream = await reader.download(
      file.data.folder_id,
      file.data,
      AbortSignal.timeout(55_000),
      mime,
    );
    const body = image ? await prepareDriveStoryImage(stream) : stream;
    const storage = db.storage.from(stagingBucket);
    const uploaded = await storage.upload(path, body, {
      contentType: image ? "image/jpeg" : mime,
      duplex: "half",
    });
    if (uploaded.error) {
      // The SDK can wrap a stream error. Only report a specific code from our own validation.
      if (uploaded.error.cause instanceof DrivePublishError) throw uploaded.error.cause;
      throw new DrivePublishError("drive_transfer");
    }
    const signed = await storage.createSignedUrl(path, 3600);
    if (signed.error || !signed.data?.signedUrl) throw new DrivePublishError("drive_transfer");
    return signed.data.signedUrl;
  } catch (error) {
    if (error instanceof DrivePublishError) throw error;
    throw new DrivePublishError("drive_transfer");
  }
}

export async function prepareDriveStoryImage(stream: ReadableStream<Uint8Array>) {
  const { default: sharp } = await import("sharp");
  const bytes = Buffer.from(await new Response(stream).arrayBuffer());
  const output = await sharp(bytes, { limitInputPixels: 40_000_000 })
    .rotate()
    .resize({ width: 1080, height: 1920, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#000000" })
    .toColourspace("srgb")
    .jpeg({ quality: 90 })
    .toBuffer();
  if (!output.length || output.length > 8_000_000) throw new DrivePublishError("drive_transfer");
  return output;
}

/** Preview a previously authorized Drive reference through the private, expiring staging bucket. */
export async function stageDriveStoryPreview(
  db: SupabaseClient<PostkitDatabase>,
  scope: { workspaceId: string; accountId: string },
  file: {
    folder_id: string;
    file_id: string;
    revision: string;
    checksum: string;
    size_bytes: number;
  },
  mime: DriveMediaMime,
  reader = createDriveReader(),
) {
  const image = mime.startsWith("image/");
  const id = crypto.randomUUID();
  const path =
    "preview/" +
    scope.workspaceId +
    "/" +
    scope.accountId +
    "/" +
    id +
    (image ? ".jpg" : mime === "video/mp4" ? ".mp4" : ".mov");
  const bucket = db.storage.from("postkit-drive-staging");
  // Use the existing private staging and expiration cleanup; never make a Drive file public.
  const registered = await db.from("instagram_drive_staging").insert({ path, post_id: id });
  if (registered.error) throw new Error("Não foi possível preparar a prévia.");
  try {
    const stream = await reader.download(file.folder_id, file, AbortSignal.timeout(55_000), mime);
    const body = image ? await prepareDriveStoryImage(stream) : stream;
    const upload = await bucket.upload(path, body, {
      contentType: image ? "image/jpeg" : mime,
      duplex: "half",
    });
    if (upload.error) throw upload.error;
    const signed = await bucket.createSignedUrl(path, 3600);
    if (signed.error || !signed.data?.signedUrl)
      throw new Error("Não foi possível gerar a prévia.");
    return { url: signed.data.signedUrl, mime: image ? "image/jpeg" : mime };
  } catch {
    const removed = await bucket.remove([path]);
    if (!removed.error) await db.from("instagram_drive_staging").delete().eq("path", path);
    throw new Error(
      "Não foi possível visualizar a mídia do Drive. Verifique o arquivo e tente novamente.",
    );
  }
}
