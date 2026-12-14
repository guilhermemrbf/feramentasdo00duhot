import test from "node:test";
import assert from "node:assert/strict";
import { readHistory, clientFor } from "./web.mjs";

const origin = { account: "1", peer: "-100123", topic: 1, tab: 7 };
const photo = { id: 9, topic: 1, permission: "allowed", kind: "photo", name: "../a.jpg", size: 4 };
const source = (items, extra={}) => ({
  current: async () => origin,
  page: async () => ({ items, end:true, latest:9 }),
  ...extra,
});

test("Only Telegram WebA and WebK on HTTPS", () => {
  for (const k of ["k","a"]) assert.equal(clientFor("https://web.telegram.org/"+k+"/#-1002"),k);
  for (const url of ["http://web.telegram.org/k/", "https://web.telegram.org.evil/a/", "https://web.telegram.org/a/embed", "about:blank"]) assert.equal(clientFor(url),null);
});

test("Historical pages overlap, preserve album positions and exclude later arrivals", async () => {
  const result = await readHistory(source([], {page: async cursor => cursor == null
    ? {items:[photo,{...photo,part:1}],latest:9,next:"older",end:false}
    : {items:[photo,{...photo,id:10},{...photo,id:3}],latest:9,end:true}}));
  assert.deepEqual(result.files.map(f=>f.id),[3,9,9]);
  assert.equal(new Set(result.files.map(f=>f.entry)).size,3);
  assert.ok(result.files.every(f=>/^Fotos\/[^/]+$/.test(f.entry)));
});

test("Separate General from other topics and count restricted items once",async()=>{
  const blocked={...photo,id:5,permission:"protected"};
  const result=await readHistory(source([photo,blocked,blocked,{...photo,id:2,topic:23}]));
  assert.equal(result.files.length,1);
  assert.equal(result.excluded,1);
  const all=await readHistory(source([photo,{...photo,id:2,topic:23}],{current:async()=>({...origin,topic:null})}));
  assert.equal(all.files.length,2);
});

test("Unknown permission, topic, account or incomplete pagination cannot become success",async()=>{
  for (const invalid of [{permission:null},{topic:undefined},{id:NaN}])
    await assert.rejects(readHistory(source([{...photo,...invalid}])));
  await assert.rejects(readHistory(source([photo],{current:async()=>({...origin,account:null})})));
  for (const next of [undefined,"stuck"])
    await assert.rejects(readHistory(source([],{page:async()=>({items:[photo],latest:9,next,end:false})})));
});

test("Changing origin while awaiting a page invalidates the whole batch",async()=>{
  for(const change of [{peer:"-10043"},{account:"9"},{topic:12},{tab:4}]){
    let active=origin;
    await assert.rejects(readHistory(source([],{current:async()=>active,page:async()=>{
      active={...origin,...change};return {latest:9,items:[photo],end:true};
    }})));
  }
});

import { ZipReader, Uint8ArrayReader, Uint8ArrayWriter } from "@zip.js/zip.js";
import { saveBatch } from "./archive.mjs";

function memory() {
  const chunks=[];
  const state={committed:false,aborted:false};
  const file={getFile:async()=>new Blob(chunks),createWritable:async()=>new WritableStream({
    write(bytes){chunks.push(bytes.slice())},
    close(){state.committed=true},
    abort(){state.aborted=true},
  })};
  return {file,state,bytes:()=>Buffer.concat(chunks)};
}

test("Round trip ZIP with repeated names, original bytes and transient retry",async()=>{
  const target=memory();
  let tries=0;
  const s=source([photo,{...photo,id:4}],{open:async item=>{
    if (!tries++) throw Object.assign(new Error("offline"),{transient:true});
    return {permission:"allowed",stream:new Blob([item.id===4?"zero":"test"]).stream()};
  }});
  const batch=await readHistory(s);
  await saveBatch(target.file,batch,s,new AbortController().signal);
  assert.equal(target.state.committed,true);
  const reader=new ZipReader(new Uint8ArrayReader(target.bytes()));
  const entries=await reader.getEntries();
  assert.deepEqual(entries.map(x=>x.filename),batch.files.map(x=>x.entry));
  for(const [i,e] of entries.entries())assert.equal(Buffer.from(await e.getData(new Uint8ArrayWriter(),{checkSignature:true})).toString(),["zero","test"][i]);
  await reader.close();
});

for(const mode of ["short","long","cancel","protected","changed","network","disk"]){
  test("Reject partial ZIP on "+mode,async()=>{
    const target=memory(),controller=new AbortController();
    if(mode==="disk")target.file.createWritable=async()=>new WritableStream({write(){throw Error("full")}});
    let current=origin;
    const s=source([photo],{current:async()=>current,open:async()=>{
      if(mode==="network")throw Error("offline");
      return {permission:mode==="protected"?"protected":"allowed",stream:new ReadableStream({
        pull(c){
          if(mode==="cancel")controller.abort();
          if(mode==="changed")current={...origin,topic:4};
          c.enqueue(new Uint8Array(mode==="short"?2:mode==="long"?5:4));c.close();
        }
      })};
    }});
    await assert.rejects(saveBatch(target.file,await readHistory(s),s,controller.signal));
    assert.equal(target.state.committed,false);
    if(mode!=="disk")assert.equal(target.state.aborted,true);
  });
}

import { inspectView } from "./web/inspect.mjs";
test("Probe reports only rendered message counts and cannot approve downloads",()=>{
  for(const client of ["a","k"]){
    const attr=client==="a"?"messageId":"mid";
    const doc={querySelectorAll:()=>[1,1,2].map(n=>({dataset:{[attr]:String(n)},closest:()=>null}))};
    const report=inspectView(client,null,doc);
    assert.deepEqual(report,{rendered:2,restricted:0});
  }
});

test("Missing identity and incomplete snapshot metadata must stop before writing",async()=>{
  for (const invalid of [{account:1},{peer:-123}])
    await assert.rejects(readHistory(source([photo],{current:async()=>({...origin,...invalid})})));
  await assert.rejects(readHistory(source([photo],{page:async()=>({latest:0,items:[photo],end:true})})));
});

test("Large generated stream survives extraction with identical SHA-256",async()=>{
  const {createHash}=await import("node:crypto");
  const target=memory(), input=createHash("sha256");
  let index=0;
  const s=source([{...photo,size:256*65536}],{open:async()=>({
    permission:"allowed",stream:new ReadableStream({pull(c){
      const chunk=new Uint8Array(65536).fill(index++);
      input.update(chunk);
      c.enqueue(chunk);
      if(index===256)c.close();
    }}),
  })});
  await saveBatch(target.file,await readHistory(s),s,new AbortController().signal);
  const reader=new ZipReader(new Uint8ArrayReader(target.bytes()));
  const [entry]=await reader.getEntries();
  const output=await entry.getData(new Uint8ArrayWriter(),{checkSignature:true});
  assert.equal(createHash("sha256").update(output).digest("hex"),input.digest("hex"));
  await reader.close();
});

import { pilotClient } from "./web.mjs";
test("Diagnostic only runs on the two public Telegram News routes",()=>{
  assert.equal(pilotClient("https://web.telegram.org/k/#@telegram"),"k");
  assert.equal(pilotClient("https://web.telegram.org/a/#-1001005640892"),"a");
  for (const route of ["k/#@other","a/#123","a/#-1001005640892?thread=1","k/foo/#@telegram","k/?query=1#@telegram"])
    assert.equal(pilotClient("https://web.telegram.org/"+route),null);
});

import { verifyBatch } from "./archive.mjs";
test("Verify saved ZIP against index, including truncation, CRC and missing files",async()=>{
  const target=memory();
  const s=source([photo],{open:async()=>({permission:"allowed",stream:new Blob(["test"]).stream()})});
  const batch=await readHistory(s),signal=new AbortController().signal;
  await saveBatch(target.file,batch,s,signal);
  const original=target.bytes();
  const verify=(bytes,expected=batch)=>verifyBatch(new Blob([bytes]),expected,signal);
  assert.equal(await verify(original),1);
  await assert.rejects(verify(original.subarray(0,original.length-30)));
  const corrupt=Buffer.from(original);
  const offset=corrupt.indexOf("test");
  assert.ok(offset>0);
  corrupt[offset]^=1;
  await assert.rejects(verify(corrupt));
  await assert.rejects(verify(original,{files:[...batch.files,...batch.files]}));
  await assert.rejects(verify(original,{files:[{...batch.files[0],entry:"Fotos/outro.jpg"}]}));
});

test("Never report a successful save if disk readback is corrupt",async()=>{
  const target=memory();
  target.file.getFile=async()=>new Blob(["corrupt"]);
  const s=source([photo],{open:async()=>({permission:"allowed",stream:new Blob(["test"]).stream()})});
  await assert.rejects(saveBatch(target.file,await readHistory(s),s,new AbortController().signal));
});
