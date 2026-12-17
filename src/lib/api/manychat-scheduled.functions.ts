import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requirePlatformAccess } from "@/integrations/supabase/platform-middleware";

export const getManychatScheduled = createServerFn({ method: "GET" })
  .middleware([requirePlatformAccess])
  .validator(z.object({ workspaceId: z.string().uuid(), connectionId: z.string().uuid() }))
  .handler(async ({ data, context }): Promise<Array<{ id: string; label: string }>> => {
    const user = context.supabase as unknown as SupabaseClient;
    const { data: allowed, error } = await user.rpc("is_workspace_member", {
      target_workspace: data.workspaceId,
    });
    if (error || allowed !== true) throw new Error("Sem acesso ao espaço.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = supabaseAdmin as unknown as SupabaseClient;
    const { data: connection, error: connectionError } = await db
      .from("manychat_connections")
      .select("account_id,ig_user_id")
      .eq("workspace_id", data.workspaceId)
      .eq("id", data.connectionId)
      .eq("status", "connected")
      .maybeSingle();
    if (connectionError) throw new Error("Não foi possível conferir a conta.");
    if (!connection) return [];
    const result = await user
      .from("posts")
      .select("id,caption,scheduled_at,content_type")
      .eq("workspace_id", data.workspaceId)
      .eq("instagram_account_id", connection.account_id)
      .in("content_type", ["reel", "image", "carousel"])
      .in("status", ["scheduled", "processing"])
      .order("scheduled_at")
      .limit(150);
    if (result.error) throw new Error("Não foi possível consultar o Automatic Post.");
    const format = new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      dateStyle: "short",
      timeStyle: "short",
    });
    return (result.data ?? []).map((p) => ({
      id: String(p.id),
      label: [
        p.scheduled_at ? format.format(new Date(p.scheduled_at)) + " BRT" : "Na fila",
        p.content_type === "reel" ? "Reel" : p.content_type === "carousel" ? "Carrossel" : "Imagem",
        String(p.caption || "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 72) || "Sem legenda",
        String(p.id).slice(0, 8),
      ].join(" · "),
    }));
  });
