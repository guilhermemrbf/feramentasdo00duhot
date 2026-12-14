import { labels, safeSegment } from "./media.mjs";

export function clientFor(url) {
  const parsed = new URL(url);
  if (parsed.origin !== "https://web.telegram.org" || parsed.username || parsed.password) return null;
  return /^\/([ak])\/$/.exec(parsed.pathname)?.[1] ?? null;
}

const positive = n => Number.isSafeInteger(n) && n > 0;
function check(ok) {
  if (!ok) throw new Error("Não foi possível confirmar o histórico completo. Reabra a origem e tente novamente.");
}

export async function checkOrigin(source, origin, signal) {
  signal?.throwIfAborted();
  const now = await source.current();
  signal?.throwIfAborted();
  if (!now || ["account","peer","topic","tab"].some(k => now[k] !== origin[k]))
    throw new Error("A origem mudou. Abra a conversa desejada e inicie outra leitura.");
}

// A page provider must begin at the newest message and explicitly attest exhaustion.
export async function readHistory(source, signal, progress = () => {}) {
  signal?.throwIfAborted();
  const origin = Object.freeze({...await source.current()});
  check(positive(origin.tab) && typeof origin.account === "string" && typeof origin.peer === "string" && /^[1-9]\d*$/.test(origin.account) && /^-[1-9]\d*$/.test(origin.peer)
    && (origin.topic === null || positive(origin.topic)));
  const seen = new Map();
  const cursors = new Set();
  const files = [];
  let cursor, latest, excluded = 0;
  while (true) {
    await checkOrigin(source,origin,signal);
    const page = await source.page(cursor,signal);
    await checkOrigin(source,origin,signal);
    if (!cursor) latest = page.latest;
    check(Number.isSafeInteger(latest) && latest >= 0 && Array.isArray(page.items) && (latest > 0 || (page.end === true && !page.items.length)));
    for (const item of page.items) {
      const {id, topic, part = 0, kind, permission, size, name} = item;
      check(positive(id) && Number.isSafeInteger(part) && part >= 0);
      if (id > latest) continue;
      if (origin.topic !== null) {
        check(positive(topic));
        if (topic !== origin.topic) continue;
      }
      const key = id + "-" + part;
      const identity = JSON.stringify([permission,kind,size,name,topic]);
      if (seen.has(key)) {
        check(seen.get(key) === identity);
        continue;
      }
      seen.set(key,identity);
      if (["protected","ephemeral","once"].includes(permission)) {
        excluded++;
        continue;
      }
      check(permission === "allowed" && Object.hasOwn(labels,kind) && positive(size));
      const base = safeSegment(String(name || "arquivo").replace(/[\u202a-\u202e\u2066-\u2069]/g,""));
      files.push(Object.freeze({...item,part,entry:labels[kind]+"/"+key+"-"+base}));
    }
    progress(files.length,excluded);
    if (page.end === true) break;
    check(page.end === false && typeof page.next === "string" && page.next && !cursors.has(page.next));
    cursor = page.next;
    cursors.add(cursor);
  }
  files.sort((a,b) => a.id-b.id || a.part-b.part);
  return {origin,files:Object.freeze(files),excluded};
}

// Diagnostic scope only. Never use a URL alone to authorize a download.
export function pilotClient(url) {
  if (url === "https://web.telegram.org/k/#@telegram" ||
      url === "https://web.telegram.org/a/#-1001005640892") return clientFor(url);
  return null;
}
