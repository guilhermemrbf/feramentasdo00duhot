import { BlobReader, BlobWriter, ZipWriter } from "@zip.js/zip.js";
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
const excluded = new Set();
const pageSize = 40;
let page = 0;

function filteredFiles() {
  const enabled = new Set([...types.querySelectorAll("input:checked")].map(({ value }) => value));
  return inventory.filter(({ type }) => enabled.has(type));
}

function renderMedia() {
  const filtered = filteredFiles();
  const selected = filtered.filter(({ entry }) => !excluded.has(entry)).length;
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  page = Math.min(page, pages - 1);
  byId("library").hidden = !inventory.length;
  byId("selection-summary").textContent = selected + " de " + filtered.length + " mídias selecionadas";
  byId("page").textContent = (page + 1) + " / " + pages;
  byId("prev").disabled = !!running || page === 0;
  byId("next").disabled = !!running || page + 1 === pages;
  byId("select-all").disabled = !!running || selected === filtered.length;
  byId("select-none").disabled = !!running || selected === 0;
  const rows = filtered.slice(page * pageSize, (page + 1) * pageSize).map((item) => {
    const row = document.createElement("li");
    const label = document.createElement("label");
    const fileName = document.createElement("span");
    fileName.textContent = item.handle.name;
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = !excluded.has(item.entry);
    checkbox.disabled = !!running;
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) excluded.delete(item.entry);
      else excluded.add(item.entry);
      setBusy(!!running);
      byId("media-list").children[filtered.indexOf(item) % pageSize]?.querySelector("input")?.focus();
    });
    label.append(checkbox, fileName);
    const saveFile = document.createElement("button");
    saveFile.type = "button";
    saveFile.textContent = "Salvar";
    saveFile.setAttribute("aria-label", "Salvar " + item.handle.name);
    saveFile.disabled = !!running;
    saveFile.addEventListener("click", () => saveIndividual(item));
    row.append(label, saveFile);
    return row;
  });
  byId("media-list").replaceChildren(...rows);
  save.disabled = !!running || selected === 0;
}

function download(blob, name) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    // Let the browser start reading the file before releasing the URL.
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  }
}

async function saveIndividual(item) {
  if (running) return;
  running = new AbortController();
  const { signal } = running;
  setBusy(true);
  progress.hidden = true;
  try {
    const suggestedName = item.entry.split("/").at(-1);
    if (typeof window.showSaveFilePicker !== "function") {
      const file = await item.handle.getFile();
      signal.throwIfAborted();
      download(file, suggestedName);
      status.textContent = "Download solicitado · " + suggestedName;
      return;
    }
    const destination = await window.showSaveFilePicker({ suggestedName });
    signal.throwIfAborted();
    const file = await item.handle.getFile();
    await file.stream().pipeTo(await destination.createWritable(), { signal });
    status.textContent = "Arquivo salvo · " + item.handle.name;
  } catch (error) {
    status.textContent = signal.aborted || error?.name === "AbortError" ? "Download cancelado." :
      "Não foi possível salvar o arquivo. Confira o acesso à pasta e o espaço disponível.";
  } finally {
    running = undefined;
    setBusy(false);
  }
}

byId("prev").addEventListener("click", () => { page--; renderMedia(); });
byId("next").addEventListener("click", () => { page++; renderMedia(); });
byId("select-all").addEventListener("click", () => {
  for (const { entry } of filteredFiles()) excluded.delete(entry);
  renderMedia();
});
byId("select-none").addEventListener("click", () => {
  for (const { entry } of filteredFiles()) excluded.add(entry);
  renderMedia();
});

function setBusy(value) {
  choose.disabled = value;
  byId("individual").disabled = value;
  categories.disabled = value;
  cancel.hidden = !value;
  renderMedia();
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

const individual = byId("files");
byId("individual").onclick=()=>{if (!running){individual.value="";individual.click();}};
individual.onchange=()=>{
  if(individual.files.length) inspectFolder({name:"Telegram",files:individual.files,individual:true});
};
const folderInput = byId("folder");
choose.addEventListener("click", () => {
  if (running) return;
  if (typeof window.showDirectoryPicker === "function") {
    inspectFolder();
  } else {
    folderInput.value = "";
    folderInput.click();
  }
});
folderInput.addEventListener("change", () => {
  const files = folderInput.files;
  if (files.length) inspectFolder({ files, name: files[0].webkitRelativePath.split("/")[0] });
});
folderInput.addEventListener("cancel", () => { status.textContent = "Seleção cancelada."; });

async function inspectFolder(selection) {
  if (running) return;
  running = new AbortController();
  setBusy(true);
  progress.hidden = true;
  try {
    const folder = selection ?? await window.showDirectoryPicker({ mode: "read" });
    inventory = [];
    excluded.clear();
    page = 0;
    showCategories();
    renderMedia();
    status.textContent = "Analisando a pasta exportada…";
    inventory = await readExport(folder, running.signal);
    rootName = folder.name;
    showCategories();
    status.textContent = inventory.length
      ? inventory.length + (inventory.length === 1 ? " arquivo encontrado em " : " arquivos encontrados em ") + rootName + "."
      : "Nenhuma mídia encontrada. Selecione a pasta de uma exportação do Telegram Desktop.";
  } catch (error) {
    status.textContent = error?.name === "AbortError" ? "Seleção ou análise cancelada." :
      "O navegador não conseguiu ler a pasta. Confira o acesso e selecione novamente.";
  } finally {
    running = undefined;
    setBusy(false);
  }
}

types.addEventListener("change", () => { page = 0; setBusy(!!running); });
cancel.addEventListener("click", () => running?.abort());

save.addEventListener("click", async () => {
  if (running || save.disabled) return;
  const files = filteredFiles().filter(({ entry }) => !excluded.has(entry));
  if (!files.length) return;
  running = new AbortController();
  const { signal } = running;
  setBusy(true);
  let sink;
  try {
    const suggestedName = (rootName.replace(/[^\p{L}\p{N} _-]/gu, "_").slice(0, 80) || "Telegram") + "-midias.zip";
    const direct = typeof window.showSaveFilePicker === "function";
    let output;
    if (direct) {
      const destination = await window.showSaveFilePicker({
        suggestedName,
        types: [{ description: "Arquivo ZIP", accept: { "application/zip": [".zip"] } }],
      });
      signal.throwIfAborted();
      const stream = await destination.createWritable();
      sink = stream.getWriter();
      output = new WritableStream({
        write: (value) => sink.write(value),
        close: () => sink.close(),
        abort: (reason) => sink.abort(reason),
      });
    } else {
      output = new BlobWriter("application/zip");
    }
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
    const blob = await archive.close();
    if (!direct) download(blob, suggestedName);
    status.textContent = (direct ? "ZIP salvo com " : "Download solicitado para o ZIP com ") + files.length + (files.length === 1 ? " arquivo." : " arquivos.");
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
