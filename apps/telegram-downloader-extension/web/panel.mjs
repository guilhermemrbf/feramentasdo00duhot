import { pilotClient } from "../web.mjs";
import { inspectView } from "./inspect.mjs";

const tabId = Number(new URL(location.href).searchParams.get("tab"));
const count = document.querySelector("#count");
const status = document.querySelector("#status");
const button = document.querySelector("button");
async function inspect() {
  button.disabled = true;
  try {
    if (!tabId) throw Error();
    const tab = await chrome.tabs.get(tabId);
    const client = pilotClient(tab.url);
    if (!client || !tab.active) throw Error();
    const [frame] = await chrome.scripting.executeScript({
      target:{tabId}, func:inspectView, args:[client,tab.url],
    });
    const now = await chrome.tabs.get(tabId);
    if (!now.active || now.url !== tab.url || !frame.result) throw Error();
    const {rendered,restricted} = frame.result;
    count.textContent = "Web" + client.toUpperCase() + " · " + rendered + " mensagens na tela";
    status.textContent = "Mensagens com indicação de restrição: " + restricted +
      ". Não foi possível confirmar o histórico completo e os arquivos originais.";
  } catch {
    count.textContent = "Abra o Telegram News";
    status.textContent = "Clique na extensão na aba do Telegram Web para iniciar a verificação.";
  } finally {
    button.disabled = false;
  }
}
button.onclick = inspect;
chrome.tabs.onUpdated.addListener((id, change) => {
  if (id === tabId && (change.url || change.status === "loading")) {
    count.textContent = "A página mudou";
    status.textContent = "Verifique a conversa novamente.";
  }
});
inspect();
