import { BlobReader, ZipWriter } from "@zip.js/zip.js";
import { labels, readExport } from "./media.mjs";

const byId = (id) => document.getElementById(id);
const choose = byId("choose");
const save = byId("save");
const cancel = byId("cancel");
const status = byId("status");
const progress = byId("progress");
const categories = byId("categories");
const types = byId("types");
let inventory = [];
let rootName = "";
let running;

function setBusy(value) {
  choose.disabled = value;
  categories.disabled = value;
  cancel.hidden = !value;
  save.disabled = value || !types.querySelector("input:checked");
}

function showCategories() {
  const counts = new Map();
  for (const { type } of inventory) counts.set(type, (counts.get(type) || 0) + 1);
  types.replaceChildren();
  for (const [type, label] of Object.entries(labels)) {
    if (!counts.has(type)) continue;
    const item = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.value = type;
    input.checked = true;
    item.append(input, label + " · " + counts.get(type));
    types.append(item);
  }
  categories.hidden = counts.size === 0;
}

choose.addEventListener("click", async () => {
  if (running) return;
  running = new AbortController();
  setBusy(true);
  progress.hidden = true;
  try {
    const folder = await window.showDirectoryPicker({ mode: "read" });
    inventory = [];
    showCategories();
    status.textContent = "Analisando a pasta exportada…";
    inventory = await readExport(folder, running.signal);
    rootName = folder.name;
    showCategories();
    status.textContent = inventory.length
      ? inventory.length + (inventory.length === 1 ? " arquivo encontrado em " : " arquivos encontrados em ") + rootName + "."
      : "Nenhuma mídia encontrada. Selecione a pasta de uma exportação do Telegram Desktop.";
  } catch (error) {
    status.textContent = error?.name === "AbortError" ? "Seleção ou análise cancelada." :
      "O Chrome não conseguiu ler a pasta. Confira o acesso e selecione novamente.";
  } finally {
    running = undefined;
    setBusy(false);
  }
});

types.addEventListener("change", () => setBusy(!!running));
cancel.addEventListener("click", () => running?.abort());

save.addEventListener("click", async () => {
  if (running || save.disabled) return;
  const selection = new Set([...types.querySelectorAll("input:checked")].map(({ value }) => value));
  const files = inventory.filter(({ type }) => selection.has(type));
  if (!files.length) return;
  running = new AbortController();
  const { signal } = running;
  setBusy(true);
  let sink;
  try {
    const destination = await window.showSaveFilePicker({
      suggestedName: (rootName.replace(/[^\p{L}\p{N} _-]/gu, "_").slice(0, 80) || "Telegram") + "-midias.zip",
      types: [{ description: "Arquivo ZIP", accept: { "application/zip": [".zip"] } }],
    });
    signal.throwIfAborted();
    const stream = await destination.createWritable();
    sink = stream.getWriter();
    const output = new WritableStream({
      write: (value) => sink.write(value),
      close: () => sink.close(),
      abort: (reason) => sink.abort(reason),
    });
    const archive = new ZipWriter(output, { level: 0, useWebWorkers: false });
    progress.max = files.length;
    progress.value = 0;
    progress.hidden = false;
    for (const { entry, handle } of files) {
      signal.throwIfAborted();
      status.textContent = "Gravando ZIP · " + progress.value + " de " + files.length + " arquivos.";
      await archive.add(entry, new BlobReader(await handle.getFile()), { signal });
      progress.value++;
    }
    signal.throwIfAborted();
    cancel.hidden = true;
    await archive.close();
    status.textContent = "ZIP salvo com " + files.length + (files.length === 1 ? " arquivo." : " arquivos.");
  } catch (error) {
    // Discard an incomplete archive. File System Access writes atomically on close.
    await sink?.abort().catch(() => {});
    progress.hidden = true;
    status.textContent = signal.aborted || error?.name === "AbortError" ? "Criação do ZIP cancelada." :
      "Não foi possível gravar o ZIP. Confira se a pasta exportada ainda existe e se há espaço livre.";
  } finally {
    running = undefined;
    setBusy(false);
  }
});
