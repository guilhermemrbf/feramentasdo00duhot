type LoginWindow = {
  opener: unknown;
  closed: boolean;
  location: { href: string };
  close: () => void;
};

export const INSTAGRAM_CONNECTION_CHANNEL = "mausehot-instagram-connection";

export type InstagramConnectionAccount = {
  id: string;
  connection_status: string;
  last_verified_at?: string | null;
  instagram_user_id?: string;
};

/** A successful login must be reflected in the authenticated account query. */
export function findUpdatedInstagramAccount<T extends InstagramConnectionAccount>(
  current: readonly T[],
  before: readonly InstagramConnectionAccount[],
  confirmedInstagramIds: readonly string[] = [],
): T | undefined {
  const previous = new Map(before.map((account) => [account.id, account]));
  const connected = current.filter((account) => account.connection_status === "connected");
  const confirmed = new Set(confirmedInstagramIds);
  const candidates = confirmed.size
    ? connected.filter((account) => confirmed.has(account.instagram_user_id ?? ""))
    : connected;
  const visibleIds = new Set(candidates.map((account) => account.instagram_user_id));
  if (confirmedInstagramIds.some((id) => !visibleIds.has(id))) return undefined;

  const added = candidates.find(
    (account) => previous.get(account.id)?.connection_status !== "connected",
  );
  if (added) return added;
  return candidates.find((account) => {
    return (
      confirmed.has(account.instagram_user_id ?? "") &&
      !!account.last_verified_at &&
      account.last_verified_at !== previous.get(account.id)?.last_verified_at
    );
  });
}

export async function openInstagramAuthorization(
  open: () => LoginWindow | null,
  authorize: () => Promise<{ authorizationUrl: string }>,
) {
  // Reserve the window during the click, before the asynchronous server request.
  const popup = open();
  if (!popup)
    throw new Error(
      "O navegador bloqueou a janela. Permita pop-ups deste site e clique em Conectar Instagram novamente.",
    );
  popup.opener = null;
  try {
    const { authorizationUrl } = await authorize();
    const url = new URL(authorizationUrl);
    if (
      url.protocol !== "https:" ||
      !["www.facebook.com", "www.instagram.com", "api.instagram.com"].includes(url.hostname)
    )
      throw new Error("A autorização retornou um endereço inválido.");
    if (popup.closed)
      throw new Error("A janela foi fechada. Clique em Conectar Instagram para tentar novamente.");
    popup.location.href = url.href;
    return popup;
  } catch (error) {
    popup.close();
    throw error;
  }
}
