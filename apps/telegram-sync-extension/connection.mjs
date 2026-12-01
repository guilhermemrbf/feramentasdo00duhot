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

export function telegramWebSelection(address, peers) {
  let url;
  try { url = new URL(address); } catch { return null; }
  if (url.origin !== "https://web.telegram.org" || url.username || url.password || !/^\/(?:[ak]\/?)?$/.test(url.pathname)) return null;
  const selection = url.hash.slice(1);
  const numeric = /^(-[1-9]\d{0,18})$/.exec(selection);
  const webA = /^\/a\/?$/.test(url.pathname)
    ? /^(-[1-9]\d{0,18})(?:_([1-9]\d{0,9}))?(?:_(?:thread|pinned|scheduled))?$/.exec(selection)
    : null;
  const addressParts = numeric ?? webA;
  if (addressParts) {
    const peerId = addressParts[1];
    const peer = peers.get(peerId);
    if (!peer) return null;
    const topic = Number(addressParts[2]);
    if (topic > 2147483647) return null;
    return { peerId, topic: peer.isForum && topic ? topic : undefined };
  }
  if (!/^@[A-Za-z0-9_]{5,32}$/.test(selection)) return null;
  const username = selection.slice(1).toLowerCase();
  const entry = [...peers].find(([, peer]) => peer.username?.toLowerCase() === username);
  return entry ? { peerId: entry[0], topic: undefined } : null;
}
