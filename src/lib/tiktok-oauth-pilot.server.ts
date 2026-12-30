import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

const owner = z.object({ workspace_id: z.string().uuid(), user_id: z.string().uuid() });

export async function readTikTokOAuthPilot() {
  if (process.env.TIKTOK_OAUTH_PILOT_ENABLED !== "true") return null;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await (supabaseAdmin as unknown as SupabaseClient)
    .rpc("tiktok_pilot_owner")
    .maybeSingle();
  if (error) throw new Error("Não foi possível consultar o piloto.");
  const row = owner.safeParse(data);
  if (!row.success) return null;
  return { workspaceId: row.data.workspace_id, userId: row.data.user_id };
}

export async function isTikTokOAuthPilotAllowed(workspaceId: string, userId: string) {
  const pilot = await readTikTokOAuthPilot();
  return pilot?.workspaceId === workspaceId.toLowerCase() && pilot.userId === userId.toLowerCase();
}
