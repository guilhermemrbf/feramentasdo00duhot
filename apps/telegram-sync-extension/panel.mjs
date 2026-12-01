import { BaseTelegramClient, TelegramClient, MemoryStorage } from "@mtcute/web";
import QRCode from "qrcode";
import { downloadInfo } from "./media.mjs";
import { clearWorkspace, setWorkspace } from "./workspace.mjs";
import { summarizeDialog, validateConnection } from "./connection.mjs";

const form = document.querySelector("#connection");
const submit = form.querySelector("button");
const status = document.querySelector("#status");
const qr = document.querySelector("#qr");
const twoFactor = document.querySelector("#two-factor");
const disconnect = document.querySelector("#disconnect");
const dialogs = document.querySelector("#dialogs");
const search = document.querySelector("#search");
const results = document.querySelector("#results");
const recent = document.querySelector("#recent");
const recentStatus = document.querySelector("#recent-status");
const recentTitle = document.querySelector("#recent-title");
const recentList = document.querySelector("#recent-list");
const licenseEndpoint = "https://mausehot.vercel.app/api/telegram-license";
let active;

class UserFacingError extends Error {}

async function checkLicense(license, account, register, signal) {
  const response = await fetch(licenseEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ license, telegramId: account, register }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    redirect: "error",
    cache: "no-store",
  });
  if (response.ok && (await response.json()).ok === true) return;
  const errors = {
    401: "A licença é inválida ou foi substituída. Confira na Mousefy.",
    403: "É necessário um plano ativo para conectar a conta.",
    409: "Confira o vínculo da conta e o limite de contas na licença da Mousefy.",
  };
  throw new UserFacingError(errors[response.status] ?? "A Mousefy não conseguiu validar a licença.");
}

function clearQr() {
  qr.hidden = true;
  qr.replaceChildren();
}

function promptPassword(signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    twoFactor.hidden = false;
    twoFactor.elements.password.focus();
    function cleanup() {
      signal.removeEventListener("abort", cancel);
      twoFactor.removeEventListener("submit", confirm);
      twoFactor.reset();
      twoFactor.hidden = true;
    }
    function cancel() {
      cleanup();
      reject(signal.reason);
    }
    function confirm(event) {
      event.preventDefault();
      const { value } = twoFactor.elements.password;
      cleanup();
      resolve(value);
    }
    signal.addEventListener("abort", cancel, { once: true });
    twoFactor.addEventListener("submit", confirm);
  });
}

async function closeSession(current, message, revoke = false) {
  if (active !== current || current.closing) return;
  current.closing = true;
  current.abort.abort();
  try {
    if (revoke && current.account) {
      const timeout = AbortSignal.timeout(8000);
      await Promise.race([
        current.tg.logOut(),
        new Promise((_, reject) => {
          timeout.addEventListener("abort", () => reject(timeout.reason), { once: true });
        }),
      ]);
    }
  } catch {
    message = "Sessão local encerrada. Confira a revogação em Telegram → Dispositivos.";
  } finally {
    await current.tg?.destroy().catch(() => {});
    if (active !== current) return;
    active = undefined;
    clearWorkspace();
    clearQr();
    results.replaceChildren();
    form.hidden = false;
    document.querySelector(".connection-guide").open = true;
    form.reset();
    submit.disabled = false;
    disconnect.hidden = true;
    dialogs.hidden = true;
    recent.hidden = true;
    recentList.replaceChildren();
    status.textContent = message;
  }
}

async function refresh(current) {
  search.disabled = true;
  status.textContent = "Conectado. Consultando seus grupos e canais…";
  const list = document.createDocumentFragment();
  const entries = [];
  try {
    await checkLicense(current.license, current.account, false, current.abort.signal);
    for await (const entry of current.tg.iterDialogs({ limit: 100, archived: "keep" })) {
      if (active !== current || current.abort.signal.aborted) return;
      const item = summarizeDialog(entry);
      if (!item) continue;
      entries.push({ peer: entry.peer, item });
      const row = document.createElement("li");
      const open = document.createElement("button");
      open.type = "button";
      open.textContent = item.title + " · " + item.type + " · " + item.id;
      open.addEventListener("click", () => void showRecent(current, entry.peer, item.title));
      row.append(open);
      list.append(row);
    }
    if (active !== current || current.abort.signal.aborted) return;
    results.replaceChildren(list);
    setWorkspace(current, entries, () => checkLicense(current.license, current.account, false, current.abort.signal));
    status.textContent = results.childElementCount
      ? "Conectado. " + results.childElementCount + (results.childElementCount === 1 ? " grupo ou canal encontrado." : " grupos e canais encontrados.")
      : "Conectado. Nenhum grupo ou canal encontrado.";
  } catch (error) {
    if (active !== current || current.abort.signal.aborted) return;
    results.replaceChildren();
    clearWorkspace();
    status.textContent = error instanceof UserFacingError ? error.message : "Não foi possível consultar a lista. Tente novamente.";
  } finally {
    search.disabled = false;
  }
}

async function showRecent(current, peer, title) {
  if (active !== current) return;
  const selection = {};
  current.selection = selection;
  const selected = () => active === current && current.selection === selection &&
    !current.abort.signal.aborted;
  recent.hidden = false;
  recentTitle.textContent = title;
  recentStatus.textContent = "Consultando as últimas 30 mensagens…";
  recentList.replaceChildren();
  try {
    await checkLicense(current.license, current.account, false, current.abort.signal);
    const chat = await current.tg.getChat(peer.inputPeer);
    if (!selected()) return;
    if (chat.hasContentProtection) {
      recentStatus.textContent = "Este grupo ou canal restringe o salvamento de conteúdo.";
      return;
    }
    const messages = await current.tg.getHistory(chat.inputPeer, { limit: 30 });
    if (!selected()) return;
    for (const message of messages) {
      const info = downloadInfo(message);
      if (!info) continue;
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Baixar " + info.filename;
      button.addEventListener("click", async () => {
        if (!selected() || current.downloading) return;
        current.downloading = true;
        button.disabled = true;
        recentStatus.textContent = "Baixando o arquivo…";
        try {
          await checkLicense(current.license, current.account, false, current.abort.signal);
          const fresh = await current.tg.getChat(chat.inputPeer);
          const [updated] = await current.tg.getMessages(fresh.inputPeer, [message.id]);
          const file = fresh.hasContentProtection ? null : downloadInfo(updated);
          if (!file) throw new UserFacingError("O arquivo não está mais disponível para download.");
          if (!selected()) return;
          const data = await current.tg.downloadAsBuffer(file.media, { abortSignal: current.abort.signal });
          if (!selected()) return;
          const url = URL.createObjectURL(new Blob([data], { type: "application/octet-stream" }));
          const link = document.createElement("a");
          link.href = url;
          link.download = file.filename;
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 30000);
          recentStatus.textContent = "Arquivo enviado aos downloads do Chrome.";
        } catch (error) {
          if (selected()) recentStatus.textContent = error instanceof UserFacingError
            ? error.message : "Não foi possível baixar este arquivo. Tente novamente.";
        } finally {
          current.downloading = false;
          button.disabled = false;
        }
      });
      item.append(button);
      recentList.append(item);
    }
    recentStatus.textContent = recentList.childElementCount
      ? "Arquivos disponíveis nas últimas 30 mensagens. Limite de 50 MB por arquivo nesta prévia."
      : "Nenhum arquivo compatível encontrado nas últimas 30 mensagens.";
  } catch (error) {
    if (selected()) recentStatus.textContent = error instanceof UserFacingError
      ? error.message : "Não foi possível consultar as mídias. Selecione o canal novamente.";
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (active) return;
  let input;
  try {
    input = validateConnection(Object.fromEntries(new FormData(form)));
  } catch (error) {
    status.textContent = error.message;
    return;
  }
  const current = { abort: new AbortController(), license: input.license };
  active = current;
  const signal = current.abort.signal;
  submit.disabled = true;
  disconnect.hidden = false;
  disconnect.textContent = "Cancelar conexão";
  status.textContent = "Verificando a licença…";
  form.reset();
  let qrVersion = 0;
  try {
    await checkLicense(input.license, undefined, false, signal);
    current.tg = new TelegramClient({
      client: new BaseTelegramClient({
        apiId: input.apiId, apiHash: input.apiHash, storage: new MemoryStorage(),
      }),
    });
    status.textContent = "Preparando a autorização do Telegram…";
    const qrSignal = AbortSignal.any([signal, AbortSignal.timeout(180000)]);
    const me = await current.tg.signInQr({
      abortSignal: qrSignal,
      onUrlUpdated(url) {
        const version = ++qrVersion;
        void QRCode.toDataURL(url, { width: 232, margin: 4 }).then((image) => {
          if (active !== current || qrSignal.aborted || version !== qrVersion) return;
          const code = new Image(232, 232);
          code.alt = "QR Code de autorização do Telegram";
          code.src = image;
          qr.replaceChildren(code);
          qr.hidden = false;
          status.textContent = "No Telegram do celular, abra Configurações → Dispositivos e escaneie o QR.";
        }).catch(() => current.abort.abort());
      },
      onQrScanned() {
        ++qrVersion;
        clearQr();
        status.textContent = "Confirmando a autorização…";
      },
      password: () => promptPassword(qrSignal),
      invalidPasswordCallback() { status.textContent = "Senha incorreta. Tente novamente."; },
    });
    ++qrVersion;
    clearQr();
    current.account = String(me.id);
    await checkLicense(current.license, current.account, true, signal);
    form.hidden = true;
    document.querySelector(".connection-guide").open = false;
    disconnect.textContent = "Encerrar sessão local";
    dialogs.hidden = false;
    await refresh(current);
  } catch (error) {
    if (active === current && !signal.aborted) {
      const message = error instanceof UserFacingError ? error.message :
        error?.name === "TimeoutError" ? "O tempo para escanear o QR terminou. Gere um novo código." :
        "Não foi possível autorizar. Confira a internet, o API ID e o API Hash e tente novamente.";
      await closeSession(current, message, true);
    } else if (active === current) {
      await closeSession(current, "A autorização foi interrompida.");
    }
  }
});

disconnect.addEventListener("click", () => {
  if (active) void closeSession(active, active.account ? "Sessão encerrada." : "Conexão cancelada.", true);
});
search.addEventListener("click", () => {
  if (active?.account) void refresh(active);
});
