import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm, cp, writeFile, mkdir, readdir, readFile } from "node:fs/promises";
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
        async *iterHistory(_peer,{minId}) { yield* messages.filter((m)=>m.id > minId); }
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
let capture;
chrome.stdio[4].on("data", (chunk) => {
  buffer += chunk.toString();
  let end;
  while ((end = buffer.indexOf("\0")) >= 0) {
    const packet = JSON.parse(buffer.slice(0, end));
    buffer = buffer.slice(end + 1);
    pending.get(packet.id)?.(packet);
    if (packet.method === "Fetch.requestPaused") void capture?.(packet);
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
  console.log("PASS extensão original carregada com a marca, o portal oficial e o tutorial");
  const downloadFolder = join(temp, "web-downloads");
  await mkdir(downloadFolder);
  await send("Browser.setDownloadBehavior",{behavior:"allow",downloadPath:downloadFolder});
  const { targetId: webTarget } = await send("Target.createTarget", { url: "about:blank", background:true });
  const { sessionId: webSession } = await send("Target.attachToTarget", { targetId:webTarget, flatten:true });
  const webFixture = `<!doctype html><title>Conversa de teste</title>
    <style>.MessageList{height:200px;overflow:auto}.Message{height:110px}</style>
    <main class="MessageList">
      <article class="Message" data-message-id="41"><div class="File">Arquivo</div></article>
      <article class="Message" data-message-id="42"><div class="File">Protegido</div></article>
    </main>
    <script>
      document.querySelector(".MessageList").addEventListener("scroll", () => {
        if(document.querySelector('[data-message-id="40"]'))return;
        const older=document.createElement("article");
        older.className="Message"; older.dataset.messageId="40";
        history.replaceState(null, "", "#-10099_42_thread?message=40");
        const file=document.createElement("div"); file.className="media-video"; older.append(file);
        document.querySelector("main").prepend(older);
      });
      document.addEventListener("keydown",(event)=> {
        if(event.key==="Escape")document.querySelector(".MessageContextMenu")?.remove();
      });
      document.addEventListener("contextmenu", (event)=>{
        event.preventDefault();
        const id=event.target.closest(".Message")?.dataset.messageId;
        if(!id)return;
        const menu=document.createElement("div"); menu.className="MessageContextMenu";
        const button=document.createElement("button"); button.className="MenuItem";
        button.innerHTML=id==="42" ? 'Encaminhar' : '<i class="icon-download"></i>Baixar';
        button.addEventListener("click",()=>{
          const url=URL.createObjectURL(new Blob(["mídia de teste "+id]));
          const anchor=document.createElement("a"); anchor.href=url; anchor.download="web-"+id+".txt";
          anchor.click(); menu.remove(); setTimeout(()=>URL.revokeObjectURL(url),1000);
        });
        menu.append(button); document.body.append(menu);
      });
    </script>`;
  capture = ({ params, sessionId: owner }) => send("Fetch.fulfillRequest", {
    requestId:params.requestId, responseCode:200,
    responseHeaders:[{name:"Content-Type",value:"text/html; charset=utf-8"}],
    body:Buffer.from(webFixture).toString("base64"),
  }, owner);
  await send("Fetch.enable", {patterns:[{urlPattern:"https://web.telegram.org/*"}]}, webSession);
  await send("Page.navigate", {url:"https://web.telegram.org/a/#-10099_42"}, webSession);
  await wait('!document.querySelector("#advanced").open && document.querySelector("#web-start").disabled');
  const target = await send("Runtime.evaluate", {
    expression:`(async()=> (await chrome.tabs.query({url:"https://web.telegram.org/*"}))[0].id)()`,
    awaitPromise:true, returnByValue:true,
  }, sessionId);
  assert.equal(typeof target.result.value,"number");
  await evaluate(`chrome.tabs.query=async()=>[{id:${target.result.value},url:"https://web.telegram.org/a/#-10099_42"}]`);
  for(let i=0;i<20;i++) {
    const state=await send("Runtime.evaluate", {
      expression:`chrome.tabs.sendMessage(${target.result.value},{channel:"mousefy-telegram-web-download",action:"status"}).catch(()=>null)`,
      awaitPromise:true, returnByValue:true,
    }, sessionId);
    if(state.result.value?.available)break;
    if(i===19)throw Error("Script da conversa não encontrado");
    await delay(150);
  }
  await click("#web-analyze");
  await wait('!document.querySelector("#web-start").disabled');
  assert.equal(await evaluate('document.querySelector("#web-inventory").textContent.includes("Vídeos: 1")'),true);
  assert.equal(await evaluate('document.querySelector("#web-inventory").textContent.includes("Documentos: 2")'),true);
  assert.deepEqual(await readdir(downloadFolder),[]);
  const setTopic = (hash) => send("Runtime.evaluate", {
    expression: 'history.replaceState(null, "", ' + JSON.stringify(hash) + ')',
  }, webSession);
  await setTopic("#-10099_43");
  await wait('document.querySelector("#web-start").disabled && document.querySelector("#web-download-status").textContent.includes("tópico mudou")');
  assert.deepEqual(await readdir(downloadFolder),[]);
  await setTopic("#-10099_42_thread?message=40");
  await wait('!document.querySelector("#web-start").disabled');
  await click("#web-start");
  await wait('document.querySelector("#web-download-status").textContent.includes("2 downloads enviados")');
  for(let i=0;i<20;i++) {
    if((await readdir(downloadFolder)).filter((file)=>file.endsWith(".txt")).length===2)break;
    await delay(150);
  }
  assert.deepEqual((await readdir(downloadFolder)).filter((file) => file.startsWith("web-")).sort(),
    ["web-40.txt","web-41.txt"]);
  await wait('document.querySelector("#web-stop").hidden && document.querySelector("#web-download-status").textContent.includes("1 sem opção de baixar")');
  assert.equal(await readFile(join(downloadFolder,"web-40.txt"),"utf8"),"mídia de teste 40");
  console.log("PASS análise por tipo antes do download, âncora preservada, troca de tópico bloqueada e arquivos salvos pelo menu nativo");
  await open(fixtureDir);
  await send("Emulation.setDeviceMetricsOverride", { width:320, height:920, deviceScaleFactor:1, mobile:false }, sessionId);
  await wait('!!globalThis.fixtureCalls');
  await click("#advanced > summary");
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
  assert.equal(await evaluate('document.querySelector("#operation-form").hidden'),true);
  if (process.env.TELEGRAM_UI_SNAPSHOT) {
    const { data } = await send("Page.captureScreenshot", { format:"png" }, sessionId);
    await writeFile(process.env.TELEGRAM_UI_SNAPSHOT, Buffer.from(data, "base64"));
  }
  await click('[data-operation="download"]');
  await wait('document.querySelector("#download-origin").textContent.includes("Origem de teste · Tópico 42")');
  assert.equal(await evaluate('document.querySelector("#source-fields").hidden'),true);
  assert.equal(await evaluate('document.querySelector("#execute").textContent'),"Download");
  assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"),true);
  await evaluate(`(() => {
    window.showDirectoryPicker=async()=>{
      if (globalThis.changeDuringPicker) fixtureTabUrl = "https://web.telegram.org/a/#-10041_43";
      return navigator.storage.getDirectory();
    };
  })()`);
  await evaluate("globalThis.changeDuringPicker=true");
  await click("#execute"); await wait(status+'.includes("A conversa aberta mudou")');
  assert.equal(await evaluate('fixtureCalls.some(([kind])=>kind==="download")'),false);
  await evaluate('globalThis.changeDuringPicker=false; fixtureTabUrl="https://web.telegram.org/a/#-10041_42"');
  await click("#back-to-actions");
  await click('[data-operation="download"]');
  await wait('document.querySelector("#download-origin").textContent.includes("Origem de teste · Tópico 42")');
  await click("#all-media");
  assert.equal(await evaluate('document.querySelector("#execute").disabled'),true);
  await click('[name="media-type"][value="video"]');
  await click("#execute"); await wait(status+'.includes("0 salvos")');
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
  assert.equal(await evaluate('document.querySelector("#execute").disabled'),false);
  await click("#execute");
  await wait(status+'.includes("1 salvos") && '+status+'.includes("1 já existentes")');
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
  console.log("PASS tópico aberto, troca de tópico bloqueada, seleção manual, gravação real no Chrome e regressões de operações");
} finally {
  const finished = once(chrome, "exit");
  await send("Browser.close").catch(() => chrome.kill());
  await finished;
  await rm(temp, {recursive:true,force:true,maxRetries:5});
}
