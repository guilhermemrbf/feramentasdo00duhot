export function categoryFor(tokens) {
  const classes = tokens.join(" ").toLowerCase();
  if (/voice|round-video/.test(classes)) return "voice";
  if (/sticker/.test(classes)) return "sticker";
  if (/animation|animated|gif/.test(classes)) return "animation";
  if (/audio|music/.test(classes)) return "audio";
  if (/video/.test(classes)) return "video";
  if (/photo|image|album/.test(classes)) return "photo";
  if (/document|(^|\s)file([_-]|\s|$)/.test(classes)) return "document";
  return "other";
}

export function isDownloadAction(label) {
  const text = label.trim();
  return /^(baixar|download|descargar|télécharger|herunterladen|скачать|salvar arquivo)(?:\s|$)/i.test(text) &&
    !/cancel|annul|abbrech|отмен/i.test(text);
}

// Telegram Web A encodes the topic in the route. Web K uses thread/comment
// parameters. Message anchors and other presentation parameters are transient.
export function conversationKey({ pathname, hash, search = "" }) {
  if (!hash || /tgWebAuth/i.test(hash)) return null;
  const [path, query] = hash.slice(1).split("?", 2);
  const params = new URLSearchParams(query);
  const k = !/^\/a(?:\/|$)/.test(pathname);
  const match = k ? /^(-?\d+|@[\w]+)$/.exec(path)
    : /^(-?\d+|@[\w]+?)(?:_(\d+))?(?:_(thread|pinned|scheduled))?$/.exec(path);
  const peer = match?.[1] ?? (k && path === "/im" ? params.get("p") : null);
  if (!peer || !/^(?:-?\d+|@[\w]+)$/.test(peer) || params.has("story")) return null;
  const account = new URLSearchParams(search).get("account") ?? "";
  const thread = k ? params.get("thread") ?? "0" : match?.[2] ?? "0";
  return JSON.stringify([k ? "k" : "a", account, peer.toLowerCase(), thread,
    k ? params.get("comment") ?? "" : match?.[3] === "thread" ? "" : match?.[3] ?? ""]);
}
