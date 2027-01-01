import {test} from "node:test";
import assert from "node:assert/strict";
import {socialPages} from "../src/lib/social-pages.ts";
test("biblioteca e fila carregam várias páginas sem perder o último arquivo",async()=>{
  for(const size of [0,99,100,1000,2001]){
    const files=Array.from({length:size},(_,i)=>i);
    assert.deepEqual(await socialPages(async(a,b)=>({data:files.slice(a,b+1),error:null})),files);
  }
  await assert.rejects(socialPages(async start=>start?{error:true}:{data:Array(1000)}));
});
