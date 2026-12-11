import { createMetaStoryAdapter, readMetaStoryDestination, metaPilotHost, metaPilotSubmitUnavailable, metaPilotTimeMismatch, validateMetaPilot } from './meta-story-composer.mjs';
import { getMetaPilotResumeState, getMetaPilotScheduledStories, runMetaStoryBatch } from './meta-story-pilot.mjs';
import { acceptBatch, receiptFor, scopeKey } from "./delivery.mjs";
import { markPublished, markScheduled, parseBatch } from "./core.mjs";

const panelUrl = chrome.runtime.getURL("panel.html");
const storageKey = "mousefyConnectDeliveries";
const appOrigin = "https://mausehot.vercel.app";
const id = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(value);
let actions = Promise.resolve();
let activePilotScope;
const pilotKey = "mousefyMetaPilot";
const accountPilotKey = (scope) => `${pilotKey}:${scope}`;
async function readPilot(scope) {
  const key = accountPilotKey(scope);
  const saved = await chrome.storage.local.get([key, pilotKey]);
  return saved[key] ?? (saved[pilotKey]?.scope === scope ? saved[pilotKey] : null);
}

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
      case "meta-story-account": {
        if (!await chrome.permissions.contains({ origins: [metaPilotHost] })) {
          throw new Error("Autorize o Business Suite no painel do Mousefy Connect.");
        }
        const { username } = await readMetaStoryDestination(sender.tab?.windowId);
        return { username };
      }
      case "meta-pilot-deliver": {
        if (activePilotScope) throw new Error("Já há um lote de Stories em andamento.");
        if (!await chrome.permissions.contains({ origins: [metaPilotHost] })) {
          throw new Error("Autorize o Business Suite no painel do Mousefy Connect.");
        }
        const batch = parseBatch(JSON.stringify(message.batch));
        validateMetaPilot(batch, message.photos);
        const scope = scopeKey(batch);
        if (scope !== scopeKey(message)) throw new Error("A conta do lote é diferente da conta selecionada.");
        const destination = await readMetaStoryDestination(sender.tab?.windowId);
        if (destination.username !== batch.username.toLowerCase()) {
          throw new Error(`A Meta está em @${destination.username}. Confirme @${batch.username} antes de agendar.`);
        }
        const key = accountPilotKey(scope);
        const saved = await readPilot(scope);
        if (saved && saved.actorId !== message.actorId) {
          throw new Error("Este Chrome está vinculado a outro usuário da Mousefy.");
        }
        const entries = saved?.entries ?? {};
        if (!saved?.reviewBySlot && [metaPilotTimeMismatch, metaPilotSubmitUnavailable].includes(saved?.error)) {
          // Earlier versions marked these pre-click guards as review even though no click was sent.
          for (const entry of Object.values(entries)) if (entry.state === "review") entry.state = "failed";
        }
        for (const item of batch.items) {
          item.state = getMetaPilotResumeState(item, entries);
        }
        const pilot = { actorId: message.actorId, scope, entries, error: null, reviewBySlot: true };
        await chrome.storage.local.set({ [key]: pilot, [storageKey]: { ...state, actorId: message.actorId } });
        activePilotScope = scope;
        const adapter = createMetaStoryAdapter(message.photos, async (item, next) => {
          const { state: previous, ...details } = item;
          entries[item.scheduledAt] = { fingerprint: JSON.stringify(details), state: next };
          await chrome.storage.local.set({ [key]: pilot });
        }, sender.tab?.id, destination);
        void runMetaStoryBatch(batch.items, adapter)
          .catch(async (error) => {
            pilot.error = error.message;
            await chrome.storage.local.set({ [key]: pilot });
          })
          .finally(async () => {
            await adapter.close(!!pilot.error);
            activePilotScope = undefined;
          });
        return true;
      }
      case "meta-pilot-scheduled": {
        if (!id(message.workspaceId) || !id(message.accountId)) throw new Error("Conta inválida.");
        const pilot = await readPilot(scopeKey(message));
        if (!pilot || pilot.actorId !== message.actorId || pilot.scope !== scopeKey(message)) return [];
        return getMetaPilotScheduledStories(pilot.entries);
      }
      case "meta-pilot-status": {
        const pilot = await readPilot(scopeKey(message));
        if (!pilot || pilot.actorId !== message.actorId || pilot.scope !== scopeKey(message) ||
            !Array.isArray(message.slots) || message.slots.length > 2) return null;
        return {
          active: activePilotScope === pilot.scope,
          error: pilot.error,
          states: message.slots.map((slot) =>
            typeof slot === "string" && Object.hasOwn(pilot.entries, slot) ? pilot.entries[slot].state : null),
        };
      }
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
