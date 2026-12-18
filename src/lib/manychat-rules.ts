export function canEditManychat(role: string) {
  return ["owner", "admin", "editor"].includes(role);
}

export function matchesManychatKeyword(message: string, keyword: string) {
  return (
    message.trim().normalize("NFKC").toLowerCase() ===
    keyword.trim().normalize("NFKC").toLowerCase()
  );
}

export function safeManychatLink(value: string) {
  if (value.length > 900) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const host = url.hostname;
    if (!host.includes(".") || host.startsWith("[") || /^\d+(\.\d+){3}$/.test(host)) return null;
    if (/(^|\.)(localhost|local|internal|test|invalid)\.?$/i.test(host)) return null;
    return url.href.length <= 900 ? url.href : null;
  } catch {
    return null;
  }
}

export function manychatAccounts<T extends { id: string; connection_status: string }>(
  rows: T[],
  selected: string,
) {
  const accounts = rows.filter((row) => row.connection_status === "connected");
  const selectedAccount = accounts.find((row) => row.id === selected) ?? accounts[0];
  return { accounts, selectedAccount };
}
