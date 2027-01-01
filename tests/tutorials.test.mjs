import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import {guides,guideFor,destination} from "../src/lib/tutorials.ts";
import {TOOL_CATALOG} from "../src/lib/tool-catalog.ts";
test("Cada ferramenta e rota de vendas tem um guia",()=>{
 for(const tool of TOOL_CATALOG) assert.ok(guideFor(tool.path,false),tool.path);
 for(const file of readdirSync("src/routes").filter(f=>/^vendas\..+\.tsx$/.test(f))){
 const key="/vendas/"+file.split(".")[1].replace("index","");
 assert.ok(guideFor(key.replace(/\/$/,""),false),key);
 }
 for(const [key,g] of Object.entries(guides)) {
 assert.ok(g.title && g.intro && g.tip && g.steps.length>=3,key);
 assert.match(destination(key),/^\/[a-z-]/);
 }
});
test("Cada aba do Automatic Post tem tutorial próprio",()=>{
 const s=readFileSync("src/routes/automacao-instagram.tsx","utf8").split("const tabGroups =")[1].split("] as const")[0];
 const tabs=[...s.matchAll(/\{ id: "([\w-]+)", label:/g)].map(m=>m[1]);
 assert.ok(tabs.length>=15);
 for(const tab of tabs) assert.ok(guideFor("/automacao-instagram?tab="+tab,false),tab);
});
test("Guia desconhecido e tema administrativo não liberam acesso ou redirecionamento externo",()=>{
 for(const k of ["__proto__","constructor","//example.com","https://example.com"]){
 assert.equal(guideFor(k,true),undefined);
 assert.equal(destination(k),"/ferramentas");
 }
 assert.equal(guideFor("/aprovacoes",false),undefined);
 assert.ok(guideFor("/aprovacoes",true));
});
test("TikTok e Shorts têm guias próprios para as oito seções e levam ao painel correto",()=>{
 for(const provider of ["tiktok","youtube"]){
  for(const section of ["overview","alerts","results","schedule","queue","history","library","accounts","content","settings"]){
   const key=`/automacao-instagram?provider=${provider}&section=${section}`;
   const guide=guideFor(key,false);
   assert.ok(guide, key);
   assert.equal(destination(key), provider === "tiktok" ? "/piloto-tiktok#" + section : key);
   if(section==="schedule"){
    assert.match(guide.steps.join(" "),/por dia/);
    assert.match(guide.steps.join(" "),/horários/);
    assert.match(guide.steps.join(" "),/legenda e hashtags/);
    assert.match(guide.steps.join(" "),/prévia individual/);
    assert.match(guide.steps.join(" "),/desmarque “Pular vídeos”/);
   }
   if(section==="results") assert.match(guide.tip,/não mostra métricas/);
  }
 }
 const tt=guideFor("/automacao-instagram?provider=tiktok&section=schedule",false).steps.join(" ");
 const yt=guideFor("/automacao-instagram?provider=youtube&section=schedule",false).steps.join(" ");
 assert.match(tt,/quadro do vídeo para a capa/);
 assert.match(tt,/permanece privada/);
 assert.doesNotMatch(tt,/repetir o lote/);
 assert.match(yt,/mesmo vídeo novamente/);
 assert.match(yt,/capa JPEG/);
 assert.match(yt,/criado para crianças/);
 assert.equal(destination("/piloto-tiktok"),"/piloto-tiktok");
});
