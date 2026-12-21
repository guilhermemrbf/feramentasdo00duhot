import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import type { PostkitDatabase } from "@/lib/postkit-database";
import { isInstagramPublicationConfirmed } from "@/lib/postkit-publication-status";

const database = supabase as unknown as SupabaseClient<PostkitDatabase>;
export const postkitWorkspaceStorageKey = "postkit.workspace";
export type PostkitDashboardRange = { start: string | null; end: string | null };

export async function readPostkitDashboardWorkspace() {
  let preferred: string | null = null;
  try {
    preferred = localStorage.getItem(postkitWorkspaceStorageKey);
  } catch {
    // The oldest accessible workspace is also the fallback in Automatic Post.
  }
  const { data, error } = await database
    .from("workspaces")
    .select("id,name,timezone")
    .order("created_at")
    .order("id");
  if (error) throw error;
  return data.find(({ id }) => id === preferred) ?? data[0] ?? null;
}

export type UpcomingPostkitPublication = {
  key: string;
  scheduledAt: string | null;
  kind: "Reel" | "Story";
  username?: string;
  filename?: string;
  processing: boolean;
  accountId: string;
};

export type ConfirmedPostkitPublication = Pick<
  UpcomingPostkitPublication,
  "key" | "kind" | "username" | "filename"
> & { publishedAt: string };

const publicationColumns =
  "id,scheduled_at,published_at,status,content_type,meta_media_id,instagram_account_id,instagram_accounts!posts_instagram_account_id_workspace_id_fkey(username),media_assets!posts_media_asset_id_workspace_id_fkey(original_filename)";

export async function readPostkitConnectedAccounts(workspaceId: string) {
  const { data, error } = await database
    .from("instagram_accounts")
    .select("id,username")
    .eq("workspace_id", workspaceId)
    .eq("connection_status", "connected")
    .order("id");
  if (error) throw error;
  return data;
}

export async function readPostkitQueue(
  workspaceId: string,
  accountIds: readonly string[],
  limit = 5,
  kind?: "reel" | "story",
) {
  if (!accountIds.length) {
    return {
      upcoming: [],
      recentlyPublished: [],
      queued: 0,
      reminderCount: 0,
      scheduleUnavailable: false,
      confirmationUnavailable: false,
    };
  }
  const scheduled = database
    .from("posts")
    .select(publicationColumns, { count: "exact" })
    .eq("workspace_id", workspaceId)
    .in("instagram_account_id", accountIds)
    .in("status", ["scheduled", "processing"]);
  const published = database
    .from("posts")
    .select(publicationColumns)
    .eq("workspace_id", workspaceId)
    .in("instagram_account_id", accountIds)
    .eq("status", "published")
    .gte("published_at", new Date(Date.now() - 7 * 24 * 60 * 60_000).toISOString())
    .not("meta_media_id", "is", null);
  const [posts, reminders, confirmed] = await Promise.all([
    (kind ? scheduled.eq("content_type", kind) : scheduled)
      .order("scheduled_at", { ascending: true, nullsFirst: false })
      .order("id")
      .limit(limit),
    database
      .from("instagram_story_reminders")
      .select("id", { count: "exact", head: true })
      .eq("workspace_id", workspaceId)
      .in("instagram_account_id", accountIds)
      .eq("state", "pending"),
    (kind ? published.eq("content_type", kind) : published)
      .order("published_at", { ascending: false })
      .order("id")
      .limit(3),
  ]);

  type PublicationRow = NonNullable<typeof posts.data>[number];
  const publicationDetails = (post: PublicationRow) => ({
    key: post.id,
    kind: post.content_type === "story" ? ("Story" as const) : ("Reel" as const),
    username: post.instagram_accounts?.username,
    filename: post.media_assets?.original_filename,
  });

  const upcoming: UpcomingPostkitPublication[] = (posts.data ?? []).map((post) => ({
    ...publicationDetails(post),
    scheduledAt: post.scheduled_at,
    processing: post.status === "processing",
    accountId: post.instagram_account_id,
  }));
  const recentlyPublished: ConfirmedPostkitPublication[] = (confirmed.data ?? [])
    .filter(isInstagramPublicationConfirmed)
    .flatMap((post) =>
      post.published_at ? [{ ...publicationDetails(post), publishedAt: post.published_at }] : [],
    );

  return {
    upcoming,
    recentlyPublished,
    queued: posts.count,
    reminderCount: reminders.count,
    scheduleUnavailable: Boolean(posts.error),
    confirmationUnavailable: Boolean(confirmed.error),
  };
}

type PostkitPerformance = {
  published: number;
  active: number;
  connected: number;
  views: number | null;
  measured: number;
  reels: number;
  accountNames: Record<string, string>;
  ranking: { id: string; username: string; views: number }[];
};

export async function readPostkitPerformance(
  workspaceId: string,
  range: PostkitDashboardRange,
  accountIds: readonly string[],
) {
  if (!accountIds.length) {
    return {
      published: 0,
      active: 0,
      connected: 0,
      views: null,
      measured: 0,
      reels: 0,
      accountNames: {},
      ranking: [],
    };
  }
  const published = database
    .from("posts")
    .select("id", { count: "exact", head: true })
    .eq("workspace_id", workspaceId)
    .in("instagram_account_id", accountIds)
    .eq("content_type", "reel")
    .eq("status", "published")
    .not("published_at", "is", null);
  if (range.start) published.gte("published_at", range.start);
  if (range.end) published.lt("published_at", range.end);
  const [{ data, error }, postCount] = await Promise.all([
    database.rpc("get_postkit_dashboard_performance", {
      p_workspace: workspaceId,
      p_start: range.start,
      p_end: range.end,
    }),
    published,
  ]);
  if (error) throw error;
  if (postCount.error) throw postCount.error;
  return { ...(data as PostkitPerformance), published: postCount.count };
}
