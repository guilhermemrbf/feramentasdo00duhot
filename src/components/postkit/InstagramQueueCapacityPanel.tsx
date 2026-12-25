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

function cycleCount({ used, limit }: InstagramQueueCapacity["reels"]) {
  const count = instagramCapacityNumber.format(used);
  return limit === null
    ? `${count} · Sem limite`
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
      aria-label="Limites do ciclo da assinatura"
      className="mt-6 rounded-xl border border-border bg-card p-4 text-sm"
    >
      {capacity.data ? (
        <>
          <p className="mb-2 font-semibold">Uso do Automatic Post no ciclo da assinatura</p>
          <dl className="flex flex-wrap gap-x-8 gap-y-2">
            <div>
              <dt>Reels agendados ou publicados</dt>
              <dd className="font-semibold">{cycleCount(capacity.data.reels)}</dd>
            </div>
            <div>
              <dt>Stories agendados ou publicados</dt>
              <dd className="font-semibold">{cycleCount(capacity.data.stories)}</dd>
            </div>
          </dl>
          <p className="mt-2 text-muted-foreground">
            O limite é compartilhado entre todos os espaços da assinatura. Agendar reserva uma vaga.
            A publicação mantém a vaga usada no ciclo. Cancelar um agendamento antes de publicar
            devolve a vaga. Um novo ciclo começa com a renovação confirmada.
          </p>
        </>
      ) : (
        <p role="status" className="text-muted-foreground">
          Limites do ciclo indisponíveis.{" "}
          <button type="button" className="underline" onClick={() => void capacity.refetch()}>
            Tentar novamente
          </button>
        </p>
      )}
    </section>
  );
}
