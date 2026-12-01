import { categoryFor, conversationKey, isDownloadAction } from "./web-download-core.mjs";

const channel = "mousefy-telegram-web-download";
const variants = {
  a: { message: '.Message[data-message-id], [data-testid="message"][data-message-id]',
    list: ".MessageList", menu: ".MessageContextMenu", action: ".MenuItem:has(.icon-download)" },
  k: { message: ".bubble[data-mid]", list: ".bubbles-scrollable", menu: ".contextmenu",
    action: ".btn-menu-item", label: ".btn-menu-item-text" },
};
const variant = location.pathname.startsWith("/a") ? variants.a : variants.k;
const mediaNodes = "video,audio,.attachment,.media-inner,.media-photo,.media-video,.media-container,.Album,.File,.document,.Audio,.VoiceMessage,.audio-element,.voice-message,.video-container,.sticker,.sticker-wrapper,.is-media,.is-photo,.is-video,.is-audio,.Photo,.Video,.video-player,.media-photo-container,.media-video-container,.Document";
let job = null;

const visible = (element) => element.isConnected && element.getClientRects().length > 0 &&
  getComputedStyle(element).visibility !== "hidden" && getComputedStyle(element).opacity !== "0";

function conversation() {
  // Each currently open list is scoped to its own visible messages.
  const messages = [...document.querySelectorAll(variant.message)].filter((node) => visible(node) &&
    !node.closest('.bubbles-remover,[aria-hidden="true"],[inert]') &&
    !node.closest(variant.list)?.matches(".is-animating"));
  const list = messages.at(-1)?.closest(variant.list);
  return list ? { list, messages: messages.filter((node) => node.closest(variant.list) === list) } : null;
}

function category(message) {
  const parts = [...message.querySelectorAll(mediaNodes)];
  if (message.matches(mediaNodes)) parts.unshift(message);
  return parts.length ? categoryFor(parts.map((node) => node.tagName + " " + String(node.className))) : null;
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function nativeMenu() {
  return [...document.querySelectorAll(variant.menu)].find(visible);
}

async function askTelegram(message, current) {
  if (nativeMenu()) return "busy";
  const currentList = conversation();
  if (!currentList || !currentList.messages.includes(message)) return "unavailable";
  message.scrollIntoView({ block: "center" });
  const box = message.getBoundingClientRect();
  const x = Math.max(1, Math.min(innerWidth - 2, box.left + box.width / 2));
  const y = Math.max(1, Math.min(innerHeight - 2, box.top + box.height / 2));
  const target = document.elementFromPoint(x, y);
  const press = target?.closest(variant.message) === message ? target : message;
  press.dispatchEvent(new MouseEvent("contextmenu", {
    bubbles: true, cancelable: true, button: 2, clientX: x, clientY: y, view: window,
  }));
  let menu;
  for (let step = 0; step < 18 && !menu; step++) {
    await delay(90);
    if (current.stopped || current.key !== conversationKey(location)) return "stopped";
    menu = nativeMenu();
  }
  if (!menu) return "unavailable";
  const button = [...menu.querySelectorAll(variant.action)].find((item) => {
    const label = (variant.label && item.querySelector(variant.label)?.textContent) ||
      item.getAttribute("aria-label") || item.textContent || "";
    return visible(item) && !item.matches('[disabled],[aria-disabled="true"],.disabled,.hide') &&
      isDownloadAction(label);
  });
  if (button) button.click();
  else {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    // Some versions close their menu on the next outside click.
    if (nativeMenu() === menu) message.ownerDocument.body.click();
  }
  for (let step = 0; step < 16 && nativeMenu() === menu; step++) await delay(80);
  return button ? "requested" : "unavailable";
}


function idOf(message) {
  return message.dataset.messageId ?? message.dataset.mid;
}

// Telegram virtualizes the history. Walk progressively, with overlap, in both
// directions in case the conversation was opened at a message in the middle.
async function walk(current, visit, finished = () => false) {
  for (const direction of [-1, 1]) {
    let idle = 0;
    let previous = "";
    while (!current.stopped && current.key === conversationKey(location)) {
      const open = conversation();
      if (!open) {
        if (++idle >= 4) return "history";
        await delay(750);
        continue;
      }

      const windowKey = open.messages.map(idOf).join(",");
      for (const message of open.messages) {
        if (current.stopped || current.key !== conversationKey(location)) break;
        if (!message.isConnected) continue;
        const outcome = await visit(message);
        if (outcome) return outcome;
        if (finished()) return;
      }

      if (current.stopped || current.key !== conversationKey(location)) break;
      const { list } = conversation() ?? open;
      const before = list.scrollTop;
      list.scrollTop += direction * Math.max(1, Math.floor(list.clientHeight * 0.75));
      const moved = Math.abs(list.scrollTop - before) > 1;
      if (moved || windowKey !== previous) idle = 0;
      else idle++;
      if (idle >= 3) break;
      previous = windowKey;
      list.dispatchEvent(new Event("scroll"));
      await delay(moved ? 180 : 850);
    }
  }
  if (current.key !== conversationKey(location)) return "changed";
  if (current.stopped) return "paused";
}

async function analyze(current) {
  const seen = new Set();
  try {
    current.reason = await walk(current, (message) => {
      const id = idOf(message);
      if (!id || seen.has(id)) return;
      seen.add(id);
      current.scanned++;
      const type = category(message);
      if (!type) return;
      current.inventory.set(id, type);
      current.counts[type] = (current.counts[type] ?? 0) + 1;
    });
    current.phase = current.reason ? "incomplete" : "ready";
  } catch {
    current.reason = "error";
    current.phase = "incomplete";
  }
}

async function download(current, filters) {
  const pending = new Set([...current.inventory].filter(([id, type]) => filters.has(type) && !current.sent.has(id)).map(([id]) => id));
  try {
    current.reason = pending.size ? await walk(current, async (message) => {
      const id = idOf(message);
      if (!pending.has(id)) return;
      const result = await askTelegram(message, current);
      if (result === "busy") return "menu";
      if (result === "stopped") return current.stopped ? "paused" : "changed";
      pending.delete(id);
      if (result === "requested") {
        current.sent.add(id);
        const type = current.inventory.get(id);
        current.sentCounts[type] = (current.sentCounts[type] ?? 0) + 1;
        current.requested++;
        await delay(500);
      } else {
        current.skipped++;
      }
    }, () => pending.size === 0) : undefined;
    current.missing = pending.size;
  } catch {
    current.reason = "error";
    current.missing = pending.size;
  } finally {
    current.phase = "finished";
  }
}

function running() {
  return job?.phase === "analysis" || job?.phase === "download";
}

function status(key) {
  if (!job) return null;
  const { phase, scanned, counts, requested, skipped, missing, reason } = job;
  return { phase, running: running(), valid: key !== null && key === job.key,
    scanned, counts, requested, skipped, missing, reason, sentCounts: job.sentCounts };
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || message?.channel !== channel) return;
  const key = conversationKey(location);
  if (message.action === "stop" && running()) job.stopped = true;
  if (message.action === "analyze") {
    if (running()) return reply({ error: "running", job: status(key) });
    if (!key || !conversation()) return reply({ error: "chat", job: status(key) });
    job = { key, phase: "analysis", stopped: false, scanned: 0, counts: {},
      inventory: new Map(), sent: new Set(), sentCounts: {}, requested: 0, skipped: 0, missing: 0 };
    void analyze(job);
  }
  if (message.action === "start") {
    if (running()) return reply({ error: "running", job: status(key) });
    if (!job || !["ready", "finished"].includes(job.phase) || !key || key !== job.key) {
      return reply({ error: "analysis", job: status(key) });
    }
    if (!Array.isArray(message.types) || message.types.length > 8) return reply({ error: "types", job: status(key) });
    const requestedTypes = new Set(message.types);
    if (![...job.inventory].some(([id, type]) => requestedTypes.has(type) && !job.sent.has(id))) {
      return reply({ error: "types", job: status(key) });
    }
    Object.assign(job, { phase: "download", stopped: false, requested: 0, skipped: 0, missing: 0, reason: undefined });
    void download(job, requestedTypes);
  }
  reply({ available: !!key && !!conversation(), job: status(key) });
});
