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
