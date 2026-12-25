import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { supabase } from "@/integrations/supabase/client";
import {
  instagramCapacityNumber,
  type InstagramQueueCapacity,
} from "@/lib/instagram-queue-capacity";
import type { PostkitDatabase } from "@/lib/postkit-database";

const db = supabase as unknown as SupabaseClient<PostkitDatabase>;

function queueCount({ used, limit }: InstagramQueueCapacity["reels"]) {
  const count = instagramCapacityNumber.format(used);
  return limit === null
    ? `${count} em fila · Sem limite`
    : `${count} de ${instagramCapacityNumber.format(limit)}`;
}

export function InstagramQueueCapacityPanel({ workspaceId }: { workspaceId: string }) {
  const { user } = usePlatformAccess();
  const capacity = useQuery({
    queryKey: ["instagram-queue-capacity", user?.id, workspaceId],
    queryFn: async () => {
      const { data, error } = await db.rpc("instagram_queue_capacity", {
        p_workspace_id: workspaceId,
      });
      if (error) throw error;
      return data;
    },
    enabled: Boolean(user),
    refetchInterval: 30_000,
  });
  if (capacity.isPending) return null;

  return (
    <section
      aria-label="Capacidade das filas"
      className="mt-6 rounded-xl border border-border bg-card p-4 text-sm"
    >
      {capacity.data ? (
        <>
          <p className="mb-2 text-muted-foreground">Fila do Automatic Post em todos os espaços da assinatura</p>
          <dl className="flex flex-wrap gap-x-8 gap-y-2">
            <div>
              <dt>Reels na fila</dt>
              <dd className="font-semibold">{queueCount(capacity.data.reels)}</dd>
            </div>
            <div>
              <dt>Stories na fila</dt>
              <dd className="font-semibold">{queueCount(capacity.data.stories)}</dd>
            </div>
          </dl>
        </>
      ) : (
        <p role="status" className="text-muted-foreground">
          Capacidade das filas indisponível.{" "}
          <button type="button" className="underline" onClick={() => void capacity.refetch()}>
            Tentar novamente
          </button>
        </p>
      )}
    </section>
  );
}
