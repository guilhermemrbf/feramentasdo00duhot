import type { SupabaseClient } from "@supabase/supabase-js";
import type { PostkitDatabase } from "./postkit-database";

export async function uploadReelCovers(
  client: SupabaseClient<PostkitDatabase>,
  workspace: string,
  queue: readonly { assetId: string }[],
  files: ReadonlyMap<string, File>,
  cache: WeakMap<File, { workspace: string; id: string }>,
  sharedCover?: File,
) {
  const ids = new Map<string, string>();
  for (const { assetId } of queue) {
    const file = sharedCover ?? files.get(assetId);
    if (!file || ids.has(assetId)) continue;
    const existing = cache.get(file);
    if (existing?.workspace === workspace) {
      ids.set(assetId, existing.id);
      continue;
    }
    const id = crypto.randomUUID();
    const path = workspace + "/" + id + "/reel-cover.jpg";
    const bucket = client.storage.from("postkit-media");
    const upload = await bucket.upload(path, file, { contentType: "image/jpeg" });
    if (upload.error) throw upload.error;
    const stored = await client.from("media_assets").insert({
      id, workspace_id: workspace, original_filename: file.name, storage_path: path,
      mime_type: "image/jpeg", size_bytes: file.size, status: "uploaded",
    });
    if (stored.error) {
      await bucket.remove([path]);
      throw stored.error;
    }
    cache.set(file, { workspace, id });
    ids.set(assetId, id);
  }
  return ids;
}
