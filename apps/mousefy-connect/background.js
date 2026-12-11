import { acceptBatch, receiptFor, scopeKey } from "./delivery.mjs";
import { markPublished, markScheduled } from "./core.mjs";

const panelUrl = chrome.runtime.getURL("panel.html");
const storageKey = "mousefyConnectDeliveries";
const appOrigin = "https://mausehot.vercel.app";
const id = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(value);
let actions = Promise.resolve();

chrome.action.onClicked.addListener(() => chrome.tabs.create({ url: panelUrl }));

function enqueue(send, handler) {
  const work = actions.then(async () => {
    const saved = await chrome.storage.local.get(storageKey);
    return handler(saved[storageKey] ?? { actorId: null, selected: "", batches: {} });
  });
  actions = work.catch(() => {});
  work.then(
    (value) => send({ ok: true, value }),
    (error) => send({ ok: false, error: error.message }),
  );
  return true;
}

function persist(state) {
  return chrome.storage.local.set({ [storageKey]: state });
}

chrome.runtime.onMessageExternal.addListener((message, sender, send) => {
  let page;
  try {
    page = new URL(sender.url);
  } catch {
    return false;
  }
  if (
    page.origin !== appOrigin ||
    page.pathname !== "/automacao-instagram" ||
    sender.frameId !== 0 ||
    message?.protocol !== 1 ||
    !id(message.actorId)
  )
    return false;
  return enqueue(send, async (state) => {
    if (state.actorId && state.actorId !== message.actorId)
      throw new Error(
        "Este Chrome está vinculado a outro usuário da Mousefy. Confira o painel da extensão.",
      );
    switch (message.kind) {
      case "deliver": {
        const key = scopeKey(message.batch ?? {});
        const batch = acceptBatch(state.batches[key], message.batch);
        if (!state.batches[key] && Object.keys(state.batches).length >= 30)
          throw new Error(
            "O Chrome já tem 30 contas com lotes salvos. Finalize e remova os lotes antigos.",
          );
        state.actorId = message.actorId;
        state.selected = key;
        state.batches[key] = batch;
        await persist(state);
        await chrome.tabs.create({ url: panelUrl });
        return { count: batch.items.length, username: batch.username };
      }
      case "receipts": {
        if (
          !id(message.workspaceId) ||
          !id(message.accountId) ||
          typeof message.username !== "string"
        )
          throw new Error("Conta inválida.");
        return receiptFor(state.batches[scopeKey(message)], message.username);
      }
      default:
        throw new Error("Operação não reconhecida.");
    }
  });
});

chrome.runtime.onMessage.addListener((message, sender, send) => {
  if (
    sender.id !== chrome.runtime.id ||
    sender.url !== panelUrl ||
    message?.channel !== "delivery-panel"
  )
    return false;
  return enqueue(send, async (state) => {
    if (message.kind === "read") return state;
    if (message.kind === "clear") {
      if (!Object.hasOwn(state.batches, message.key)) return state;
      delete state.batches[message.key];
      if (state.selected === message.key) state.selected = Object.keys(state.batches)[0] ?? "";
      if (!state.selected) state.actorId = null;
      await persist(state);
      return state;
    }
    const batch = state.batches[message.key];
    if (!batch) throw new Error("O lote não está mais disponível.");
    if (message.kind === "scheduled")
      state.batches[message.key] = markScheduled(batch, message.itemId, message.username);
    else if (message.kind === "published")
      state.batches[message.key] = markPublished(
        batch,
        message.itemId,
        message.username,
        message.linkChecked,
      );
    else throw new Error("Operação não reconhecida.");
    await persist(state);
    return state;
  });
});
