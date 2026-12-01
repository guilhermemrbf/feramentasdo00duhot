import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, cp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "esbuild";

const temp = await mkdtemp(join(tmpdir(), "mousefy-tg-e2e-"));
const fixtureDir = join(temp, "fixture");
await cp("dist", fixtureDir, { recursive: true });
await build({
  entryPoints: ["panel.mjs"], outfile: join(fixtureDir, "panel.js"),
  bundle: true, format: "esm", platform: "browser",
  plugins: [{ name:"telegram-fixture", setup(tool) {
    tool.onResolve({filter:/^@mtcute\/web$/}, () => ({ path:"telegram", namespace:"fixture" }));
    tool.onLoad({filter:/.*/, namespace:"fixture"}, () => ({ contents:`
      export class MemoryStorage {}
      export class BaseTelegramClient {}
      const from={id:-10041, title:"Origem de teste",chatType:"channel",isMember:true,isForum:true,inputPeer:41};
      const to={id:-10042,title:"Destino de teste",chatType:"group",isMember:true,inputPeer:42};
      const originals=new Map();
      const messages=[];
      function msg(id, text="Oferta") {
        return { id, text, date:new Date(), canBeForwarded:true, raw:{_:"message", message:text,
          entities:[{_:"messageEntityTextUrl",offset:0,length:6,url:"https://antes.test"}],
          replyTo:{forumTopic:true,replyToTopId:42},
          media:{_:"messageMediaDocument",document:{_:"document",id:11}}
        }, media:{type:"document",fileName:"midia.txt",fileSize:3,inputMedia:{_:"inputMediaDocument"}}};
      }
      messages.push(msg(1));
      originals.set(1,messages[0]);
      const outside = msg(50);
      outside.raw.replyTo.replyToTopId=43;
      messages.push(outside);
      originals.set(50,outside);
      globalThis.fixtureCalls = [];
      globalThis.fixtureAllowEdit = () => { from.adminRights = {editMessages:true}; };
      globalThis.fixtureTabUrl = "https://web.telegram.org/a/#-10041_42";
      chrome.tabs.query = async () => [{url:fixtureTabUrl}];
      globalThis.fixturePost = () => { const value=msg(51); messages.push(value); originals.set(51,value); };
      globalThis.fetch = async (url) => {
        if (url !== "https://mausehot.vercel.app/api/telegram-license") throw Error("Unexpected destination");
        return {ok:true,json:async()=>({ok:true})};
      };
      export class TelegramClient {
        async sendCode() { return {phoneCodeHash:"code-fixture"}; }
        async signIn({phoneCode}) { if (phoneCode !== "12345") throw Error("PHONE_CODE_INVALID"); return {id:81}; }
        async *iterDialogs() { yield {peer:from}; yield {peer:to}; }
        async getChat(peer) { return peer===41?from:to; }
        async getHistory(_peer,{limit}) { return [...messages].sort((a,b)=>b.id-a.id).slice(0,limit); }
        async *iterForumTopics() { yield {id:42,title:"Tópico de teste"}; }
        async getForumTopicsById(_peer,id) { return [{id}]; }
        async *iterHistory(_peer,{minId}) {
          fixtureCalls.push(["history"]);
          for (const message of messages.filter((m)=>m.id > minId)) {
            if (globalThis.blockAnalysis) await new Promise(resolve => { globalThis.releaseAnalysis = resolve; });
            yield message;
          }
        }
        async getMessages(_peer,ids) { return ids.map((id)=>originals.get(id)??null); }
        async forwardMessagesById(request) { fixtureCalls.push(["forward",request]); return [{id:25}]; }
        async editMessage({message,text}) {
          fixtureCalls.push(["edit",text.entities[0].url]);
          const current=originals.get(message);
          originals.set(message,{...current,raw:{...current.raw,message:text.text,entities:text.entities}});
        }
        async sendMedia(_peer,_media,{caption}) {
          fixtureCalls.push(["automation",caption.entities[0].url]);
          originals.set(26,{...msg(26),raw:{...msg(26).raw,entities:caption.entities}});
          return {id:26};
        }
        async *downloadAsIterable() { fixtureCalls.push(["download"]); yield new Uint8Array([1,2,3]); }
        async destroy() {}
        async logOut() {}
      }
    ` }));
  }}],
});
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
const status = 'document.querySelector("#operation-status").textContent';
const click = (selector) => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
function select(id, value) {
  return evaluate(`(() => {const element=document.getElementById(${JSON.stringify(id)});
    element.value=${JSON.stringify(value)}; element.dispatchEvent(new Event("change"));
  })()`);
}
try {
  await open(resolve("dist"));
  await send("Emulation.setDeviceMetricsOverride", { width:320, height:800, deviceScaleFactor:1, mobile:false }, sessionId);
  await wait('!!document.querySelector("#connection")');
  await wait(`(() => { document.querySelector("#connection").dispatchEvent(new Event("submit",{cancelable:true}));
    return document.querySelector("#status").textContent.includes("API ID") })()`);
  await wait('document.querySelector(".brand-mark").naturalWidth === 64');
  assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"),true);
  assert.equal(await evaluate('chrome.runtime.getManifest().side_panel.default_path'),"index.html");
  assert.equal(await evaluate('document.querySelector(".telegram-web").href'),"https://web.telegram.org/");
  assert.equal(await evaluate('document.querySelector(".connection-heading .portal-button").href'), "https://my.telegram.org/apps");
  assert.equal(await evaluate('document.querySelectorAll(".connection-guide li").length'), 3);
  assert.equal(await evaluate('Boolean(chrome.runtime.getManifest().content_scripts)'),false);
  console.log("PASS extensão original carregada com a marca, o portal oficial e o tutorial");
  await open(fixtureDir);
  await send("Emulation.setDeviceMetricsOverride", { width:320, height:920, deviceScaleFactor:1, mobile:false }, sessionId);
  await wait('!!globalThis.fixtureCalls');
  await click("#open-download");
  await evaluate(`(() => {
    const form=document.querySelector("#connection");
    form.elements.license.value="mfy_tg_"+"a".repeat(43);
    form.elements.apiId.value="123";
    form.elements.apiHash.value="a".repeat(32);
    form.elements.phone.value="+5511999999999";
    form.requestSubmit();
  })()`);
  await wait('!document.querySelector("#login-code").hidden');
  await evaluate(`(() => {
    const form=document.querySelector("#login-code");
    form.elements.code.value="12345";
    form.requestSubmit();
  })()`);
  await wait('!document.querySelector("#workspace").hidden');
  assert.equal(await evaluate('document.querySelectorAll("[data-operation]").length'),4);
  assert.equal(await evaluate('!!document.querySelector("#dialogs")'),false);
  assert.equal(await evaluate('document.querySelector("#operation-form").hidden'),false);
  if (process.env.TELEGRAM_UI_SNAPSHOT) {
    const { data } = await send("Page.captureScreenshot", { format:"png" }, sessionId);
    await writeFile(process.env.TELEGRAM_UI_SNAPSHOT, Buffer.from(data, "base64"));
  }
  await wait('document.querySelector("#download-origin").textContent.includes("Origem de teste · Tópico 42")');
  assert.equal(await evaluate('document.querySelector("#source-fields").hidden'),true);
  assert.equal(await evaluate('document.querySelector("#execute").textContent'),"Iniciar download");
  assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"),true);
  await evaluate(`(() => {
    window.showDirectoryPicker=async()=>{
      if (globalThis.changeDuringPicker) fixtureTabUrl = "https://web.telegram.org/a/#-10041_43";
      return navigator.storage.getDirectory();
    };
  })()`);
  assert.equal(await evaluate('document.querySelector("#execute").disabled'),true);
  await evaluate("globalThis.blockAnalysis=true");
  await click("#preview");
  await wait("typeof globalThis.releaseAnalysis === 'function'");
  assert.equal(await evaluate('document.querySelector("#execute").disabled'),true);
  assert.equal(await evaluate('fixtureCalls.some(([kind])=>kind==="download")'),false);
  await click("#pause");
  await evaluate("globalThis.blockAnalysis=false; globalThis.releaseAnalysis()");
  await wait(status+'.includes("Operação pausada")');
  await wait('!document.querySelector("#preview").disabled');
  assert.equal(await evaluate('document.querySelector("#execute").disabled'),true);
  await click("#preview");
  await wait('!document.querySelector("#execute").disabled');
  assert.equal(await evaluate('document.querySelector("#operation-preview").textContent.includes("Documentos: 1")'),true);
  assert.equal(await evaluate('fixtureCalls.some(([kind])=>kind==="download")'),false);
  await evaluate("globalThis.changeDuringPicker=true");
  await click("#execute"); await wait(status+'.includes("A conversa aberta mudou")');
  assert.equal(await evaluate('fixtureCalls.some(([kind])=>kind==="download")'),false);
  await evaluate('globalThis.changeDuringPicker=false; fixtureTabUrl="https://web.telegram.org/a/#-10041_42"');
  await click("#back-to-actions");
  await click('[data-operation="download"]');
  await wait('!document.querySelector("#preview").disabled');
  await click("#preview");
  await wait('!document.querySelector("#execute").disabled');
  await click("#all-media");
  assert.equal(await evaluate('document.querySelector("#execute").disabled'),true);
  await click('[name="media-type"][value="video"]');
  assert.equal(await evaluate('document.querySelector("#execute").disabled'),true);
  await click('[name="media-type"][value="document"]');
  await click("#execute"); await wait(status+'.includes("1 salvos")');
  const stored = await send("Runtime.evaluate", {
    expression:`(async () => {
      const root = await navigator.storage.getDirectory();
      const group = await root.getDirectoryHandle("Telegram Sync -10041");
      const folder = await group.getDirectoryHandle("document");
      const file = await (await folder.getFileHandle("1-midia.txt")).getFile();
      return [...new Uint8Array(await file.arrayBuffer())];
    })()`, awaitPromise:true, returnByValue:true,
  }, sessionId);
  assert.deepEqual(stored.result.value,[1,2,3]);
  await click("#execute"); await wait(status+'.includes("1 já existentes")');
  await evaluate('fixtureTabUrl="https://web.telegram.org/a/#link-sem-identificador"');
  await click("#back-to-actions");
  await click('[data-operation="download"]');
  await wait('!document.querySelector("#manual-download").hidden');
  await select("manual-download-source","-10041");
  await wait('document.querySelector("#manual-download-topic").options.length >= 2');
  await select("manual-download-topic","42");
  await click("#preview");
  await wait('!document.querySelector("#execute").disabled');
  await click("#execute");
  await wait(status+'.includes("1 já existentes")');
  assert.equal(await evaluate('fixtureCalls.filter(([kind])=>kind==="download").length'),1);
  await click("#back-to-actions");
  await click('[data-operation="forward"]');
  assert.equal(await evaluate('document.querySelector("#source-fields").hidden'),false);
  await select("source","-10041");
  await wait('document.querySelector("#source-topic").options.length===2');
  await select("source-topic","42");
  await evaluate('document.querySelector("#limit").value="1"');
  await select("destination","-10042");
  await click("#hide-author");
  await click("#preview"); await wait('!document.querySelector("#execute").disabled'); await click("#execute");
  await wait(status+'.includes("1 publicações confirmadas")');
  assert.equal(await evaluate('fixtureCalls.find(([kind])=>kind==="forward")[1].noAuthor'),true);
  await evaluate("fixtureAllowEdit()");
  await click("#back-to-actions");
  await click('[data-operation="edit"]');
  assert.equal(await evaluate('document.querySelector("#destination-fields").hidden'),true);
  await select("link-target","https://depois.test");
  await click("#preview"); await wait('!document.querySelector("#execute").disabled'); await click("#execute");
  await wait(status+'.includes("1 confirmadas")');
  assert.equal(await evaluate('fixtureCalls.find(([kind])=>kind==="edit")[1]'),"https://depois.test");
  await click("#back-to-actions");
  await click('[data-operation="automation"]');
  await select("link-original","https://antes.test");
  await click("#preview"); await wait('!document.querySelector("#execute").disabled'); await click("#execute");
  await wait(status+'.includes("Automação ativa")');
  await evaluate("fixturePost()");
  await wait('fixtureCalls.some(([kind])=>kind==="automation")');
  assert.equal(await evaluate('fixtureCalls.find(([kind])=>kind==="automation")[1]'),"https://depois.test");
  await click("#pause");
  await wait(status+'.includes("Automação pausada")');
  console.log("PASS análise obrigatória e cancelável, isolamento de tópico, gravação de bytes, retomada e operações avançadas");
} finally {
  const finished = once(chrome, "exit");
  await send("Browser.close").catch(() => chrome.kill());
  await finished;
  await rm(temp, {recursive:true,force:true,maxRetries:5});
}
