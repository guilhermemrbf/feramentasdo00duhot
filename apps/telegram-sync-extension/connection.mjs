export function validateConnection({ apiId, apiHash, license }) {
  if (!/^[1-9]\d{0,9}$/.test(apiId) || Number(apiId) > 2147483647) {
    throw new Error("Confira o API ID do Telegram.");
  }
  if (!/^[\da-f]{32}$/i.test(apiHash)) throw new Error("Confira o API Hash do Telegram.");
  if (!/^mfy_tg_[\w-]{43}$/.test(license)) throw new Error("Confira a licença da Mousefy.");
  return { apiId: Number(apiId), apiHash, license };
}

export function summarizeDialog({ peer }) {
  if (!peer?.chatType || !peer.title || !Number.isSafeInteger(peer.id) || peer.id >= 0) return null;
  return { id: String(peer.id), title: peer.title, type: peer.chatType === "channel" ? "Canal" : "Grupo" };
}

export function telegramWebChat(address, peers) {
  let url;
  try { url = new URL(address); } catch { return null; }
  if (url.origin !== "https://web.telegram.org" || url.username || url.password || !/^\/(?:[ak]\/)?$/.test(url.pathname)) return null;
  const selection = url.hash.slice(1);
  if (/^-[1-9]\d{0,18}$/.test(selection)) return peers.has(selection) ? selection : null;
  if (!/^@[A-Za-z0-9_]{5,32}$/.test(selection)) return null;
  const username = selection.slice(1).toLowerCase();
  return [...peers].find(([, peer]) => peer.username?.toLowerCase() === username)?.[0] ?? null;
}
