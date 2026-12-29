import { z } from "zod";

const uuid = z.string().uuid();

export function readTikTokOAuthPilot() {
  if (process.env.TIKTOK_OAUTH_PILOT_ENABLED !== "true") return null;
  const workspace = uuid.safeParse(process.env.TIKTOK_OAUTH_PILOT_WORKSPACE_ID);
  const user = uuid.safeParse(process.env.TIKTOK_OAUTH_PILOT_USER_ID);
  if (!workspace.success || !user.success) return null;
  return { workspaceId: workspace.data.toLowerCase(), userId: user.data.toLowerCase() };
}

export function isTikTokOAuthPilotAllowed(workspaceId: string, userId: string) {
  const pilot = readTikTokOAuthPilot();
  return pilot?.workspaceId === workspaceId.toLowerCase() && pilot.userId === userId.toLowerCase();
}
