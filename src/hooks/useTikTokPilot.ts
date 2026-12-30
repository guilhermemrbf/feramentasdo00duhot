import { useQuery } from "@tanstack/react-query";
import { usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { supabase } from "@/integrations/supabase/client";

export function useTikTokPilot(workspaceId: string) {
  const { user } = usePlatformAccess();
  const enabled = !!user && !!workspaceId;
  const result = useQuery({
    queryKey: ["tiktok-pilot", user?.id, workspaceId],
    enabled,
    retry: false,
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session || session.user.id !== user?.id) throw new Error("Sessão expirada.");
      const response = await fetch(
        "/api/social/tiktok/oauth/pilot/start?workspaceId=" + encodeURIComponent(workspaceId),
        { signal, cache: "no-store", headers: { Authorization: "Bearer " + session.access_token } },
      );
      if (response.status === 204) return true;
      if ([403, 404].includes(response.status)) return false;
      throw new Error("Não foi possível consultar o acesso ao piloto.");
    },
  });
  if (!enabled) return "blocked";
  if (result.isPending) return "loading";
  if (result.isError) return "error";
  return result.data ? "allowed" : "blocked";
}
