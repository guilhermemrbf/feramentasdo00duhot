import {socialPages} from "./social-pages";
import { shortLink, shortsMetrics } from "./shorts-metrics.server";
import { isTikTokOAuthPilotAllowed, readTikTokOAuthPilot } from "./tiktok-oauth-pilot.server";
import { mousefyTikTokMedia } from "./tiktok-media.server";
import { publicationVerdict, reconcilePublicationReceipt } from "./social-receipts.server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { PostkitDatabase } from "./postkit-database";
import { dispatchDestination } from "./automatic-post-dispatch.server";
import {
  queryTikTokCreatorInfo,
  TikTokPostingError,
  validateTikTokConsent,
  validateTikTokVideo,
} from "./automatic-post-tiktok.server";
import { createDriveReader } from "./instagram-drive.server";
import { stageDriveStoryPreview } from "./instagram-drive-publishing.server";
import { getSocialAccessToken, getSocialConnection } from "./social-oauth.server";
import {
  fitsSocialVideo,
  socialScheduleInput,
  type SocialQueueProvider,
  type SocialSchedule,
} from "./social-queue";

import { isSocialProviderAvailable } from "./social-availability";
import { socialOAuthConfig } from "./social-oauth-protocol.server";

type WorkerPilot = NonNullable<Awaited<ReturnType<typeof readTikTokOAuthPilot>>>;
type WorkerScope = { p_provider: SocialQueueProvider; p_workspace?: string; p_actor?: string };
type JobState =
  | "queued"
  | "sending"
  | "remote_scheduled"
  | "processing"
  | "published"
  | "blocked"
  | "review"
  | "cancelled";
type QueueRow = {
  id: string;
  workspace_id: string;
  provider: SocialQueueProvider;
  media_asset_id: string;
  revision: string;
  external_account: string;
  publish_at: string;
  approved_at: string;
  approved_by: string;
  settings: SocialSchedule["settings"];
  state: JobState;
  lease: string | null;
  remote_id: string | null;
  reason: string | null;
  checked_at?: string | null;
};
type DriveRow = {
  media_asset_id: string;
  workspace_id: string;
  account_id: string;
  folder_id: string;
  file_id: string;
  revision: string;
  checksum: string;
  size_bytes: number;
  original_filename: string;
  mime_type: "video/mp4" | "video/quicktime";
  duration_seconds: number | null;
  width: number | null;
  height: number | null;
};

type Schema = PostkitDatabase["public"];
type QueueDatabase = {
  public: Schema & {
    Tables: Schema["Tables"] & {
      automatic_post_destinations: {
        Row: QueueRow;
        Insert: Omit<QueueRow, "id" | "lease" | "remote_id" | "reason" | "state" | "approved_at">;
        Update: Partial<Pick<QueueRow, "checked_at" | "lease" | "remote_id" | "reason" | "state">>;
        Relationships: [];
      };
    };
    Views: Schema["Views"] & {
      social_account_library: { Row: DriveRow & { provider: string }; Relationships: [] };
      social_drive_media_source: { Row: DriveRow & { provider: string }; Relationships: [] };
      automatic_post_drive_media: { Row: DriveRow; Relationships: [] };
    };
    Functions: Schema["Functions"] & {
      claim_automatic_destination: {
        Args: WorkerScope;
        Returns: QueueRow[];
      };
      expire_automatic_destination_leases: {
        Args: WorkerScope;
        Returns: undefined;
      };
      automatic_destination_actor_allowed: {
        Args: { p_workspace: string; p_actor: string };
        Returns: boolean;
      };
    };
  };
};
const db = supabaseAdmin as unknown as SupabaseClient<QueueDatabase>;

function publishingEnabled(provider: SocialQueueProvider) {
  const flag =
    provider === "youtube" ? "AUTOMATIC_POST_YOUTUBE_ENABLED" : "AUTOMATIC_POST_TIKTOK_ENABLED";
  if (!isSocialProviderAvailable(provider) || process.env[flag] !== "true") return false;
  try {
    socialOAuthConfig(provider);
    return true;
  } catch {
    return false;
  }
}

async function tikTokPilotPublishingEnabled(workspaceId: string, actor: string) {
  return (
    (await isTikTokOAuthPilotAllowed(workspaceId, actor)) && Boolean(await mousefyTikTokMedia())
  );
}

export async function socialQueueActorAllowed(workspaceId: string, userId: string) {
  const { data, error } = await db.rpc("automatic_destination_actor_allowed", {
    p_workspace: workspaceId,
    p_actor: userId,
  });
  return !error && data === true;
}

function accountLibrary(workspaceId: string, provider: SocialQueueProvider, accountId: string) {
  return db
    .from("social_account_library")
    .select("*")
    .eq("workspace_id", workspaceId)
    .eq("provider", provider)
    .eq("account_id", accountId);
}

async function accountMedia(
  workspaceId: string,
  provider: SocialQueueProvider,
  accountId: string,
  mediaAssetId: string,
) {
  const { data, error } = await accountLibrary(workspaceId, provider, accountId)
    .eq("media_asset_id", mediaAssetId)
    .maybeSingle();
  if (error || !data) throw new Error("Drive media unavailable for this account");
  return data;
}

// Previously confirmed jobs retain their exact source even after a library refresh.
async function queuedSource(
  job: Pick<QueueRow, "workspace_id" | "media_asset_id">,
  provider: SocialQueueProvider,
) {
  const native = await db
    .from("social_drive_media_source")
    .select("*")
    .eq("workspace_id", job.workspace_id)
    .eq("provider", provider)
    .eq("media_asset_id", job.media_asset_id)
    .maybeSingle();
  if (native.error || native.data) return native.data;
  const legacy = await db
    .from("automatic_post_drive_media")
    .select("*")
    .eq("workspace_id", job.workspace_id)
    .eq("media_asset_id", job.media_asset_id)
    .maybeSingle();
  return legacy.data;
}

export async function loadSocialQueue(
  workspaceId: string,
  provider: SocialQueueProvider,
  actor: string,
  accountId?: string,
  includeMetrics = false,
) {
  const page = (offset: number,end:number) => {
    const jobs = db
      .from("automatic_post_destinations")
      .select(
        "id,media_asset_id,external_account,publish_at,state,remote_id,title:settings->>title,privacy:settings->>privacyStatus,reason",
      )
      .eq("workspace_id", workspaceId)
      .eq("provider", provider);
    if (provider === "tiktok")
      jobs.eq("approved_by", actor).eq("settings->>privacyLevel", "SELF_ONLY");

    return jobs
      .order("publish_at", { ascending: false })
      .order("id")
      .range(offset, end);
  };
  const [media,queue]=await Promise.all([
    accountId ? socialPages((start,end)=>accountLibrary(workspaceId,provider,accountId)
      .order("original_filename").order("media_asset_id").range(start,end)) : [],
    socialPages(page),
  ]);
  const metrics =
    provider === "youtube" && includeMetrics
      ? await shortsMetrics(queue, (id) => getSocialAccessToken(workspaceId, id, "youtube"))
      : undefined;
  return {
    publishingEnabled:
      provider === "tiktok"
        ? await tikTokPilotPublishingEnabled(workspaceId, actor)
        : publishingEnabled(provider),
    media: media
      .sort((a, b) =>
        a.original_filename.localeCompare(b.original_filename, "pt-BR", { numeric: true }),
      )
      .map((file) => ({
        id: file.media_asset_id,
        folderId: file.folder_id,
        name: file.original_filename,
        durationSeconds: file.duration_seconds,
        width: file.width,
        height: file.height,
      })),
    jobs: queue.map((row) => ({
      ...metrics?.get(row.external_account + ":" + row.remote_id),
      videoUrl:
        provider === "youtube" && row.state === "published" ? shortLink(row.remote_id) : null,
      id: row.id,
      mediaAssetId: row.media_asset_id,
      accountId: row.external_account,
      publishAt: row.publish_at,
      state: row.state,
      title: row.title,
      privateShort: provider === "youtube" && row.privacy === "private",
      reason: row.reason,
    })),
    stats: {
      views: null,
      connectedAccounts: new Set(queue.map((row) => row.external_account)).size,
      libraryVideos: media.length,
      queuedPosts: queue.filter((row) => row.state === "queued").length,
      publishedPosts: queue.filter((row) => row.state === "published").length,
    },
  };
}

export async function previewQueueMedia(
  workspaceId: string,
  mediaAssetId: string,
  provider: SocialQueueProvider,
  accountId: string,
  actor: string,
  jobId?: string,
) {
  if (jobId) {
    const receipt = db
      .from("automatic_post_destinations")
      .select("workspace_id,media_asset_id,revision")
      .eq("id", jobId)
      .eq("workspace_id", workspaceId)
      .eq("provider", provider)
      .eq("external_account", accountId)
      .eq("media_asset_id", mediaAssetId);
    if (provider === "tiktok")
      receipt.eq("approved_by", actor).eq("settings->>privacyLevel", "SELF_ONLY");
    const { data: job, error } = await receipt.maybeSingle();
    if (error || !job) throw new Error("Unknown scheduled media");
    const source = await queuedSource(job, provider);
    if (!source || source.revision !== job.revision) throw new Error("Original unavailable");
    return previewSource(workspaceId, accountId, source);
  }
  return previewSource(
    workspaceId,
    accountId,
    await accountMedia(workspaceId, provider, accountId, mediaAssetId),
  );
}

function previewSource(workspaceId: string, accountId: string, file: DriveRow) {
  return stageDriveStoryPreview(
    supabaseAdmin as unknown as SupabaseClient<PostkitDatabase>,
    { workspaceId, accountId },
    file,
    file.mime_type,
  );
}

export async function loadTikTokOptions(workspaceId: string, accountId: string) {
  const accessToken = await getSocialAccessToken(workspaceId, accountId, "tiktok");
  return queryTikTokCreatorInfo({ accessToken });
}

export async function enqueueSocialPost(input: SocialSchedule, actor: string) {
  const enabled =
    input.provider === "tiktok"
      ? await tikTokPilotPublishingEnabled(input.workspaceId, actor)
      : publishingEnabled(input.provider);
  if (!enabled)
    return { error: "O agendamento automático ainda não está habilitado para esta rede." };
  if (input.provider === "tiktok" && input.settings.privacyLevel !== "SELF_ONLY")
    return { error: "O piloto do TikTok permite publicar apenas para você." };
  const publishAt = new Date(input.publishAt);
  if (!(publishAt.getTime() > Date.now())) return { error: "Escolha um horário futuro." };
  if (input.provider === "youtube" && Buffer.byteLength(input.settings.description) > 5000)
    return { error: "A descrição ultrapassa o limite de 5.000 bytes do YouTube." };
  const { workspaceId, provider, accountId, mediaAssetId } = input;
  const [connection, file] = await Promise.all([
    getSocialConnection(workspaceId, accountId, provider),
    accountMedia(workspaceId, provider, accountId, mediaAssetId),
  ]);
  if (connection.status === "reconnect_required")
    return { error: "Reconecte a conta antes de agendar." };
  const video = await createDriveReader().inspectVideo(file.folder_id, file, file.mime_type);
  if (provider === "youtube" && !fitsSocialVideo(provider, video))
    return { error: "Selecione um vídeo quadrado ou vertical com até 3 minutos para o YouTube." };
  if (input.provider === "tiktok") {
    const settings = input.settings;
    try {
      validateTikTokVideo({
        sizeBytes: file.size_bytes,
        mimeType: file.mime_type,
        durationSeconds: video.duration,
        width: video.width,
        height: video.height,
      });
    } catch (error) {
      if (!(error instanceof TikTokPostingError)) throw error;
      return {
        error:
          "O formato, o tamanho, a duração ou as dimensões do vídeo não atendem aos limites do TikTok.",
      };
    }
    try {
      validateTikTokConsent(settings, video.duration);
    } catch (error) {
      if (!(error instanceof TikTokPostingError)) throw error;
      return { error: "Revise a privacidade, a capa e os consentimentos para publicar no TikTok." };
    }
    const creator = await loadTikTokOptions(workspaceId, accountId);
    if (
      creator.creatorUsername !== settings.creatorUsername ||
      !creator.privacyLevels.includes(settings.privacyLevel) ||
      (creator.commentsDisabled && settings.allowComments) ||
      (creator.duetDisabled && settings.allowDuet) ||
      (creator.stitchDisabled && settings.allowStitch)
    )
      return {
        error: "As opções da conta TikTok mudaram. Atualize as preferências e revise a publicação.",
      };
    if (video.duration > creator.maxVideoDurationSeconds)
      return { error: "O vídeo excede a duração permitida pela conta TikTok." };
  }
  if (!(await socialQueueActorAllowed(workspaceId, actor)))
    return { error: "Seu acesso foi alterado." };
  if (!(publishAt.getTime() > Date.now())) return { error: "Escolha um horário futuro." };
  const { data, error } = await db
    .from("automatic_post_destinations")
    .insert({
      workspace_id: workspaceId,
      provider,
      external_account: connection.id,
      media_asset_id: mediaAssetId,
      revision: file.revision,
      publish_at: publishAt.toISOString(),
      approved_by: actor,
      settings: input.settings,
    })
    .select("id")
    .single();
  if (error?.code === "42501")
    return { error: "A biblioteca mudou. Selecione novamente a conta e o vídeo." };
  if (error?.code === "23505")
    return { error: "O vídeo já está na fila para esta conta e horário." };
  if (error || !data) return { error: "Não foi possível salvar o agendamento." };
  return { id: data.id };
}

export async function removeSocialPost(
  workspaceId: string,
  provider: SocialQueueProvider,
  id: string,
  actor: string,
) {
  const jobs = db
    .from("automatic_post_destinations")
    .update({ state: "cancelled" })
    .eq("workspace_id", workspaceId)
    .eq("provider", provider)
    .eq("id", id)
    .in("state", ["queued", "cancelled"]);
  if (provider === "tiktok")
    jobs.eq("approved_by", actor).eq("settings->>privacyLevel", "SELF_ONLY");
  const { error, data } = await jobs.select("id").maybeSingle();
  if (error || !data) return { error: "Só é possível cancelar por aqui antes do envio à rede." };
  return { success: true as const };
}

export async function removeSocialAccountQueue(
  workspaceId: string,
  provider: SocialQueueProvider,
  accountId: string,
  actor: string,
) {
  const jobs = db
    .from("automatic_post_destinations")
    .update({ state: "cancelled" }, { count: "exact" })
    .eq("workspace_id", workspaceId)
    .eq("provider", provider)
    .eq("external_account", accountId)
    .eq("state", "queued")
    .is("lease", null)
    .is("remote_id", null);
  if (provider === "tiktok")
    jobs.eq("approved_by", actor).eq("settings->>privacyLevel", "SELF_ONLY");
  const { error, count } = await jobs;
  if (error || count === null) return { error: "Não foi possível cancelar a fila desta conta." };
  return { cancelledCount: count };
}

async function checkReceipts(provider: SocialQueueProvider, pilot?: WorkerPilot) {
  const query = db
    .from("automatic_post_destinations")
    .select(
      "id,workspace_id,external_account,remote_id,state,publish_at,approved_by,settings,checked_at",
    )
    .eq("provider", provider)
    .in("state", ["processing", "remote_scheduled"])
    .lte("publish_at", new Date().toISOString());
  if (pilot) {
    query
      .eq("workspace_id", pilot.workspaceId)
      .eq("approved_by", pilot.userId)
      .eq("settings->>privacyLevel", "SELF_ONLY");
  }
  const { data, error } = await query
    .order("checked_at", { nullsFirst: true })
    .order("publish_at")
    .limit(4);
  if (error || !data) return;
  await Promise.allSettled(
    data.map(async (job) => {
      const check = db
        .from("automatic_post_destinations")
        .update({ checked_at: new Date().toISOString() })
        .eq("id", job.id)
        .eq("state", job.state);
      if (job.checked_at == null) check.is("checked_at", null);
      else check.eq("checked_at", job.checked_at);
      const { data: claimed } = await check.select("id").maybeSingle();
      if (!claimed) return;
      const verdict = await reconcilePublicationReceipt(job.publish_at, async () => {
        if (!job.remote_id || !(await socialQueueActorAllowed(job.workspace_id, job.approved_by)))
          return;
        const token = await getSocialAccessToken(job.workspace_id, job.external_account, provider);
        const settings = job.settings as { privacyStatus?: string; cover?: string } | null;
        return publicationVerdict(
          provider,
          token,
          job.remote_id,
          (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(7000) }),
          settings?.privacyStatus === "private" ? "private" : "public",
          provider === "youtube" ? settings?.cover : undefined,
        );
      });
      if (!verdict) return;
      const checkpoint = db
        .from("automatic_post_destinations")
        .update({
          state: verdict === "cover_review" ? "review" : verdict,
          reason:
            verdict === "published"
              ? null
              : verdict === "cover_review"
                ? "youtube_cover"
                : "check_provider",
        })
        .eq("id", job.id)
        .eq("state", job.state);
      await (job.remote_id === null
        ? checkpoint.is("remote_id", null)
        : checkpoint.eq("remote_id", job.remote_id));
    }),
  );
}
export async function processSocialQueue(provider: SocialQueueProvider) {
  const scope: WorkerScope = { p_provider: provider };
  let pilot: WorkerPilot | undefined;
  if (provider === "tiktok") {
    pilot = (await readTikTokOAuthPilot()) ?? undefined;
    if (!pilot) return { claimed: 0, disabled: true };
    scope.p_workspace = pilot.workspaceId;
    scope.p_actor = pilot.userId;
  } else if (!publishingEnabled(provider)) {
    return { claimed: 0, disabled: true };
  }
  const staging = pilot ? await mousefyTikTokMedia() : undefined;
  if (pilot && !staging) return { claimed: 0, disabled: true };
  await checkReceipts(provider, pilot);
  const expiry = await db.rpc("expire_automatic_destination_leases", scope);
  if (expiry.error) throw new Error("Queue unavailable");
  const { data, error } = await db.rpc("claim_automatic_destination", scope);
  if (error) throw new Error("Queue unavailable");
  const job = data?.[0];
  if (!job?.lease) return { claimed: 0 };
  const settings = socialScheduleInput.safeParse({
    provider,
    approved: true,
    workspaceId: job.workspace_id,
    accountId: job.external_account,
    mediaAssetId: job.media_asset_id,
    publishAt: new Date(job.publish_at).toISOString(),
    settings: job.settings,
  });
  const drive = createDriveReader();
  const lease = job.lease;
  let outcome: Awaited<ReturnType<typeof dispatchDestination>> = {
    state: "blocked",
    reason: "settings",
  };
  if (
    settings.success &&
    (!pilot ||
      (job.provider === "tiktok" &&
        job.workspace_id === pilot.workspaceId &&
        job.approved_by === pilot.userId &&
        settings.data.provider === "tiktok" &&
        settings.data.settings.privacyLevel === "SELF_ONLY"))
  ) {
    const destination = {
      ...job,
      lease,
      state: "sending" as const,
      provider: settings.data.provider,
      settings: settings.data.settings,
    } as Parameters<typeof dispatchDestination>[0];
    outcome = await dispatchDestination(destination, {
      tiktokStaging: staging
        ? {
            verifiedVideoUrlPrefix: staging.verifiedVideoUrlPrefix,
            stage: (source, bytes) =>
              staging.stage({
                body: new Blob([bytes], { type: source.mime }),
                contentType: source.mime,
              }),
          }
        : undefined,
      async authorize() {
        if (!(await socialQueueActorAllowed(job.workspace_id, job.approved_by))) return null;
        const file = await queuedSource(job, provider).catch(() => null);
        if (!file) return null;
        if (file.revision !== job.revision) return null;
        const video = await drive.inspectVideo(file.folder_id, file, file.mime_type);
        const token = await getSocialAccessToken(
          job.workspace_id,
          job.external_account,
          provider,
        ).catch(() => null);
        if (!token) return null;
        return {
          workspace: job.workspace_id,
          account: job.external_account,
          provider,
          token,
          source: { ...file, ...video, mime: file.mime_type },
        };
      },
      async download(folder, source, signal, mime) {
        return drive.download(folder, source, signal, mime);
      },
      fetch: (url, init) => {
        const timeout = AbortSignal.timeout(60_000);
        const signal = init?.signal ? AbortSignal.any([timeout, init.signal]) : timeout;
        return fetch(url, { ...init, signal });
      },
    }).catch(() => ({ state: "review", reason: "unconfirmed" }));
  }
  const checkpoint = await db
    .from("automatic_post_destinations")
    .update({
      state: outcome.state,
      remote_id: outcome.remote_id ?? null,
      reason: outcome.reason ?? null,
      lease: null,
    })
    .eq("id", job.id)
    .eq("lease", lease)
    .eq("state", "sending")
    .select("id")
    .maybeSingle();
  if (checkpoint.error || !checkpoint.data) throw new Error("Checkpoint not confirmed");
  return { claimed: 1, state: outcome.state };
}
