import type { SupabaseClient } from "@supabase/supabase-js";
import type { PostkitDatabase } from "../postkit-database";

/** Historical revisions may exceed the current Drive folder's 1,000-file limit. */
export async function currentStoryFileIds(
  db: SupabaseClient<PostkitDatabase>,
  scope: { workspaceId: string; accountId: string },
  folderId: string,
  activeAssetIds: string[],
) {
  const requests = [];
  for (let start = 0; start < activeAssetIds.length; start += 100) {
    requests.push(
      db
        .from("instagram_drive_files")
        .select("media_asset_id")
        .eq("workspace_id", scope.workspaceId)
        .eq("account_id", scope.accountId)
        .eq("content_kind", "story")
        .eq("folder_id", folderId)
        .in("media_asset_id", activeAssetIds.slice(start, start + 100)),
    );
  }
  const current = new Set<string>();
  for (const { data, error } of await Promise.all(requests)) {
    if (error) throw new Error("Não foi possível listar os Stories do Drive.");
    for (const file of data) current.add(file.media_asset_id);
  }
  return current;
}
