import { useState } from "react";
import { Check, Copy, ExternalLink, Facebook, Plus, RefreshCw } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { usePlanAccess, usePlatformAccess } from "@/components/access/PlatformAccessProvider";
import { AdsAccountSelection } from "./AdsAccountSelection";
import {
  beginMetaAdsConnection,
  changeMetaHubAccounts,
  prepareMetaAdsHandoff,
  confirmMetaAdsAccounts,
  disconnectMetaAds,
  getMetaAdsStatus,
  getMetaAdSpend,
} from "@/lib/api/tracking.functions";

const callbackMessages: Record<string, string> = {
  configuration: "A integração de anúncios ainda não está configurada neste ambiente.",
  session: "A autorização expirou. Inicie a conexão novamente.",
  denied: "A Meta não concedeu a permissão de leitura de anúncios.",
  empty: "A Meta não retornou contas de anúncios para esta autorização.",
  unavailable: "Não foi possível concluir a conexão com a Meta. Tente novamente.",
};

const number = new Intl.NumberFormat("pt-BR");
const date = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "UTC" });

export function MetaAdsConnection({
  result,
  hub = false,
  handoff,
}: {
  result?: string;
  hub?: boolean;
  handoff?: string;
}) {
  const client = useQueryClient();
  const { user } = usePlatformAccess();
  const { canExecute, requirePlan } = usePlanAccess();
  const load = useServerFn(getMetaAdsStatus);
  const begin = useServerFn(beginMetaAdsConnection);
  const prepare = useServerFn(prepareMetaAdsHandoff);
  const change = useServerFn(changeMetaHubAccounts);
  const [dialog, setDialog] = useState<"connect" | "additional" | null>(null);
  const [copied, setCopied] = useState(false);
  const confirm = useServerFn(confirmMetaAdsAccounts);
  const disconnect = useServerFn(disconnectMetaAds);
  const fetchSpend = useServerFn(getMetaAdSpend);
  const [selectedAccount, setSelectedAccount] = useState("");
  const [days, setDays] = useState<7 | 30>(7);
  const status = useQuery({
    queryKey: ["scalehot-meta-ads", user?.id],
    queryFn: () => load(),
    enabled: canExecute && Boolean(user),
  });
  const connection = canExecute ? status.data : undefined;
  const accounts = connection?.status === "connected" ? connection.accounts : [];
  const account = accounts.some(({ id }) => id === selectedAccount)
    ? selectedAccount
    : accounts.length === 1
      ? accounts[0].id
      : "";
  const start = useMutation({
    mutationFn: (pages?: boolean) => begin({ data: { hub, handoff, pages } }),
    onSuccess: (url) => window.location.assign(url),
  });
  const link = useMutation({ mutationFn: () => prepare() });
  const controls = useMutation({
    mutationFn: (data: { ids: string[]; enabled: boolean } | { profile: string }) =>
      change({ data }),
    onSuccess: () => {
      void status.refetch();
      void client.invalidateQueries({ queryKey: ["scalehot-google-ads", user?.id] });
      void client.invalidateQueries({ queryKey: ["scalehot-meta-hub", user?.id] });
    },
  });
  function showConnection(mode: "connect" | "additional") {
    start.reset();
    link.reset();
    setCopied(false);
    setDialog(mode);
    link.mutate();
  }
  async function copyLink() {
    if (!link.data) return;
    try {
      await navigator.clipboard.writeText(link.data);
      setCopied(true);
    } catch {
      document.getElementById("mousefy-meta-link")?.focus();
    }
  }
  const report = useMutation({ mutationFn: () => fetchSpend({ data: { account, days } }) });
  const revoke = useMutation({
    mutationFn: () => disconnect(),
    onSuccess: () => {
      setSelectedAccount("");
      report.reset();
      void status.refetch();
      void client.invalidateQueries({ queryKey: ["scalehot-google-ads", user?.id] });
    },
  });
  const reportError = (!dialog && start.error) || report.error || revoke.error || controls.error;
  const activeIds = new Set(accounts.map(({ id }) => id));
  const available = new Map(
    connection?.profiles.flatMap((profile) =>
      profile.expired ? [] : profile.accounts.map((account) => [account.id, account] as const),
    ),
  );
  const businesses = new Map<string, { name: string; ids: string[] }>();
  for (const account of available.values()) {
    if (!account.business || !account.active) continue;
    const group = businesses.get(account.business.id) ?? { name: account.business.name, ids: [] };
    group.ids.push(account.id);
    businesses.set(account.business.id, group);
  }
  const totals = report.data?.totals;
  const totalsLabel =
    totals && report.data
      ? new Intl.NumberFormat("pt-BR", {
          style: "currency",
          currency: report.data.account.currency,
        }).format(totals.spend)
      : null;
  return (
    <section className="sales-panel space-y-4 p-5" aria-labelledby="tracking-meta-ads">
      <div>
        <h2 className="text-lg font-semibold" id="tracking-meta-ads">
          Meta Ads
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
          Escolha quais contas de anúncios entram no Traqueamento Avançado.
        </p>
      </div>
      {result && callbackMessages[result] && (
        <p role="alert" className="text-sm text-destructive">
          {callbackMessages[result]}
        </p>
      )}
      {canExecute && status.isPending && (
        <p role="status" className="text-sm text-muted-foreground">
          Verificando conexão…
        </p>
      )}
      {canExecute && status.isError && (
        <button
          className="sales-button sales-button-outline"
          type="button"
          onClick={() => void status.refetch()}
        >
          Verificar conexão novamente
        </button>
      )}
      {connection?.status === "unconfigured" && (
        <p className="text-sm text-muted-foreground">
          A conexão com a Meta aguarda a configuração do app neste ambiente.
        </p>
      )}
      {canExecute && result === "connected" && (
        <p role="status" className="text-sm text-emerald-400">
          Autorização da Meta concluída.
        </p>
      )}
      {canExecute && handoff && (
        <div className="rounded-xl border border-border bg-background/40 p-4">
          <h3 className="font-semibold">Continuar neste navegador</h3>
          <p className="my-2 text-sm text-muted-foreground">
            A autorização será vinculada à mesma conta Mousefy que gerou este link. Entre no
            Facebook com o perfil que deseja conectar.
          </p>
          <button
            type="button"
            className="sales-button"
            disabled={start.isPending}
            onClick={() => start.mutate(false)}
          >
            {start.isPending ? "Abrindo a Meta…" : "Autorizar no Facebook"}
          </button>
        </div>
      )}
      {hub &&
        canExecute &&
        connection &&
        connection.status !== "unconfigured" &&
        (result === "pages" || connection.profiles.length > 0 || handoff) && (
          <button
            type="button"
            className="sales-button sales-button-outline"
            disabled={start.isPending}
            onClick={() => start.mutate(true)}
          >
            Autorizar páginas do Facebook
          </button>
        )}
      {!canExecute && (
        <button className="sales-button" type="button" onClick={requirePlan}>
          Conectar Meta Ads
        </button>
      )}
      {canExecute && !handoff && connection && connection.status !== "unconfigured" && (
        <div className="flex flex-wrap gap-2">
          <button
            className={
              connection.status === "connected"
                ? "sales-button sales-button-outline"
                : "sales-button"
            }
            type="button"
            disabled={start.isPending || revoke.isPending}
            onClick={() => showConnection("connect")}
          >
            {start.isPending
              ? "Abrindo a Meta…"
              : connection.status === "disconnected"
                ? "Conectar Meta Ads"
                : "Reconectar Meta Ads"}
          </button>
          {hub && connection.profiles.length > 0 && (
            <button
              className="sales-button sales-button-outline"
              type="button"
              onClick={() => showConnection("additional")}
            >
              <Plus size={16} aria-hidden="true" /> Adicionar outro perfil
            </button>
          )}
          {!hub && (connection.status === "connected" || connection.status === "expired") && (
            <button
              className="sales-button sales-button-outline"
              type="button"
              disabled={revoke.isPending || start.isPending || report.isPending}
              onClick={() => revoke.mutate()}
            >
              {revoke.isPending ? "Desconectando…" : "Desconectar"}
            </button>
          )}
        </div>
      )}
      <Dialog
        open={dialog !== null}
        onOpenChange={(open) => {
          if (!open) setDialog(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {dialog === "additional" ? "Adicionar outro perfil" : "Conectar Meta Ads"}
            </DialogTitle>
            <DialogDescription>
              {dialog === "additional"
                ? "Use um navegador em que o outro perfil do Facebook esteja logado, ou troque de perfil antes de autorizar."
                : "Autorize o Facebook neste navegador ou leve a conexão para o navegador em que usa seu perfil."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <button
              type="button"
              className="sales-button"
              disabled={start.isPending}
              onClick={() => start.mutate(false)}
            >
              <ExternalLink size={16} aria-hidden="true" />
              {start.isPending ? "Abrindo a Meta…" : "Continuar neste navegador"}
            </button>
            <button
              type="button"
              className="sales-button sales-button-outline"
              disabled={!link.data}
              onClick={() => void copyLink()}
            >
              {copied ? (
                <Check size={16} aria-hidden="true" />
              ) : (
                <Copy size={16} aria-hidden="true" />
              )}
              {copied ? "Link copiado" : "Copiar link para outro navegador"}
            </button>
            {link.isPending && (
              <p role="status" className="text-sm text-muted-foreground">
                Preparando o link…
              </p>
            )}
            {link.data && (
              <label className="grid gap-1 text-sm">
                Link de conexão
                <input
                  id="mousefy-meta-link"
                  className="min-h-10 rounded-lg border border-border bg-background px-3 text-sm"
                  value={link.data}
                  readOnly
                  onFocus={(event) => event.currentTarget.select()}
                />
              </label>
            )}
            <p className="text-sm text-muted-foreground">
              O link expira em 10 minutos. No outro navegador, entre na mesma conta Mousefy. Depois
              de autorizar na Meta, você pode voltar aqui e atualizar as contas.
            </p>
            <button
              type="button"
              className="sales-button sales-button-outline"
              disabled={status.isFetching}
              onClick={() => {
                void status.refetch();
                setDialog(null);
              }}
            >
              <RefreshCw size={16} aria-hidden="true" /> Já autorizei, atualizar contas
            </button>
            {(start.error || link.error) && (
              <p role="alert" className="text-sm text-destructive">
                {(start.error ?? link.error)?.message}
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>
      {hub && canExecute && connection && (
        <div className="grid gap-5">
          <section className="space-y-2 border-t border-border pt-4">
            <h3 className="font-semibold">Perfis do Facebook</h3>
            <p className="text-sm text-muted-foreground">
              Cada perfil dá acesso às suas próprias empresas e contas de anúncios.
            </p>
            {!connection.profiles.length && (
              <p className="text-sm text-muted-foreground">Nenhum perfil conectado.</p>
            )}
            {connection.profiles.map((profile) => (
              <div
                key={profile.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3"
              >
                <div className="flex items-center gap-2">
                  <Facebook size={17} aria-hidden="true" />
                  <div>
                    <p className="text-sm font-medium">{profile.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {profile.expired
                        ? "Autorização expirada"
                        : `${profile.accounts.length} conta(s) disponível(is)`}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className="sales-button sales-button-outline"
                  disabled={controls.isPending || !!connection.selection}
                  onClick={() => controls.mutate({ profile: profile.id })}
                >
                  Desconectar<span className="sr-only"> {profile.name}</span>
                </button>
              </div>
            ))}
          </section>
          <section className="space-y-2 border-t border-border pt-4">
            <h3 className="font-semibold">Business Managers</h3>
            <p className="text-sm text-muted-foreground">
              Inclua ou retire todas as contas disponíveis de uma empresa de uma vez.
            </p>
            {!businesses.size && (
              <p className="text-sm text-muted-foreground">
                Nenhuma empresa encontrada nos perfis ativos.
              </p>
            )}
            {[...businesses].map(([id, group]) => {
              const enabled = group.ids.every((id) => activeIds.has(id));
              return (
                <div
                  key={id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3"
                >
                  <p className="text-sm font-medium">{group.name}</p>
                  <button
                    type="button"
                    className="sales-button sales-button-outline"
                    disabled={controls.isPending || !!connection.selection}
                    onClick={() => controls.mutate({ ids: group.ids, enabled: !enabled })}
                  >
                    {enabled ? "Desativar empresa" : "Ativar empresa"}
                    <span className="sr-only"> {group.name}</span>
                  </button>
                </div>
              );
            })}
          </section>
          <section className="space-y-2 border-t border-border pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold">Contas de anúncios</h3>
              <button
                type="button"
                className="sales-button sales-button-outline"
                disabled={status.isFetching}
                onClick={() => void status.refetch()}
              >
                <RefreshCw size={16} aria-hidden="true" /> Atualizar contas
              </button>
            </div>
            <p className="text-sm text-muted-foreground">
              Contas incluídas aparecem nas campanhas e nas métricas do dashboard.
            </p>
            {!available.size && (
              <p className="text-sm text-muted-foreground">Nenhuma conta disponível.</p>
            )}
            {[...available.values()].map((item) => (
              <label
                key={item.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-border p-3"
              >
                <span className="min-w-0 break-words text-sm">
                  {item.name}
                  <span className="block text-xs text-muted-foreground">
                    {item.business?.name ?? "Conta de anúncios"} · {item.currency}
                    {item.active ? "" : " · Indisponível na Meta"}
                  </span>
                </span>
                <input
                  type="checkbox"
                  className="size-4 shrink-0 accent-primary"
                  checked={activeIds.has(item.id)}
                  disabled={!item.active || controls.isPending || !!connection.selection}
                  onChange={(event) =>
                    controls.mutate({ ids: [item.id], enabled: event.currentTarget.checked })
                  }
                />
              </label>
            ))}
          </section>
        </div>
      )}
      {connection?.status === "expired" && (
        <p className="text-sm text-muted-foreground">
          A autorização expirou. Reconecte para consultar suas contas.
        </p>
      )}
      {connection?.selection && (
        <AdsAccountSelection
          key={connection.selection.id}
          selection={connection.selection}
          disabled={start.isPending || revoke.isPending || report.isPending}
          save={(data) => confirm({ data })}
          onSaved={() => {
            setSelectedAccount("");
            report.reset();
          }}
        />
      )}
      {result === "select_accounts" &&
        connection &&
        !connection.selection &&
        connection.status !== "connected" && (
          <p role="alert" className="text-sm text-destructive">
            A seleção expirou. Abra a Meta novamente para escolher as contas.
          </p>
        )}
      {connection?.status === "connected" && (
        <p role="status" className="text-sm text-muted-foreground">
          {accounts.length === 1
            ? "Meta Ads conectado. Uma conta de anúncios identificada."
            : `Meta Ads conectado. ${accounts.length} contas de anúncios identificadas.`}
        </p>
      )}
      {connection?.status === "connected" && (
        <form
          className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto]"
          onSubmit={(event) => {
            event.preventDefault();
            if (account && !report.isPending) report.mutate();
          }}
        >
          <div className="space-y-1 text-sm">
            <label htmlFor="scalehot-meta-account" className="block font-medium">
              Conta de anúncios
            </label>
            <select
              id="scalehot-meta-account"
              className="min-h-11 w-full rounded-lg border border-border bg-background px-3"
              value={account}
              disabled={report.isPending}
              required
              onChange={(event) => {
                setSelectedAccount(event.target.value);
                report.reset();
              }}
            >
              {accounts.length !== 1 && <option value="">Selecione</option>}
              {accounts.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} · {item.currency}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1 text-sm">
            <label htmlFor="scalehot-meta-period" className="block font-medium">
              Período
            </label>
            <select
              id="scalehot-meta-period"
              className="min-h-11 w-full rounded-lg border border-border bg-background px-3"
              value={days}
              disabled={report.isPending}
              onChange={(event) => {
                setDays(event.target.value === "30" ? 30 : 7);
                report.reset();
              }}
            >
              <option value={7}>7 dias completos</option>
              <option value={30}>30 dias completos</option>
            </select>
          </div>
          <button
            type="submit"
            className="sales-button sales-button-outline self-end"
            disabled={!account || report.isPending || revoke.isPending}
          >
            {report.isPending ? "Consultando…" : "Consultar"}
          </button>
        </form>
      )}
      {reportError && (
        <p role="alert" className="text-sm text-destructive">
          {reportError.message}
        </p>
      )}
      {canExecute && report.data && (
        <div className="space-y-3 border-t border-border pt-4" role="status">
          <p className="text-xs text-muted-foreground">
            {date.format(new Date(report.data.since))} a {date.format(new Date(report.data.until))}{" "}
            · {report.data.account.timezone}
          </p>
          {totals ? (
            <dl className="grid grid-cols-3 gap-2 text-sm">
              <div>
                <dt className="text-muted-foreground">Gasto</dt>
                <dd className="font-semibold tabular-nums">{totalsLabel}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Cliques</dt>
                <dd className="font-semibold tabular-nums">{number.format(totals.clicks)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Impressões</dt>
                <dd className="font-semibold tabular-nums">{number.format(totals.impressions)}</dd>
              </div>
            </dl>
          ) : (
            <p className="text-sm text-muted-foreground">
              A Meta não retornou métricas para esta conta no período.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
