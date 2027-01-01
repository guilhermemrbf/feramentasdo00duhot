const { chromium } = require(
  process.env.INTELLIGENCE_PG_TEST_DEPS + "/node_modules/playwright-core",
);
const assert = require("node:assert/strict");
const esbuild = require("esbuild");
(async () => {
  const code = await esbuild.build({
    bundle: true,
    write: false,
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    stdin: {
      resolveDir: process.cwd(),
      loader: "tsx",
      contents: `
 import {createRoot} from "react-dom/client";
 import {InstagramHistory} from "./src/components/postkit/InstagramHistory";
 createRoot(document.querySelector("main")).render(<InstagramHistory workspaceId="w" mode="queue" timezone="America/Sao_Paulo" accounts={[{id:"a",username:"teste"}]} refreshKey={0} onCancelReels={async a=>window.target=a.id}/>);
 `,
    },
    plugins: [
      {
        name: "fixtures",
        setup(b) {
          b.onResolve({ filter: /^@\// }, (a) => ({ path: a.path, namespace: "fixture" }));
          b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
            resolveDir: process.cwd(),
            loader: "tsx",
            contents: `
 export const usePlanAccess=()=>({canExecute:true});
 export const drivePublishMessage=()=>null, formatInstagramRetryTime=()=>null,instagramPublishFailureMessage=()=>null;
 export const WorkspaceSelect=({label,value,onValueChange,options})=><select aria-label={label} value={value} onChange={e=>onValueChange(e.target.value)}>{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>;
 export const supabase={from(){let start=0,end=0,filter="";return {select(){return this},eq(k,v){if(k==="status")filter=v;return this},in(){return this},order(){return this},range(a,b){start=a;end=b;return this},returns(){const all=Array.from({length:147},(_,i)=>({id:String(i),status:i===146?"processing":"scheduled",instagram_account_id:"a",instagram_accounts:{username:"teste"},media_assets:{original_filename:"Video-"+i+".mp4"}})).filter(x=>!filter||filter===x.status);return {data:all.slice(start,end+1),count:all.length}}}}};
 `,
          }));
        },
      },
    ],
  });
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 850 } });
    page.setDefaultTimeout(5000);
    await page.setContent("<main></main>");
    await page.addScriptTag({ content: code.outputFiles[0].text });
    await page.getByText("1 a 100 de 147").waitFor();
    assert.equal(await page.getByText(/Cancelar todos os Reels/).count(), 0);
    await page.getByLabel("Filtrar por conta").selectOption("a");
    await page.getByText("Próxima", { exact: true }).click();
    await page.getByText("101 a 147 de 147").waitFor();
    await page.getByText(/Video-146.mp4/).waitFor();
    await page.getByText(/Cancelar todos os Reels pendentes de @teste/).click();
    assert.equal(await page.evaluate(() => window.target), "a");
    await page.getByLabel("Filtrar histórico").selectOption("processing");
    await page.getByText("1 resultados", { exact: false }).waitFor();
    assert.equal(await page.locator("article").count(), 1);
    console.log(
      "PASS: 147 itens, segunda página, conta explícita, filtro de processamento antes da paginação",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
