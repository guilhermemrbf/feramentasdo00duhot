import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { Uint8ArrayReader, Uint8ArrayWriter, ZipReader } from "@zip.js/zip.js";

const temp = await mkdtemp(join(tmpdir(), "mousefy-tg-e2e-"));
const chrome = spawn(process.env.TELEGRAM_CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe", [
  "--headless=new", "--no-first-run", "--disable-background-networking",
  "--enable-unsafe-extension-debugging", "--remote-debugging-pipe",
  "--user-data-dir=" + join(temp,"profile"), "about:blank",
], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"], windowsHide: true });
let id = 0, buffer = "";
const pending = new Map();
chrome.stdio[4].on("data", (chunk) => {
  buffer += chunk.toString();
  let end;
  while ((end = buffer.indexOf("\0")) >= 0) {
    const packet = JSON.parse(buffer.slice(0, end));
    buffer = buffer.slice(end + 1);
    pending.get(packet.id)?.(packet);
  }
});
function send(method, params = {}, sessionId) {
  return new Promise((resolve, reject) => {
    const packet = ++id;
    const timeout = setTimeout(() => {
      pending.delete(packet); reject(new Error(method + " timed out"));
    }, 12000);
    pending.set(packet, ({result,error}) => {
      clearTimeout(timeout); pending.delete(packet);
      if (error) reject(new Error(error.message)); else resolve(result);
    });
    chrome.stdio[3].write(JSON.stringify({id:packet,method,params,sessionId}) + "\0");
  });
}
let sessionId;
async function open(path) {
  const { id } = await send("Extensions.loadUnpacked", { path });
  const { targetId } = await send("Target.createTarget", { url: "chrome-extension://" + id + "/index.html" });
  ({ sessionId } = await send("Target.attachToTarget", { targetId, flatten:true }));
}
async function evaluate(expression) {
  const response = await send("Runtime.evaluate", {expression,returnByValue:true,userGesture:true}, sessionId);
  if (response.exceptionDetails) throw Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
  return response.result.value;
}
async function wait(expression) {
  for (let retry=0;retry<60;retry++) {
    if (await evaluate(expression)) return;
    await delay(150);
  }
  throw Error("Estado não alcançado: " + expression);
}
const click = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
function select(id, value) {
  return evaluate(`(() => {const element=document.getElementById(${JSON.stringify(id)});
    element.value=${JSON.stringify(value)}; element.dispatchEvent(new Event("change"));
  })()`);
}
try {
  await open(resolve(process.env.TELEGRAM_EXTENSION_OUTPUT || "dist/chrome"));
  await send("Emulation.setDeviceMetricsOverride", { width:320, height:800, deviceScaleFactor:1, mobile:false }, sessionId);
  await wait('document.querySelector("#choose") && document.querySelector("#save").disabled');
  assert.equal(await evaluate('chrome.runtime.getManifest().host_permissions'),undefined);
  assert.equal(await evaluate('chrome.runtime.getManifest().permissions'),undefined);
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'),true);
  const prepare = await send("Runtime.evaluate", {
    expression: "(async () => {"
      + "const root = await navigator.storage.getDirectory();"
      + "const exportDir = await root.getDirectoryHandle('ChatExport', {create:true});"
      + "const video = await exportDir.getDirectoryHandle('video_files', {create:true});"
      + "const photo = await exportDir.getDirectoryHandle('photos', {create:true});"
      + "for (const [dir,name,text] of [[video,'filme.mp4','VIDEO'],[photo,'foto.jpg','FOTO'],[exportDir,'result.json','METADATA']]) {"
      + "const writer = await (await dir.getFileHandle(name,{create:true})).createWritable();"
      + "await writer.write(text); await writer.close(); }"
      + "showDirectoryPicker = async () => exportDir;"
      + "showSaveFilePicker = async ({ suggestedName }) => root.getFileHandle(suggestedName,{create:true});"
      + "})()", awaitPromise:true, returnByValue:true,
  }, sessionId);
  assert.equal(prepare.exceptionDetails, undefined);
  await click("#choose");
  await wait('document.querySelector("#status").textContent.includes("2 arquivos encontrados")');
  assert.equal(await evaluate('document.querySelector("#types").textContent.includes("Vídeos · 1")'),true);
  await click('#media-list button[aria-label="Salvar foto.jpg"]');
  await wait('document.querySelector("#status").textContent.includes("Arquivo salvo")');
  const single = await send("Runtime.evaluate", {
    expression: "navigator.storage.getDirectory().then(dir => dir.getFileHandle('foto.jpg')).then(handle => handle.getFile()).then(file => file.text())",
    awaitPromise: true, returnByValue: true,
  }, sessionId);
  assert.equal(single.result.value, "FOTO");
  await click('#media-list li:has(button[aria-label="Salvar foto.jpg"]) input');
  await click("#save");
  await wait('document.querySelector("#status").textContent.includes("ZIP salvo com 1 arquivo.")');
  const zip = await send("Runtime.evaluate", {
    expression: "(async () => { const root = await navigator.storage.getDirectory();"
      + "const file = await (await root.getFileHandle('ChatExport-midias.zip')).getFile();"
      + "return [...new Uint8Array(await file.arrayBuffer())]; })()",
    awaitPromise:true, returnByValue:true,
  }, sessionId);
  const archive = new ZipReader(new Uint8ArrayReader(new Uint8Array(zip.result.value)));
  const entries = await archive.getEntries();
  assert.deepEqual(entries.map((entry) => entry.filename), ["Vídeos/filme.mp4"]);
  assert.equal(Buffer.from(await entries[0].getData(new Uint8ArrayWriter())).toString(),"VIDEO");
  await archive.close();
  if (process.env.TELEGRAM_UI_SNAPSHOT) {
    const { data } = await send("Page.captureScreenshot", { format:"png" }, sessionId);
    await writeFile(process.env.TELEGRAM_UI_SNAPSHOT, Buffer.from(data, "base64"));
  }
  console.log("PASS Chrome sem permissões de sites, contagem por tipo, seleção individual, arquivo avulso e ZIP válido com os bytes originais");
  // Exercise the browser download path with real files and no File System Access pickers.
  const source = join(temp, "Chat");
  await mkdir(join(source, "photos"), { recursive: true });
  await writeFile(join(source, "photos", "foto.jpg"), "FOTO LOCAL");
  await writeFile(join(source, "messages.html"), "METADATA");
  await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: temp });
  await evaluate(`window.showSaveFilePicker = window.showDirectoryPicker = undefined;
    document.addEventListener("click", e => {
      if (e.target.matches("input[webkitdirectory]")) {
        e.preventDefault();
        e.target.dataset.opened = "yes";
      }
    });`);
  await click("#choose");
  assert.equal(await evaluate('!!document.querySelector("input[webkitdirectory][data-opened]")'), true);
  const { root } = await send("DOM.getDocument", {}, sessionId);
  const { nodeId } = await send("DOM.querySelector", { nodeId: root.nodeId, selector: "input[webkitdirectory]" }, sessionId);
  await send("DOM.setFileInputFiles", { nodeId, files: [source] }, sessionId);
  await wait('document.querySelector("#status").textContent.includes("1 arquivo encontrado em Chat.")');
  await click('#media-list button[aria-label="Salvar foto.jpg"]');
  async function downloaded(name) {
    for (let retry = 0; retry < 60; retry++) {
      try { return await readFile(join(temp, name)); }
      catch (error) { if (error.code !== "ENOENT") throw error; }
      await delay(100);
    }
    throw Error("Download ausente " + name);
  }
  assert.equal((await downloaded("foto.jpg")).toString(), "FOTO LOCAL");
  await click("#save");
  const local = new ZipReader(new Uint8ArrayReader(await downloaded("Chat-midias.zip")));
  const localEntries = await local.getEntries();
  assert.deepEqual(localEntries.map(entry => entry.filename), ["Fotos/foto.jpg"]);
  assert.equal(Buffer.from(await localEntries[0].getData(new Uint8ArrayWriter())).toString(), "FOTO LOCAL");
  await local.close();
  console.log("PASS pasta webkitdirectory, download avulso e ZIP local com os bytes originais");
} finally {
  const finished = once(chrome, "exit");
  await send("Browser.close").catch(() => chrome.kill());
  await finished;
  await rm(temp, {recursive:true,force:true,maxRetries:5});
}
