import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fastLane} from '../src/lib/manychat-fast.server.ts';
test("clique avança antes da consulta lenta e os envios não se sobrepõem",async()=>{
 let unblock,active=0,drains=0;
 const slow=new Promise(r=>unblock=r);
 const job=fastLane([async()=>slow,async()=>1,async()=>1],async()=>{
  assert.equal(active++,0);
  await new Promise(r=>setTimeout(r,3));active--; drains++;
 });
 await new Promise(r=>setTimeout(r,50));
 assert.equal(drains,2);
 unblock(0);
 assert.deepEqual((await job).map(r=>r.value),[0,1,1]);
});
test("falha de consulta não interrompe outra origem",async()=>{
 let n=0;
 const rows=await fastLane([async()=>{throw Error("API")},async()=>1],async()=>{n++});
 assert.equal(n,1);assert.equal(rows[0].status,"rejected");
});
test("falha na confirmação do envio não dispara nova tentativa",async()=>{
 let n=0;
 await assert.rejects(fastLane([async()=>1,async()=>1],async()=>{n++;throw Error("db")}),/db/);
 assert.equal(n,1);
});
