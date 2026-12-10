import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildMousefyConnectBatch, readMousefyConnectReceipt } from "../../src/lib/mousefy-connect-export.ts";
import { parseBatch } from "./core.mjs";
const require=createRequire(join(process.env.USERPROFILE,"MousefyConnect-test-tools","package.json"));
const {chromium}=require("playwright");
const now=Date.now();
function exported(workspace, account, count){
 const rows=Array.from({length:count},(_,n)=>({
   id:"story-"+n,workspace_id:workspace,instagram_account_id:account.id,filename:"neutral-"+n+(n%2?".mp4":".jpg"),
   scheduled_at:new Date(now+(n+2)*3600000).toISOString(),state:"pending",audience:"story",
   link_url:"https://example.com/"+n,link_title:"Neutral "+n,sticker_x:50,sticker_y:75,stickers:null,
   storage_path:"private/test",access_token:"not-exported",
 }));
 return buildMousefyConnectBatch(workspace,account,rows,now);
}
const a=exported("scope-one",{id:"account-one",username:"profile_one"},4);
const b=exported("scope-two",{id:"account-two",username:"profile_two"},2);
assert.equal(parseBatch(JSON.stringify(a),now).items.length,4);
assert.equal(parseBatch(JSON.stringify(b),now).items.length,2);
const dir=await mkdtemp(join(tmpdir(),"mousefy-connect-contract-"));
let context;
try{
 context=await chromium.launchPersistentContext(dir,{channel:"chromium",headless:true,timezoneId:"America/Bahia",args:["--disable-extensions-except="+process.cwd(),"--load-extension="+process.cwd()]});
 const worker=context.serviceWorkers()[0]||await context.waitForEvent("serviceworker",{timeout:10000});
 const page=await context.newPage();
 const errors=[];page.on("pageerror",error=>errors.push(error.message));
 await page.goto("chrome-extension://"+new URL(worker.url()).hostname+"/panel.html");
 const importBatch=async batch=>{
   await page.locator("#file").setInputFiles({name:"mousefy-connect-stories.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(batch))});
   await page.waitForFunction(()=>document.querySelector("#json").value.length>0);
   await page.locator("#load").click();
   await page.getByText("Lote importado. Nenhum Story foi enviado.").waitFor();
 };
 await importBatch(a);
 assert.equal(await page.locator("#scope").textContent(),"@profile_one · Operação scope-one · 0/4 registrados");
 assert.equal(await page.locator("#items option").count(),4);
 for(const item of a.items){
   await page.locator("#items").selectOption(item.id);
   const expected=new Intl.DateTimeFormat("pt-BR",{dateStyle:"short",timeStyle:"short",timeZone:"America/Bahia"}).format(new Date(item.scheduledAt));
   const details=await page.locator("#details dd").allTextContents();
   assert.deepEqual(details,[item.mediaName,expected,"America/Bahia",item.link,item.title,"50% horizontal / 75% vertical"]);
 }
 await page.locator("#items").selectOption(a.items[0].id);
 await page.locator("#confirmuser").fill("profile_two");
 await page.locator("#checkscheduled").check();
 await page.locator("#scheduled").click();
 await page.getByText("Confirme o @ exato da conta.").waitFor();
 await page.locator("#confirmuser").fill("profile_one");
 await page.locator("#scheduled").click();
 await page.getByText("Agendamento informado pelo operador.").waitFor();
 assert.equal(await page.locator("#scheduled").isDisabled(),true);
 const receiptDownload = page.waitForEvent("download");
 await page.getByRole("button", { name: "Exportar confirmação para Mousefy" }).click();
 const receipt = await readFile(await (await receiptDownload).path(), "utf8");
 const original = a.items[0];
 const agenda = [{
   id: original.id, workspace_id: a.workspaceId, instagram_account_id: a.accountId,
   filename: original.mediaName, scheduled_at: original.scheduledAt, state: "pending",
   audience: "story", link_url: original.link, link_title: original.title,
   sticker_x: original.x, sticker_y: original.y, stickers: null,
 }];
 assert.deepEqual(readMousefyConnectReceipt(receipt, a.workspaceId,
   { id: a.accountId, username: a.username }, agenda), { [original.id]: "scheduled-reported" });
 assert.throws(() => readMousefyConnectReceipt(receipt, b.workspaceId,
   { id: b.accountId, username: b.username }, agenda));
 await page.locator("#items").selectOption(a.items[1].id);
 assert.equal(await page.locator("#scheduled").isEnabled(),true);
 await page.locator("#checkscheduled").check();
 page.once("dialog",dialog=>dialog.accept());
 await page.locator("#clear").click();
 await page.getByText("Sessão limpa. Nenhuma alteração na Meta.").waitFor();
 await importBatch(b);
 assert.equal(await page.locator("#scope").textContent(),"@profile_two · Operação scope-two · 0/2 registrados");
 assert.equal(await page.locator("#confirmuser").inputValue(),"");
 assert.equal(await page.locator("#checkscheduled").isChecked(),false,"new batch must never inherit confirmation");
 assert.deepEqual(errors,[]);
 console.log("PASS Automatic Post to real extension: mixed-media metadata, timezone, links, scope and explicit confirmation. No Meta publication.");
}finally{await context?.close();await rm(dir,{recursive:true,force:true}).catch(()=>{});}
