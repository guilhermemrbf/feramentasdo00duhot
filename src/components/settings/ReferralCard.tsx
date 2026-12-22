import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, Gift, MessageCircle, RefreshCw } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { SettingsSectionHeading } from "@/components/settings/SettingsHeadings";
import { supabase } from "@/integrations/supabase/client";

const referralStatusSchema = z.object({
  code: z.string().min(1),
  paid: z.number().int().nonnegative(),
  goal: z.number().int().positive(),
  available: z.number().int().nonnegative(),
  expires_at: z.iso.datetime({ offset: true }).nullable(),
  subscribed: z.boolean(),
});

const dateFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" });

export function ReferralCard({ userId }: { userId: string }) {
  const client = useQueryClient();
  const { refresh: refreshAccess } = usePlatformAccess();
  const [copyStatus, setCopyStatus] = useState<"copied" | "failed" | null>(null);
  const queryKey = ["mousefy-referral-status", userId];
  const status = useQuery({
    queryKey,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("mousefy_referral_status").abortSignal(signal);
      if (error) throw error;
      return referralStatusSchema.parse(data);
    },
    retry: false,
  });
  const redemption = useMutation({
    mutationFn: async () => {
      await client.cancelQueries({ queryKey });
      const { data, error } = await supabase.rpc("mousefy_redeem_referral");
      if (error) throw error;
      return referralStatusSchema.parse(data);
    },
    onSuccess: (data) => {
      client.setQueryData(queryKey, data);
      void refreshAccess();
    },
    onError: () => {
      void client.invalidateQueries({ queryKey });
    },
    retry: false,
  });

  const data = status.data;
  const link = data ? `https://mousefy.online/?ref=${encodeURIComponent(data.code)}` : "";
  const confirmed = data ? data.paid % data.goal : 0;
  const rewardActive = data?.expires_at && Date.parse(data.expires_at) > Date.now();

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("failed");
    }
  }

  return (
    <section id="indicacoes" className="settings-section" aria-labelledby="settings-referral">
      <SettingsSectionHeading id="settings-referral" title="Indique e Ganhe" icon={Gift}>
        Ganhe 30 dias de Escala a cada 5 novos usuários que pagarem a primeira assinatura.
      </SettingsSectionHeading>
      <div className="settings-card">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-semibold">Suas indicações</h3>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              redemption.reset();
              void status.refetch();
            }}
            disabled={status.isFetching || redemption.isPending}
          >
            <RefreshCw className={status.isFetching ? "motion-safe:animate-spin" : undefined} />
            Atualizar
          </Button>
        </div>
        {status.isPending && <p role="status">Carregando suas indicações…</p>}
        {status.isError && (
          <p role="alert">Não foi possível atualizar suas indicações. Tente novamente.</p>
        )}
        {data && (
          <>
            <div className="grid min-w-0 gap-3 md:grid-cols-2">
              <div className="settings-inset grid content-start gap-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h4 className="text-sm font-semibold">Próxima recompensa</h4>
                  <span className="text-lg font-semibold tabular-nums">
                    {confirmed} / {data.goal}
                  </span>
                </div>
                <Progress
                  value={(confirmed / data.goal) * 100}
                  aria-label="Progresso para a próxima recompensa"
                  getValueLabel={() => `${confirmed} de ${data.goal} indicações confirmadas`}
                />
                <p>
                  {data.paid} {data.paid === 1 ? "indicação confirmada" : "indicações confirmadas"}{" "}
                  no total.
                </p>
              </div>
              <div className="settings-inset grid content-start gap-3">
                <div>
                  <h4 className="text-sm font-semibold">Saldo de Escala</h4>
                  <p className="tabular-nums">{data.available * 30} dias disponíveis</p>
                </div>
                {rewardActive && data.expires_at && (
                  <p>
                    Escala por indicação ativo até {dateFormat.format(new Date(data.expires_at))}.
                  </p>
                )}
                {data.subscribed && data.available > 0 && (
                  <p id="referral-redemption-hint">
                    Seu saldo fica guardado. Você pode resgatar quando a assinatura encerrar.
                  </p>
                )}
                <Button
                  type="button"
                  className="workspace-primary-action justify-self-start"
                  disabled={
                    data.subscribed ||
                    data.available < 1 ||
                    status.isFetching ||
                    status.isError ||
                    redemption.isPending
                  }
                  aria-describedby={
                    data.subscribed && data.available > 0 ? "referral-redemption-hint" : undefined
                  }
                  onClick={() => redemption.mutate()}
                >
                  <Gift />
                  {redemption.isPending ? "Resgatando…" : "Resgatar 30 dias"}
                </Button>
                {redemption.isSuccess && <p role="status">30 dias de Escala resgatados.</p>}
                {redemption.isError && (
                  <p role="alert">
                    Não foi possível resgatar agora. Confira o saldo e tente novamente.
                  </p>
                )}
              </div>
            </div>
            <div className="grid min-w-0 gap-2">
              <label htmlFor="referral-link" className="text-sm font-semibold">
                Seu link de indicação
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  id="referral-link"
                  className="field w-full flex-1 basis-64"
                  readOnly
                  value={link}
                  onFocus={(event) => event.currentTarget.select()}
                />
                <Button type="button" variant="outline" onClick={() => void copyLink()}>
                  <Copy />
                  Copiar link
                </Button>
                <Button variant="outline" asChild>
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(`Conheça a Mousefy: ${link}`)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <MessageCircle />
                    Compartilhar no WhatsApp
                  </a>
                </Button>
              </div>
              {copyStatus === "copied" && <p role="status">Link copiado.</p>}
              {copyStatus === "failed" && (
                <p role="alert">Selecione o endereço no campo e copie-o.</p>
              )}
            </div>
          </>
        )}
        <details className="border-t border-border pt-3">
          <summary className="cursor-pointer text-sm font-semibold">Como funciona</summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            <li>A pessoa precisa criar uma nova conta pelo seu link.</li>
            <li>Cada pessoa indicada conta uma vez, após o pagamento da primeira assinatura.</li>
            <li>A cada 5 indicações confirmadas, você recebe 30 dias de Escala para resgatar.</li>
            <li>Com uma assinatura em aberto, o saldo fica guardado até o encerramento.</li>
          </ul>
        </details>
      </div>
    </section>
  );
}
