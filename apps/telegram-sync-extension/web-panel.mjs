const channel = "mousefy-telegram-web-download";
const form = document.querySelector("#web-download");
const summary = document.querySelector("#web-download-status");
const fields = document.querySelector("#web-types");
const inventory = document.querySelector("#web-inventory");
const analyze = document.querySelector("#web-analyze");
const go = document.querySelector("#web-start");
const stop = document.querySelector("#web-stop");
const all = document.querySelector("#web-all");
const types = [...form.querySelectorAll('[name="web-type"]')];
let tabId = null;
let timer;
let currentState;

async function active() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.url?.startsWith("https://web.telegram.org/") ? tab.id : null;
}

function send(id, action, data = {}) {
  return chrome.tabs.sendMessage(id, { channel, action, ...data });
}

function syncTypes() {
  const checked = types.filter((type) => type.checked);
  const job = currentState?.job;
  all.checked = checked.length === types.length;
  all.indeterminate = checked.length > 0 && checked.length < types.length;
  go.disabled = !currentState?.available || !job?.valid || job.running ||
    !["ready", "finished"].includes(job.phase) ||
    !checked.some(({ value }) => (job.counts[value] ?? 0) > (job.sentCounts[value] ?? 0));
}

function render(state) {
  currentState = state;
  const job = state?.job;
  analyze.disabled = !!job?.running;
  stop.hidden = !job?.running;
  syncTypes();
  inventory.hidden = !job?.valid || job.phase === "analysis";
  fields.hidden = inventory.hidden || job.phase === "incomplete";
  if (!inventory.hidden) {
    const list = document.createElement("ul");
    for (const input of types) {
      const item = document.createElement("li");
      item.textContent = input.parentElement.textContent.trim() + ": " + (job.counts[input.value] ?? 0);
      list.append(item);
    }
    inventory.replaceChildren(list);
  }

  if ((job && !job.valid) || state?.error === "analysis") {
    summary.textContent = "O grupo, canal ou tópico mudou. Analise a conversa aberta antes de baixar.";
  } else if (!job || state?.error === "chat") {
    summary.textContent = "Abra o grupo, canal ou tópico no Telegram Web e analise o histórico.";
  } else if (job.phase === "analysis") {
    summary.textContent = "Analisando o histórico. " + job.scanned + " mensagens verificadas. Mantenha a aba aberta.";
  } else if (job.phase === "ready") {
    const found = Object.values(job.counts).reduce((sum, count) => sum + count, 0);
    summary.textContent = "Análise concluída. " + found + " mensagens com mídia em " + job.scanned +
      " mensagens verificadas. " + (found ? "Escolha os tipos e inicie o download." : "Nenhuma mídia encontrada.");
  } else if (job.phase === "incomplete") {
    summary.textContent = job.reason === "paused" ? "Análise pausada. Analise novamente para liberar o download."
      : "O Telegram Web deixou de mostrar o histórico. Abra a conversa e analise novamente.";
  } else {
    const counters = job.requested + " downloads enviados ao Telegram · " + job.skipped + " sem opção de baixar" +
      (job.missing ? " · " + job.missing + " itens pendentes" : "") + ".";
    const end = {
      paused: "Download pausado.",
      error: "O download foi interrompido. Tente novamente.",
      history: "O Telegram Web deixou de mostrar o histórico.",
      menu: "Feche o menu aberto no Telegram e inicie novamente.",
    };
    summary.textContent = (job.running ? "Enviando downloads. " :
      (end[job.reason] ?? (job.missing ? "Alguns itens analisados não apareceram novamente no histórico."
        : "Confira os arquivos nos Downloads do Chrome.")) + " ") + counters;
  }
}

async function poll() {
  if (tabId === null) return;
  try {
    const state = await send(tabId, "status");
    render(state);
    if (state?.job) timer = setTimeout(poll, 750);
  } catch {
    render(null);
    summary.textContent = "A aba deixou de responder. Recarregue o Telegram Web e tente de novo.";
  }
}

all.addEventListener("change", () => {
  for (const item of types) item.checked = all.checked;
  syncTypes();
});
for (const item of types) item.addEventListener("change", syncTypes);

async function execute(action) {
  clearTimeout(timer);
  analyze.disabled = true;
  go.disabled = true;
  try {
    tabId = await active();
    if (tabId === null) {
      render(null);
      summary.textContent = "Selecione a aba do Telegram Web e abra a conversa.";
      return;
    }
    const state = await send(tabId, action, { types:types.filter((item) => item.checked).map((item) => item.value) });
    render(state);
    if (state?.job) timer = setTimeout(poll, 750);
  } catch {
    render(null);
    summary.textContent = "Recarregue a aba do Telegram Web depois de atualizar a extensão.";
  }
}

analyze.addEventListener("click", () => void execute("analyze"));
form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!go.disabled) void execute("start");
});
stop.addEventListener("click", async () => {
  if (tabId !== null) await send(tabId, "stop").catch(() => {});
});
async function refresh() {
  if (currentState?.job?.running) return;
  clearTimeout(timer);
  tabId = await active();
  if (tabId !== null) void poll();
  else render(null);
}
chrome.tabs.onActivated.addListener(() => void refresh());
void refresh();
