import test from "node:test";
import assert from "node:assert/strict";
import { uploadReelCovers } from "../src/lib/reel-cover-upload.ts";
const jpg = name => new File([new Uint8Array([255,216,255])],name);
const queue = ["b","a","c","a"].map(assetId=>({assetId}));
function mock(fail=false) {
 const uploaded=[], removed=[], saved=[];
 const client={storage:{from(name){assert.equal(name,"postkit-media");return {
 async upload(path,file){uploaded.push([path,file.name]);return {}},
 async remove(paths){removed.push(...paths)}
 }}},from(name){assert.equal(name,"media_assets");return {async insert(row){saved.push(row);return fail?{error:new Error("db")}:{} }}}};
 return {client,uploaded,removed,saved};
}
test("Capas seguem os vídeos mesmo em ordem invertida, repetição e nova tentativa",async()=>{
 const m=mock(),cache=new WeakMap(), files=new Map([["a",jpg("a.jpg")],["b",jpg("b.jpg")],["d",jpg("d.jpg")]]);
 const ids=await uploadReelCovers(m.client,"ws",queue,files,cache);
 assert.equal(ids.size,2);
 for(const key of ["a","b"]){
 const row=m.saved.find(r=>r.id===ids.get(key));
 assert.equal(row.original_filename,key+".jpg");
 assert.equal(row.storage_path,"ws/"+row.id+"/reel-cover.jpg");
 }
 assert.deepEqual(await uploadReelCovers(m.client,"ws",queue,files,cache),ids);
 assert.equal(m.uploaded.length,2);
 files.delete("a");files.set("b",jpg("new.jpg"));
 const next=await uploadReelCovers(m.client,"ws",queue,files,cache);
 assert.equal(next.size,1);assert.notEqual(next.get("b"),ids.get("b"));
});
test("Falha de cadastro remove arquivo e impede avanço",async()=>{
 const m=mock(true);
 await assert.rejects(uploadReelCovers(m.client,"ws",queue,new Map([["a",jpg("a.jpg")]]),new WeakMap()),/db/);
 assert.deepEqual(m.removed,[m.uploaded[0][0]]);
});
