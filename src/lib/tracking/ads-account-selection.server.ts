import { randomUUID } from "node:crypto";
import { salesService } from "@/lib/sales.server";
import { canSaveAdsAccounts, type AdsAccountSelection } from "./ads-account-selection";

type Provider = "meta" | "google";
type Account = AdsAccountSelection["accounts"][number];
export type PendingSelection<A extends Account> = {
  id: string;
  expiresAt: string;
  clientId: string;
  encryptedCredential: string;
  tokenExpiry?: string;
  accounts: A[];
};
type Candidate<A extends Account> = Omit<PendingSelection<A>, "id" | "expiresAt">;

const connections = (provider: Provider) =>
  salesService.from(
    provider === "meta" ? "sales_meta_ads_connections" : "sales_google_ads_connections",
  );

const isQuotaError = (error: { code: string; message: string } | null) =>
  error?.code === "P0001" && error.message === "mousefy_ads_quota";

function activeSelection<A extends Account>(
  pending: PendingSelection<A> | null | undefined,
  clientId: string,
) {
  const now = new Date().toISOString();
  return pending?.clientId === clientId &&
    pending.expiresAt > now &&
    (!pending.tokenExpiry || pending.tokenExpiry > now)
    ? pending
    : null;
}

async function slotsFor(user: string, provider: Provider): Promise<number | null> {
  const { data, error } = await salesService.rpc("mousefy_ads_slots", {
    p_user: user,
    p_provider: provider,
  });
  if (error || (data !== null && (!Number.isInteger(data) || data < 0))) {
    throw new Error("Não foi possível consultar o limite de contas de anúncio.");
  }
  return data;
}

export async function finishAdsConnection<A extends Account>(
  provider: Provider,
  user: string,
  stateHash: string,
  candidate: Candidate<A>,
  finish: () => PromiseLike<{
    data: boolean | null;
    error: { code: string; message: string } | null;
  }>,
) {
  const saved = await finish();
  if (!saved.error) return saved.data ? "connected" : "session";
  if (!isQuotaError(saved.error)) return "session";

  const expiresAt = Math.min(
    Date.now() + 15 * 60 * 1000,
    Date.parse(candidate.tokenExpiry ?? "") || Infinity,
  );
  const pending: PendingSelection<A> = {
    ...candidate,
    id: randomUUID(),
    expiresAt: new Date(expiresAt).toISOString(),
  };
  const staged = await connections(provider)
    .update({
      pending_selection: pending,
      state_hash: null,
      state_expires_at: null,
      state_claimed_at: null,
    })
    .eq("user_id", user)
    .eq("state_hash", stateHash)
    .not("state_claimed_at", "is", null)
    .gt("state_expires_at", new Date().toISOString())
    .select("user_id")
    .maybeSingle();
  return !staged.error && staged.data ? "select_accounts" : "session";
}

export async function adsSelectionView<A extends Account>(
  provider: Provider,
  user: string,
  clientId: string,
  pending: PendingSelection<A> | null | undefined,
  existing: A[],
): Promise<AdsAccountSelection | null> {
  const selection = activeSelection(pending, clientId);
  if (!selection) return null;
  return {
    id: selection.id,
    accounts: selection.accounts.map(({ id, name, currency }) => ({ id, name, currency })),
    existingIds: existing.map(({ id }) => id),
    slots: await slotsFor(user, provider),
  };
}

export async function saveAdsSelection(
  provider: Provider,
  user: string,
  clientId: string,
  id: string,
  ids: string[],
) {
  const { data, error } = await connections(provider)
    .select("accounts,pending_selection")
    .eq("user_id", user)
    .maybeSingle();
  if (error) throw new Error("Não foi possível carregar as contas autorizadas.");

  const pending = activeSelection(
    data?.pending_selection as PendingSelection<Account> | null,
    clientId,
  );
  if (!pending || pending.id !== id) {
    throw new Error("A autorização expirou. Reconecte para selecionar as contas.");
  }
  const chosen = new Set(ids);
  const accounts = pending.accounts.filter((account) => chosen.has(account.id));
  if (accounts.length !== ids.length) {
    throw new Error("Selecione somente contas da autorização atual.");
  }
  const existingIds = ((data?.accounts ?? []) as Account[]).map((account) => account.id);
  const slots = await slotsFor(user, provider);
  if (!canSaveAdsAccounts(ids, existingIds, slots)) {
    throw new Error("Você atingiu o limite de contas de anúncio do seu plano.");
  }

  const now = new Date().toISOString();
  const saved = await connections(provider)
    .update({
      accounts,
      connected_at: now,
      pending_selection: null,
      ...(provider === "meta"
        ? {
            app_id: clientId,
            token_ciphertext: pending.encryptedCredential,
            token_expires_at: pending.tokenExpiry,
          }
        : {
            client_id: clientId,
            refresh_ciphertext: pending.encryptedCredential,
          }),
    })
    .eq("user_id", user)
    .eq("pending_selection->>id", id)
    .gt("pending_selection->>expiresAt", now)
    .select("user_id")
    .maybeSingle();
  if (isQuotaError(saved.error)) {
    throw new Error("Você atingiu o limite de contas de anúncio do seu plano.");
  }
  if (saved.error || !saved.data) {
    throw new Error("Não foi possível salvar a seleção. Reconecte para tentar novamente.");
  }
  return true;
}
