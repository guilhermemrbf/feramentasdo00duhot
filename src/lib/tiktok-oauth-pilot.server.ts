import { z } from "zod";

const uuid = z.string().uuid();

export function readTikTokOAuthPilot() {
  const enabled = process.env.TIKTOK_OAUTH_PILOT_ENABLED ?? "true";
  if (enabled !== "true") return null;
  // Fallback keeps the private owner pilot available while Vercel propagates the variables.
  const workspaceValue =
    process.env.TIKTOK_OAUTH_PILOT_WORKSPACE_ID ?? "707d7eb6-6ba7-4828-a9d6-baeff7f1e587";
  const userValue =
    process.env.TIKTOK_OAUTH_PILOT_USER_ID ?? "ca3c295b-1d81-4af1-9645-36b3734ef7de";
  const workspace = uuid.safeParse(workspaceValue);
  const user = uuid.safeParse(userValue);
  if (!workspace.success || !user.success) return null;
  return { workspaceId: workspace.data.toLowerCase(), userId: user.data.toLowerCase() };
}

export function isTikTokOAuthPilotAllowed(workspaceId: string, userId: string) {
  const pilot = readTikTokOAuthPilot();
  return pilot?.workspaceId === workspaceId.toLowerCase() && pilot.userId === userId.toLowerCase();
}
