import { z } from "zod";

export const socialQueueScope = z.object({
  workspaceId: z.string().uuid(),
  provider: z.enum(["youtube", "tiktok"]),
});

export type SocialQueueProvider = z.infer<typeof socialQueueScope>["provider"];

export const youtubeCoverInput = z
  .string()
  .max(300_000)
  .regex(/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/u)
  .refine((cover) => {
    const base64 = cover.slice("data:image/jpeg;base64,".length);
    try {
      const jpeg = atob(base64);
      return jpeg.length >= 5 && jpeg.endsWith("\xff\xd9") && btoa(jpeg) === base64;
    } catch {
      return false;
    }
  }, "Informe uma capa JPEG válida.");

const baseSchedule = socialQueueScope.extend({
  accountId: z.string().uuid(),
  mediaAssetId: z.string().uuid(),
  publishAt: z.iso.datetime({ offset: true }),
  approved: z.literal(true),
});

export const socialScheduleInput = z.discriminatedUnion("provider", [
  baseSchedule.extend({
    provider: z.literal("youtube"),
    settings: z.object({
      title: z
        .string()
        .trim()
        .min(1)
        .max(100)
        .regex(/^[^<>]+$/u),
      description: z
        .string()
        .max(5000)
        .regex(/^[^<>]*$/u)
        .default(""),
      selfDeclaredMadeForKids: z.boolean(),
      privacyStatus: z.enum(["private", "public"]).optional(),
      cover: youtubeCoverInput.optional(),
    }),
  }),
  baseSchedule.extend({
    provider: z.literal("tiktok"),
    settings: z
      .object({
        title: z.string().max(2200),
        creatorUsername: z.string().min(1).max(128),
        privacyLevel: z.enum([
          "PUBLIC_TO_EVERYONE",
          "MUTUAL_FOLLOW_FRIENDS",
          "FOLLOWER_OF_CREATOR",
          "SELF_ONLY",
        ]),
        allowComments: z.boolean(),
        allowDuet: z.boolean(),
        allowStitch: z.boolean(),
        brandOrganic: z.boolean(),
        brandedContent: z.boolean(),
        isAigc: z.boolean(),
        acceptedMusicUsage: z.boolean(),
        acceptedBrandedContentPolicy: z.boolean().optional(),
        videoCoverTimestampMs: z.number().int().nonnegative().optional(),
      })
      .refine(
        (values) =>
          values.acceptedMusicUsage &&
          (!values.brandedContent ||
            (values.acceptedBrandedContentPolicy === true &&
              ["PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS"].includes(values.privacyLevel))),
      ),
  }),
]);

export type SocialSchedule = z.infer<typeof socialScheduleInput>;

export function fitsSocialVideo(
  provider: SocialQueueProvider,
  video: { duration: number; width: number; height: number },
) {
  return (
    Number.isFinite(video.duration) &&
    video.duration > 0 &&
    (provider === "tiktok" ||
      (video.width > 0 && video.height >= video.width && video.duration <= 180))
  );
}
