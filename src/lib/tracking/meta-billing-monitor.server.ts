import { salesService } from "@/lib/sales.server";
import { forecastMetaBilling, type MetaBillingMode } from "./meta-billing";
import { metaAccountBilling, metaAdsStatus } from "./meta-oauth.server";

const table = "scalehot_meta_billing_monitor";
type BillingSnapshot = Awaited<ReturnType<typeof metaAccountBilling>>;
type Settings = {
  account_id: string;
  mode: MetaBillingMode;
  manual_minor: number | null;
  manual_currency: string | null;
  manual_at: string;
  enabled: boolean;
  failures: number;
  last_attempt_at: string | null;
  latest: BillingSnapshot | null;
};
type Alert = {
  id: string;
  mode: string;
  level: number;
  evidence: BillingSnapshot & { percent: number | null; hours: number | null };
  occurred_at: string;
  resolved_at: string | null;
};

export async function readMetaBillingMonitor(userId: string, account: string) {
  const status = await metaAdsStatus(userId);
  if (status.status !== "connected" || !status.accounts.some(({ id }) => id === account))
    throw new Error("Selecione uma conta da Meta autorizada nesta operação.");
  const [monitor, alerts] = await Promise.all([
    salesService
      .from(table)
      .select(
        "account_id,mode,manual_minor,manual_currency,manual_at,enabled,failures,last_attempt_at,latest",
      )
      .eq("user_id", userId)
      .eq("account_id", account)
      .maybeSingle(),
    salesService.rpc("scalehot_meta_billing_alerts", { p_owner: userId, p_account: account }),
  ]);
  if (monitor.error || alerts.error) throw new Error("Monitoramento de cobrança indisponível.");
  return { settings: monitor.data as Settings | null, alerts: (alerts.data ?? []) as Alert[] };
}

export async function saveMetaBillingMonitor(
  userId: string,
  input: {
    account: string;
    mode: MetaBillingMode;
    manualMinor: number | null;
    enabled: boolean;
  },
) {
  const status = await metaAdsStatus(userId);
  const account =
    status.status === "connected" && status.accounts.find(({ id }) => id === input.account);
  if (!account || !/^[A-Z]{3}$/.test(account.currency))
    throw new Error("Selecione uma conta autorizada com moeda confirmada.");
  const now = new Date().toISOString();
  const manual = input.mode === "monthly" ? null : input.manualMinor;
  const { error } = await salesService.from(table).upsert({
    user_id: userId,
    account_id: account.id,
    mode: input.mode,
    manual_minor: manual,
    manual_currency: manual === null ? null : account.currency,
    manual_at: now,
    due_at: now,
    enabled: input.enabled,
    lease: null,
    lease_until: null,
    failures: 0,
  });
  if (error) throw new Error("Não foi possível salvar o monitoramento.");
}

export async function processMetaBilling() {
  const claim = await salesService.rpc("scalehot_meta_billing_claim");
  if (claim.error) throw claim.error;
  const job = claim.data?.[0] as (Settings & { user_id: string; lease: string }) | undefined;
  if (!job) return 0;
  const snapshot = await metaAccountBilling(job.user_id, job.account_id).catch(() => null);
  const manual =
    snapshot?.currency === job.manual_currency &&
    Date.now() - Date.parse(job.manual_at) <= (job.mode === "prepaid" ? 1 : 30) * 86_400_000
      ? job.manual_minor
      : null;
  const forecast = forecastMetaBilling({
    mode: job.mode,
    dueMinor: snapshot?.dueMinor ?? null,
    manualMinor: manual,
    dailySpendMinor: snapshot?.dailySpendMinor ?? null,
  });
  const spendPercent =
    snapshot?.spendCapMinor && snapshot.spentMinor !== null
      ? (snapshot.spentMinor / snapshot.spendCapMinor) * 100
      : null;
  const cap =
    spendPercent !== null
      ? ([100, 95, 85, 70].find((level) => spendPercent >= level) ?? null)
      : null;
  const result = await salesService.rpc("scalehot_meta_billing_finish", {
    p_owner: job.user_id,
    p_account: job.account_id,
    p_lease: job.lease,
    p_snapshot: snapshot
      ? {
          ...snapshot,
          ...forecast,
          manualMinor: manual,
          spendPercent,
          available: {
            automatic: forecast.percent !== null,
            prepaid: forecast.hours !== null,
            spend_cap: spendPercent !== null,
          },
        }
      : null,
    p_level: forecast.alert,
    p_cap: cap,
  });
  if (result.error) throw result.error;
  return 1;
}
