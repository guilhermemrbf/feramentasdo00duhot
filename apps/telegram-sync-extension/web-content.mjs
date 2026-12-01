import { categoryFor, isDownloadAction } from "./web-download-core.mjs";

const channel = "mousefy-telegram-web-download";
const variants = {
  a: { message: '.Message[data-message-id], [data-testid="message"][data-message-id]',
    list: ".MessageList", menu: ".MessageContextMenu", action: ".MenuItem:has(.icon-download)" },
  k: { message: ".bubble[data-mid]", list: ".scrollable", menu: ".contextmenu",
    action: ".btn-menu-item", label: ".btn-menu-item-text" },
};
const variant = location.pathname.startsWith("/a") ? variants.a : variants.k;
const mediaNodes = "video,audio,.attachment,.media-inner,.media-photo,.media-video,.media-container,.Album,.File,.document,.Audio,.VoiceMessage,.audio-element,.voice-message,.video-container,.sticker,.sticker-wrapper,.is-media,.is-photo,.is-video,.is-audio";
let job = null;

const visible = (element) => element.isConnected && element.getClientRects().length > 0 &&
  getComputedStyle(element).visibility !== "hidden" && getComputedStyle(element).opacity !== "0";

function conversation() {
  // Each currently open list is scoped to its own visible messages.
  const messages = [...document.querySelectorAll(variant.message)].filter((node) => visible(node) &&
    !node.closest('.bubbles-remover,[aria-hidden="true"]'));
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
    if (current.stopped || current.page !== location.href) return "stopped";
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

async function run(current, filters, entire) {
  const seen = new Set();
  let stale = 0;
  try {
    while (!current.stopped && current.page === location.href) {
      const open = conversation();
      if (!open) break;
      let picked = 0;
      for (const message of open.messages) {
        if (current.stopped || current.page !== location.href) break;
        if (!message.isConnected) continue;
        const id = message.dataset.messageId ?? message.dataset.mid;
        if (!id || seen.has(id)) continue;
        seen.add(id);
        picked++;
        current.scanned++;
        const type = category(message);
        if (!type || !filters.has(type)) continue;
        const result = await askTelegram(message, current);
        if (result === "busy") { current.reason = "menu"; return; }
        if (result === "requested") {
          current.requested++;
          await delay(500);
        } else if (result === "unavailable") {
          current.skipped++;
        }
      }
      if (!entire) break;
      if (current.stopped || current.page !== location.href) break;
      stale = picked ? 0 : stale + 1;
      if (stale >= 3) break;
      const latest = conversation();
      latest?.messages[0]?.scrollIntoView({ block: "end" });
      if (latest?.list) {
        latest.list.scrollTop -= Math.max(300, latest.list.clientHeight);
        latest.list.dispatchEvent(new Event("scroll"));
      }
      await delay(1050);
    }
    if (current.page !== location.href) current.reason = "changed";
    else if (current.stopped) current.reason = "paused";
  } catch {
    current.reason = "error";
  } finally {
    current.running = false;
  }
}

function status() {
  return job ? { running: job.running, scanned: job.scanned, requested: job.requested,
    skipped: job.skipped, reason: job.reason } : null;
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || message?.channel !== channel) return;
  if (message.action === "stop" && job) job.stopped = true;
  if (message.action === "start") {
    if (job?.running) return reply({ error: "running" });
    if (!conversation() || !location.hash || /tgWebAuth/i.test(location.hash)) return reply({ error: "chat" });
    if (!Array.isArray(message.types) || !message.types.length || message.types.length > 8) return reply({ error: "types" });
    job = { page:location.href, running:true, stopped:false, scanned:0, requested:0, skipped:0 };
    void run(job, new Set(message.types), message.entire === true);
  }
  reply({ available: !!conversation(), job: status() });
});
