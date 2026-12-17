import {test} from "node:test"
import assert from "node:assert/strict"
import {eligible} from "../src/lib/manychat-cloud-trial.server.ts"
test("MUSE aceita perfis distintos sem lista, ignora comentários antigos, repetidos e de outras palavras",()=>{
const now=new Date().toISOString(), start=new Date(Date.now()-10000).toISOString()
const data=Array.from({length:1000},(_,i)=>({from:{id:String(i+1)},id:String(i+1001),timestamp:now,text:" Muse "}))
const more=[{...data[0],id:"5000"},{...data[0],from:{id:"2001"},text:"MUSE teste"},{...data[0],from:undefined},{...data[0],from:{id:"2002"},timestamp:start},{...data[0],from:{id:"17841426967743608"}}]
const result=eligible({data:[...data,...more]},start)
assert.equal(result.length,1000)
assert.equal(result[0].comment_id,"1001")
})
