export function httpsLink(value) {
  const text = value.trim();
  let url;
  try { url = new URL(text); } catch { throw new Error("Informe um link HTTPS válido."); }
  if (url.protocol !== "https:" || url.username || url.password || /\s/.test(text) || text.length > 2048) {
    throw new Error("Informe um link HTTPS válido.");
  }
  return text;
}

export function rewriteLinks(before, { destination, plain = false, rules }) {
  const fixed = destination && httpsLink(destination);
  const replacements = new Map((rules ?? []).map(({ from, to }) => [httpsLink(from), httpsLink(to)]));
  let changed = false;
  const entities = before.entities.map((entity) => {
    const hidden = entity._ === "messageEntityTextUrl";
    if (!hidden && (!(plain || rules) || entity._ !== "messageEntityUrl")) return entity;
    const from = hidden ? entity.url : before.text.slice(entity.offset, entity.offset + entity.length);
    const to = fixed || replacements.get(from);
    if (!to || from === to) return entity;
    changed = true;
    return { _: "messageEntityTextUrl", offset: entity.offset, length: entity.length, url: to };
  });
  return changed ? { ...before, entities } : null;
}

export function topicOf(message) {
  const reply = message.raw.replyTo;
  if (reply?.forumTopic) return reply.replyToTopId ?? reply.replyToMsgId;
  if (message.raw.action?._ === "messageActionTopicCreate") return message.id;
  return 1;
}

export function managed(chat, operation) {
  if (chat.hasContentProtection && operation !== "post") return false;
  if (operation === "edit" && chat.chatType !== "channel") return false;
  if (chat.isCreator) return true;
  const rights = chat.adminRights;
  if (!rights) return false;
  if (operation === "edit") return chat.chatType === "channel" && rights.editMessages === true;
  return operation === "source" || chat.chatType !== "channel" || rights.postMessages === true;
}

export function snapshot(message) {
  const raw = message?.raw;
  if (raw?._ !== "message" || raw.noforwards || raw.replyMarkup || raw.media?.ttlSeconds) return null;
  const mediaType = raw.media?._;
  if (mediaType && !["messageMediaEmpty", "messageMediaPhoto", "messageMediaDocument", "messageMediaWebPage"].includes(mediaType)) return null;
  const file = raw.media?.photo ?? raw.media?.document;
  const entities = raw.entities ?? [];
  // Restrict backups to values that round-trip without changing TL integer or peer types.
  if (entities.some((entity) => Object.values(entity).some((value) =>
    !["string", "number", "boolean", "undefined"].includes(typeof value)))) return null;
  return { text: raw.message ?? "", entities,
    media: file ? file._ + ":" + String(file.id) : null,
    preview: mediaType === "messageMediaWebPage" };
}

export function matchingBackup(left, right) {
  return left?.text === right?.text && left?.media === right?.media &&
    JSON.stringify(left?.entities) === JSON.stringify(right?.entities);
}

export async function runTransfer(ledger, key, send) {
  const previous = ledger.get(key);
  if (previous?.state === "sent") return previous.ids;
  if (previous) throw new Error("Envio sem confirmação. Confira o destino antes de criar outro lote.");
  ledger.put(key, { state: "sending" });
  try {
    const ids = await send();
    if (!ids.length || ids.some((id) => !Number.isSafeInteger(id))) throw new Error("Envio sem confirmação.");
    ledger.put(key, { state: "sent", ids });
    return ids;
  } catch (error) {
    ledger.put(key, { state: "review" });
    throw error;
  }
}

export function ledgerFor(account) {
  const key = "mousefy.telegram.ops." + account;
  return {
    get(id) { return JSON.parse(localStorage.getItem(key) || "{}")[id]; },
    put(id, value) {
      const state = JSON.parse(localStorage.getItem(key) || "{}");
      state[id] = value;
      localStorage.setItem(key, JSON.stringify(state));
    },
  };
}

export async function* messagesFor(tg, chat, { limit = 100, topic, days = 0, minId = 0, reverse = false } = {}) {
  const cutoff = days ? Date.now() - days * 86400000 : 0;
  for await (const message of tg.iterHistory(chat.inputPeer, { limit, minId, reverse,
    ...(reverse && minId ? { offset: { id: minId + 1, date: 0 } } : {}) })) {
    if (minId && message.id <= minId) continue;
    if (cutoff && +message.date < cutoff) {
      if (!reverse) break;
      continue;
    }
    if (topic && topicOf(message) !== topic) continue;
    yield message;
  }
}

export async function requireWritable(tg, peer, operation) {
  const chat = await tg.getChat(peer);
  if (!managed(chat, operation)) throw new Error("Confira suas permissões de administração no Telegram.");
  return chat;
}

export function safeError(error) {
  const seconds = /FLOOD_WAIT_?(\d+)/.exec(String(error?.text ?? error?.message ?? ""));
  if (seconds) return "O Telegram pediu uma pausa de " + seconds[1] + " segundos.";
  if (error?.constructor === Error && /^(Confira|Informe|Escolha|Selecione|Este|Envio|O lote|A licença|É necessário|A Mousefy|A revisão|A automação)/.test(error.message)) return error.message;
  return "Não foi possível concluir. Confira a conexão, as permissões e o histórico antes de repetir.";
}
export function waitSeconds(error) {
  const text = String(error?.text ?? error?.message ?? "");
  const match = /FLOOD_WAIT_?(\d+)/.exec(text);
  return Math.max(Number(match?.[1]) || 0, Number(error?.seconds) || 0);
}

export async function applyEdits(tg, chat, items, { restore, checkpoint, report }) {
  let changed = 0;
  let conflicts = 0;
  for (let i = 0; i < items.length; i++) {
    await checkpoint(i);
    const item = items[i];
    const [live] = await tg.getMessages(chat.inputPeer, [item.id]);
    const current = snapshot(live);
    const from = restore ? item.after : item.before;
    const to = restore ? item.before : item.after;
    if (matchingBackup(current, to)) {
      changed++;
    } else if (!matchingBackup(current, from)) {
      conflicts++;
    } else {
      await tg.editMessage({ chatId: chat.inputPeer, message: item.id, text: to,
        disableWebPreview: !to.preview });
      changed++;
    }
    report(`${i + 1}/${items.length} · ${changed} confirmadas · ${conflicts} em conflito`);
  }
}
