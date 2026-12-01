import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Activity, ArrowRight, ChevronDown, RefreshCw } from "lucide-react";
import { WorkspaceSelect } from "@/components/ui/workspace-select";
import { supabase } from "@/integrations/supabase/client";
import {
  explainInstagramAlert,
  instagramAccountObservation,
  instagramOperationSummary,
} from "@/lib/instagram-operation-health";
import type { PostkitDatabase } from "@/lib/postkit-database";
import type { InstagramAnalyticsReport } from "./InstagramAnalytics";

const db = supabase as unknown as SupabaseClient<PostkitDatabase>;
const groups = {
  operational: { label: "Com acesso verificado", tone: "text-success" },
  attention: { label: "Pedem atenção", tone: "text-[var(--chart-2)]" },
  interrupted: { label: "Com acesso interrompido", tone: "text-destructive" },
  unchecked: { label: "Aguardam verificação", tone: "text-muted-foreground" },
} as const;
const accountFilters = [
  { value: "", label: "Todas as situações" },
  ...Object.entries(groups).map(([value, { label }]) => ({ value, label })),
];
const alertFilters = [
  { value: "", label: "Todos os alertas recentes" },
  { value: "open", label: "Em aberto" },
  { value: "resolved", label: "Resolvidos" },
];
const surface = "min-w-0 rounded-xl border border-border bg-card";
const control =
  "inline-flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 text-sm font-semibold hover:border-primary hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring";

type AccountAction = {
  onAccounts: (id?: string) => void;
  onResults: (id: string) => void;
  onQueue: () => void;
};

export function InstagramOperations({
  workspaceId,
  timezone,
  visiting,
  open,
  onAccounts,
  onResults,
  onQueue,
}: AccountAction & {
  workspaceId: string;
  timezone: string;
  visiting: boolean;
  open?: () => void;
}) {
  const { data, error, isPending, isFetching, dataUpdatedAt, refetch } = useQuery({
    queryKey: ["instagram-operation-health", workspaceId],
    enabled: !visiting,
    staleTime: 30_000,
    refetchInterval: open ? false : 60_000,
    queryFn: async () => {
      const { data, error } = await db.rpc("get_instagram_analytics", {
        p_workspace: workspaceId,
        p_account: null,
        p_start: null,
        p_end: null,
        p_page: 0,
      });
      if (error || !data) throw new Error("Não foi possível carregar a saúde da operação.");
      return data as unknown as InstagramAnalyticsReport;
    },
  });
  const [accountFilter, setAccountFilter] = useState("");
  const [accountId, setAccountId] = useState("");
  const [alertFilter, setAlertFilter] = useState("");

  const profiles = data?.profiles ?? [];
  const now = dataUpdatedAt || Date.now();
  const summary = instagramOperationSummary(profiles, now);
  const format = new Intl.DateTimeFormat("pt-BR", {
    timeZone: timezone,
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
  const time = (value: string) =>
    Number.isFinite(Date.parse(value)) ? format.format(new Date(value)) : "Horário indisponível";

  if (open) {
    return (
      <button type="button" onClick={open} className={control + " bg-card text-left"}>
        <Activity className="size-4 text-brand-red" aria-hidden />
        <span>Saúde da operação{summary.percent === null ? "" : ` · ${summary.percent}%`}</span>
        <ArrowRight className="size-4" aria-hidden />
      </button>
    );
  }

  if (visiting || (data && !profiles.length)) {
    return (
      <section className={surface + " mt-4 flex flex-col items-start gap-3 p-5"}>
        <h2 className="text-lg font-semibold">Acompanhe a saúde das contas</h2>
        <p className="max-w-prose text-sm text-muted-foreground">
          Ao conectar uma conta, você poderá acompanhar permissões, problemas de conexão e alertas
          de publicação neste painel.
        </p>
        <button type="button" className={control} onClick={() => onAccounts()}>
          Ver contas do Instagram <ArrowRight className="size-4" aria-hidden />
        </button>
      </section>
    );
  }

  if (!data) {
    return (
      <section className={surface + " mt-4 p-5"} aria-live="polite">
        <p>{isPending ? "Carregando a saúde da operação…" : error?.message}</p>
        {!isPending && (
          <button className={control + " mt-3"} type="button" onClick={() => void refetch()}>
            Tentar novamente
          </button>
        )}
      </section>
    );
  }

  const selectedProfiles = profiles.filter(
    (profile) =>
      (!accountId || profile.id === accountId) &&
      (!accountFilter || instagramAccountObservation(profile, now).group === accountFilter),
  );
  const visibleAlerts = (data.alerts ?? []).filter(
    (alert) =>
      (!accountId || alert.account_id === accountId) &&
      (!alertFilter || (alertFilter === "resolved" ? !!alert.resolved_at : !alert.resolved_at)),
  );

  return (
    <div className="mt-4 space-y-5">
      <section aria-label="Saúde da operação" className={surface + " p-5 sm:p-6"}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <Activity className="size-5 text-brand-red" aria-hidden /> Saúde da operação
            </h2>
            <p className="mt-1 max-w-prose text-sm text-muted-foreground">
              Veja se a Mousefy consegue acessar suas contas e o que pede atenção.
            </p>
          </div>
          <button
            type="button"
            className={control}
            onClick={() => void refetch()}
            disabled={isFetching}
          >
            <RefreshCw className="size-4" aria-hidden />
            {isFetching ? "Atualizando…" : "Atualizar painel"}
          </button>
        </div>
        <div className="mt-5 grid items-center gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <div>
            <p className="text-4xl font-semibold tabular-nums leading-none">
              {summary.percent === null ? "—" : `${summary.percent}%`}
            </p>
            <p className="mt-2 text-sm font-medium">
              {summary.checked
                ? `${summary.operational} de ${summary.checked} contas avaliadas com acesso verificado`
                : "Aguardando as primeiras verificações"}
            </p>
            {summary.percent !== null && (
              <div
                role="meter"
                aria-label="Contas avaliadas com acesso verificado"
                aria-valuenow={summary.percent}
                aria-valuemin={0}
                aria-valuemax={100}
                className="mt-3 h-2 overflow-hidden rounded-full bg-secondary"
              >
                <div
                  className="h-full rounded-full bg-success transition-[width] motion-reduce:transition-none"
                  style={{ width: `${summary.percent}%` }}
                />
              </div>
            )}
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              A porcentagem usa as contas avaliadas. Para o estado oficial de um perfil, confira o
              Status da Conta no Instagram.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {Object.entries(groups).map(([value, { label, tone }]) => (
              <button
                key={value}
                type="button"
                aria-pressed={accountFilter === value}
                onClick={() => {
                  setAccountFilter(accountFilter === value ? "" : value);
                  setAccountId("");
                }}
                className="rounded-lg border border-border bg-background p-3 text-left hover:border-primary/60 aria-pressed:border-primary focus-visible:outline-2 focus-visible:outline-ring"
              >
                <span className={tone + " block text-xl font-semibold tabular-nums"}>
                  {summary[value as keyof typeof groups]}
                </span>
                <span className="text-xs font-medium">{label}</span>
              </button>
            ))}
          </div>
        </div>
        {error && (
          <p role="status" className="mt-3 text-sm text-destructive">
            Falha ao atualizar. Exibindo a última leitura do painel.
          </p>
        )}
      </section>

      <section className={surface} aria-labelledby="instagram-health-accounts">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
          <h2 id="instagram-health-accounts" className="font-semibold">
            Situação por conta
          </h2>
          <div className="grid w-full gap-2 sm:w-auto sm:grid-cols-2">
            <WorkspaceSelect
              label="Conta do Instagram"
              value={accountId}
              onValueChange={setAccountId}
              options={[
                { value: "", label: "Todas as contas" },
                ...profiles.map(({ id, username }) => ({ value: id, label: `@${username}` })),
              ]}
            />
            <WorkspaceSelect
              label="Situação da conta"
              value={accountFilter}
              onValueChange={setAccountFilter}
              options={accountFilters}
            />
          </div>
        </div>
        {selectedProfiles.length ? (
          <ul className="divide-y divide-border">
            {selectedProfiles.map((profile) => {
              const state = instagramAccountObservation(profile, now);
              return (
                <li key={profile.id}>
                  <details className="group">
                    <summary className="flex min-h-14 cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 p-4 [&::-webkit-details-marker]:hidden">
                      <span className="min-w-0 flex-1 break-all text-sm font-semibold">
                        @{profile.username}
                      </span>
                      <span className={groups[state.group].tone + " text-xs font-semibold"}>
                        {state.label}
                      </span>
                      <ChevronDown
                        className="size-4 shrink-0 text-muted-foreground group-open:rotate-180"
                        aria-hidden
                      />
                    </summary>
                    <div className="space-y-2 px-4 pb-4 text-sm">
                      <p className="max-w-prose text-muted-foreground">{state.reason}</p>
                      {profile.last_profile_at && (
                        <p className="text-xs text-muted-foreground">
                          Última leitura do perfil em {time(profile.last_profile_at)}
                        </p>
                      )}
                      {state.action && <p className="max-w-prose">{state.action}</p>}
                      {state.group === "interrupted" && (
                        <button
                          type="button"
                          className={control}
                          onClick={() => onAccounts(profile.id)}
                        >
                          Abrir contas
                        </button>
                      )}
                      {state.group === "attention" &&
                        state.label === explainInstagramAlert("permission").label && (
                          <button
                            type="button"
                            className={control}
                            onClick={() => onResults(profile.id)}
                          >
                            Abrir métricas da conta
                          </button>
                        )}
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="p-4 text-sm text-muted-foreground">
            Nenhuma conta com os filtros selecionados.
          </p>
        )}
      </section>

      <section className={surface} aria-labelledby="instagram-health-alerts">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
          <div>
            <h2 id="instagram-health-alerts" className="font-semibold">
              Alertas recentes
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Até 25 registros recentes do workspace.
            </p>
          </div>
          <WorkspaceSelect
            label="Estado do alerta"
            className="w-full sm:w-60"
            value={alertFilter}
            onValueChange={setAlertFilter}
            options={alertFilters}
          />
        </div>
        {visibleAlerts.length ? (
          <ul className="divide-y divide-border">
            {visibleAlerts.map((alert, index) => {
              const state = explainInstagramAlert(alert.health);
              return (
                <li
                  key={`${alert.account_id}:${alert.detected_at}:${index}`}
                  className="space-y-2 p-4 text-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-semibold">{state.label}</h3>
                      <p className="break-all text-xs text-muted-foreground">
                        @{alert.username} · {time(alert.detected_at)}
                      </p>
                    </div>
                    <span
                      className={
                        "rounded-md border border-border px-2 py-1 text-xs " +
                        (alert.resolved_at ? "text-success" : groups[state.group].tone)
                      }
                    >
                      {alert.resolved_at ? "Resolvido" : "Em aberto"}
                    </span>
                  </div>
                  <p className="max-w-prose text-muted-foreground">{state.reason}</p>
                  {!alert.resolved_at && state.action && (
                    <p className="max-w-prose">{state.action}</p>
                  )}
                  {!alert.resolved_at && alert.source === "publishing" && (
                    <button type="button" className={control} onClick={onQueue}>
                      Ver publicações
                    </button>
                  )}
                  <p className="break-all text-xs text-muted-foreground">
                    {alert.source === "publishing"
                      ? "Fila do Automatic Post"
                      : "Consulta oficial à Meta"}
                    {alert.code != null ? ` · Código ${alert.code}` : ""}
                    {alert.subcode != null ? ` / ${alert.subcode}` : ""}
                  </p>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="p-4 text-sm text-muted-foreground">
            Nenhum alerta registrado com os filtros selecionados.
          </p>
        )}
      </section>
    </div>
  );
}
