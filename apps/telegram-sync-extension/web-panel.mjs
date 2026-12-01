const channel = "mousefy-telegram-web-download";
const form = document.querySelector("#web-download");
const summary = document.querySelector("#web-download-status");
const go = document.querySelector("#web-start");
const stop = document.querySelector("#web-stop");
const all = document.querySelector("#web-all");
const types = [...form.querySelectorAll('[name="web-type"]')];
let tabId = null;
let timer;

async function active() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.url?.startsWith("https://web.telegram.org/") ? tab.id : null;
}

function send(id, action, data = {}) {
  return chrome.tabs.sendMessage(id, { channel, action, ...data });
}

function render(state) {
  const job = state?.job;
  go.disabled = !!job?.running || !types.some((item) => item.checked);
  stop.hidden = !job?.running;
  if (state?.error === "chat" || !state?.available && !job) {
    summary.textContent = "Abra uma conversa no Telegram Web com o histórico visível.";
    return;
  }
  if (state?.error === "running") {
    summary.textContent = "Já existe um lote em andamento nesta aba.";
    return;
  }
  if (!job) return;
  const counters = `${job.requested} downloads enviados ao Telegram · ${job.scanned} mensagens verificadas · ${job.skipped} sem opção de baixar.`;
  const end = {
    changed: "A conversa mudou. O lote foi interrompido.",
    paused: "Lote pausado.",
    error: "A página não conseguiu terminar o lote.",
    menu: "Feche o menu aberto no Telegram para continuar.",
  };
  summary.textContent = (job.running ? "Analisando a conversa. " :
    (end[job.reason] ?? (job.requested ? "Confira os arquivos nos Downloads do Chrome." : "Nenhuma mídia compatível apresentou a opção de baixar.")) + " ") + counters;
}

async function poll() {
  if (tabId === null) return;
  try {
    const state = await send(tabId, "status");
    render(state);
    if (state?.job?.running) timer = setTimeout(poll, 750);
  } catch {
    go.disabled = false;
    stop.hidden = true;
    summary.textContent = "A aba deixou de responder. Recarregue o Telegram Web e tente de novo.";
  }
}

function syncTypes() {
  const count = types.filter((type) => type.checked).length;
  all.checked = count === types.length;
  all.indeterminate = count > 0 && count < types.length;
  if (stop.hidden) go.disabled = count === 0;
}
all.addEventListener("change", () => {
  for (const item of types) item.checked = all.checked;
  syncTypes();
});
for (const item of types) item.addEventListener("change", syncTypes);

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (go.disabled) return;
  go.disabled = true;
  clearTimeout(timer);
  try {
    tabId = await active();
    if (tabId === null) {
      summary.textContent = "Selecione a aba do Telegram Web e abra a conversa.";
      syncTypes();
      return;
    }
    const state = await send(tabId, "start", { types:types.filter((item) => item.checked).map((item) => item.value),
      entire:form.elements.entire.checked });
    render(state);
    if (state?.job?.running || state?.error === "running") timer = setTimeout(poll,750);
  } catch {
    summary.textContent = "Recarregue a aba do Telegram Web depois de atualizar a extensão.";
    syncTypes();
  }
});
stop.addEventListener("click", async () => {
  if (tabId !== null) await send(tabId, "stop").catch(() => {});
});
