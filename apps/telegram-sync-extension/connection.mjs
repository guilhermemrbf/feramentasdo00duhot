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

export function telegramWebSelection(urlValue, peers) {
  let url;
  try { url = new URL(urlValue); } catch { return null; }
  if (url.origin !== "https://web.telegram.org" || url.username || url.password || !/^\/(?:[ak]\/?)?$/.test(url.pathname)) return null;
  const [route, query] = url.hash.slice(1).split("?", 2);
  const params = new URLSearchParams(query);
  if (/tgWebAuth/i.test(url.hash) || params.has("comment") || params.has("story") || params.has("tgaddr")) return null;
  const webA = /^\/a\/?$/.test(url.pathname);
  const parts = webA ? /^(-[1-9]\d{0,18})(?:_([1-9]\d{0,9}))?(?:_(?:thread|pinned|scheduled))?$/.exec(route) : null;
  const address = parts?.[1] ?? (route === "/im" && !webA ? params.get("p") : route);
  const topic = parts?.[2] ?? (webA ? undefined : params.get("thread") ?? undefined);
  if (topic !== undefined && (!/^[1-9]\d{0,9}$/.test(topic) || Number(topic) > 2147483647)) return null;
  const entry = /^-[1-9]\d{0,18}$/.test(address)
    ? [address, peers.get(address)]
    : /^@[A-Za-z0-9_]{5,32}$/.test(address)
      ? [...peers].find(([, peer]) => peer.username?.toLowerCase() === address.slice(1).toLowerCase())
      : null;
  if (!entry?.[1] || (topic && !entry[1].isForum)) return null;
  return { peerId: entry[0], topic: topic ? Number(topic) : undefined };
}
