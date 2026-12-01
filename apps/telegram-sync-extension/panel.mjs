import { BaseTelegramClient, TelegramClient, MemoryStorage } from "@mtcute/web";
import "./web-panel.mjs";
import { clearWorkspace, setWorkspace } from "./workspace.mjs";
import { summarizeDialog, validateConnection } from "./connection.mjs";

const connectionCard = document.querySelector("#connection-card");
const form = document.querySelector("#connection");
const submit = form.querySelector("button");
const status = document.querySelector("#status");
const loginCode = document.querySelector("#login-code");
const twoFactor = document.querySelector("#two-factor");
const disconnect = document.querySelector("#disconnect");
const retryDialogs = document.querySelector("#retry-dialogs");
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

function promptField(step, field, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    step.hidden = false;
    step.elements[field].focus();
    function cleanup() {
      signal.removeEventListener("abort", cancel);
      step.removeEventListener("submit", confirm);
      step.reset();
      step.hidden = true;
    }
    function cancel() {
      cleanup();
      reject(signal.reason);
    }
    function confirm(event) {
      event.preventDefault();
      const { value } = step.elements[field];
      cleanup();
      resolve(value);
    }
    signal.addEventListener("abort", cancel, { once: true });
    step.addEventListener("submit", confirm);
  });
}

async function authorize(tg, phone, signal) {
  const delivery = await tg.sendCode({ phone, abortSignal: signal });
  if (!delivery.phoneCodeHash) return delivery;
  let codeNotice = "Digite o código que o Telegram enviou ao seu dispositivo.";
  for (;;) {
    status.textContent = codeNotice;
    const phoneCode = await promptField(loginCode, "code", signal);
    try {
      return await tg.signIn({ phone, phoneCode, phoneCodeHash: delivery.phoneCodeHash, abortSignal: signal });
    } catch (error) {
      const code = String(error?.text ?? error?.message ?? "");
      if (/PHONE_CODE_INVALID/.test(code)) {
        codeNotice = "Código incorreto. Confira o código no Telegram.";
        continue;
      }
      if (/PHONE_CODE_EXPIRED/.test(code)) throw new UserFacingError("Código expirado. Solicite outro código.");
      if (!/SESSION_PASSWORD_NEEDED/.test(code)) throw error;
      break;
    }
  }
  let passwordNotice = "O Telegram pediu a senha da verificação em duas etapas.";
  for (;;) {
    status.textContent = passwordNotice;
    const password = await promptField(twoFactor, "password", signal);
    try { return await tg.checkPassword({ password, abortSignal: signal }); }
    catch (error) {
      if (!/PASSWORD_HASH_INVALID/.test(String(error?.text ?? error?.message ?? ""))) throw error;
      passwordNotice = "Senha incorreta. Tente novamente.";
    }
  }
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
    connectionCard.classList.remove("connected");
    form.hidden = false;
    document.querySelector(".connection-guide").open = true;
    form.reset();
    submit.disabled = false;
    disconnect.hidden = true;
    retryDialogs.hidden = true;
    status.textContent = message;
  }
}

async function refresh(current) {
  retryDialogs.hidden = true;
  status.textContent = "Conectado. Preparando suas operações…";
  const entries = [];
  try {
    await checkLicense(current.license, current.account, false, current.abort.signal);
    for await (const entry of current.tg.iterDialogs({ archived: "keep" })) {
      if (active !== current || current.abort.signal.aborted) return;
      const item = summarizeDialog(entry);
      if (item) entries.push({ peer: entry.peer, item });
    }
    if (active !== current || current.abort.signal.aborted) return;
    setWorkspace(current, entries, () => checkLicense(current.license, current.account, false, current.abort.signal));
    status.textContent = "Conta conectada.";
  } catch (error) {
    if (active !== current || current.abort.signal.aborted) return;
    clearWorkspace();
    retryDialogs.hidden = false;
    status.textContent = error instanceof UserFacingError ? error.message : "Não foi possível preparar suas operações.";
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (active) return;
  let input;
  try {
    const values = Object.fromEntries(new FormData(form));
    input = validateConnection(values);
    input.phone = values.phone.trim();
    if (!/^\+[1-9]\d{7,14}$/.test(input.phone)) throw new UserFacingError("Informe o telefone com código do país.");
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
  try {
    await checkLicense(input.license, undefined, false, signal);
    current.tg = new TelegramClient({
      client: new BaseTelegramClient({
        apiId: input.apiId, apiHash: input.apiHash, storage: new MemoryStorage(),
      }),
    });
    status.textContent = "Solicitando o código de autorização ao Telegram…";
    const me = await authorize(current.tg, input.phone, AbortSignal.any([signal, AbortSignal.timeout(180000)]));
    current.account = String(me.id);
    await checkLicense(current.license, current.account, true, signal);
    connectionCard.classList.add("connected");
    form.hidden = true;
    document.querySelector(".connection-guide").open = false;
    disconnect.textContent = "Encerrar sessão local";
    await refresh(current);
  } catch (error) {
    if (active === current && !signal.aborted) {
      const message = error instanceof UserFacingError ? error.message :
        error?.name === "TimeoutError" ? "O tempo de autorização terminou. Solicite um novo código." :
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
retryDialogs.addEventListener("click", () => {
  if (active?.account) void refresh(active);
});
