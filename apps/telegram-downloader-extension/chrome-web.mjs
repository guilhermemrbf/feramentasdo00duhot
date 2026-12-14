import assert from "node:assert/strict";
import { build } from "esbuild";
import { Uint8ArrayReader, Uint8ArrayWriter, ZipReader } from "@zip.js/zip.js";

export async function verifyPilot(wait, evaluate, run) {
  await wait('document.querySelector("#count")?.textContent === "Abra o Telegram News"');
  assert.equal(await evaluate("chrome.runtime.getManifest().host_permissions"), undefined);
  assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"),true);
  // Bundle fixtures only into this ephemeral test, never into the panel.
  const {outputFiles} = await build({
    stdin:{resolveDir:process.cwd(), contents:`
      import {readHistory} from "./web.mjs";
      import {saveBatch} from "./archive.mjs";
      import {inspectView} from "./web/inspect.mjs";
      export async function test() {
        const root=document.createElement("div");
        root.innerHTML='<div id="MiddleColumn"><div data-message-id="1" class="is-protected"></div></div><div class="bubbles-inner"><div class="bubble" data-mid="2" data-peer-id="-10"></div></div>';
        const item={topic:1,permission:"allowed",kind:"photo",size:4,name:"foto.jpg"};
        const source={
          current:async()=>({account:"2",tab:1,peer:"-10",topic:1}),
          page:async cursor=>cursor?{items:[{...item,id:1}],end:true}:{latest:2,items:[{...item,id:2}],next:"1",end:false},
          open:async item=>({permission:"allowed",stream:new Blob(["ABC"+item.id]).stream()}),
        };
        const dir=await navigator.storage.getDirectory();
        const file=await dir.getFileHandle("teste.zip",{create:true});
        await saveBatch(file,await readHistory(source),source,new AbortController().signal);
        return {a:inspectView("a",null,root),k:inspectView("k",null,root),bytes:[...new Uint8Array(await (await file.getFile()).arrayBuffer())]};
      }`},
    write:false,bundle:true,format:"iife",globalName:"pilot",target:"chrome120",
  });
  const response = await run(outputFiles[0].text+"\npilot.test()");
  if (response.exceptionDetails) throw Error(response.exceptionDetails.exception.description);
  const {a,k,bytes} = response.result.value;
  assert.deepEqual(a,{rendered:1,restricted:1});
  assert.deepEqual(k,{rendered:1,restricted:0});
  const reader=new ZipReader(new Uint8ArrayReader(new Uint8Array(bytes)));
  const entries=await reader.getEntries();
  assert.equal(entries.length,2);
  for (const [i, entry] of entries.entries()) {
    assert.equal(entry.filename,"Fotos/"+(i+1)+"-0-foto.jpg");
    assert.deepEqual(Buffer.from(await entry.getData(new Uint8ArrayWriter(),{checkSignature:true})),Buffer.from("ABC"+(i+1)));
  }
  await reader.close();
  console.log("PASS Chrome isolado, painel de diagnóstico, DOM simulado A/K, ZIP local extraído e bytes conferidos");
}
