import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
const require=createRequire(resolve(process.env.REF_TEST_DEPS||'.','package.json'));
const {chromium,webkit,firefox}=require('playwright-core');
const server=await createServer({
 configFile:false,cacheDir:'node_modules/.vite-referrals',
 optimizeDeps:{entries:['tests/fixtures/referral.html']},
 plugins:[{name:'mock-referral',enforce:'pre',resolveId(id){if(id.endsWith('/integrations/supabase/client')||id.endsWith('/components/access/PlatformAccessProvider'))return '\0mock-ref';},load(id){if(id==='\0mock-ref')return `
 export const usePlatformAccess=()=>({refresh:async()=>{}});
 const state={code:'0123456789abcdef0123456789abcdef',paid:8,goal:5,available:1,expires_at:null,subscribed:false};
 export const supabase={rpc(name){if(name==='mousefy_redeem_referral'){state.available=0;state.expires_at='2027-02-01T12:00:00+00:00';return Promise.resolve({data:{...state}})}return {abortSignal:async()=>({data:{...state}})}}}
 `;}},react(),tailwind()],resolve:{alias:{'@':resolve('src')}},server:{host:'127.0.0.1',port:4399,strictPort:true}});
await server.listen();
const engine = {webkit,firefox,chromium}[process.env.REF_ENGINE || 'chromium'];
const browser=await engine.launch({headless:true,...(engine===chromium && process.env.INTELLIGENCE_CHROME ? {executablePath:process.env.INTELLIGENCE_CHROME} : {})});
try{
 for(const width of [1080,390,320]){
  const page=await browser.newPage({viewport:{width,height:1050}});
  page.on('pageerror',e=>console.log(e.message));
  await page.goto('http://127.0.0.1:4399/tests/fixtures/referral.html',{waitUntil:'domcontentloaded',timeout:60000});
  const btn=page.getByRole('button',{name:'Resgatar 30 dias'});
  await btn.waitFor({timeout:18000});
  await page.evaluate(()=>document.fonts.ready);
  const link=await page.locator('#referral-link').inputValue();
  assert.equal(new URL(await page.getByRole('link',{name:/WhatsApp/}).getAttribute('href')).searchParams.get('text').includes(link),true);
  await page.locator('main').screenshot({path:resolve(process.env.TEMP,'indicacoes-'+width+'.png')});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width);
  await btn.click();await page.getByText('30 dias de Escala resgatados.').waitFor({timeout:4000});
  assert.ok(await btn.isDisabled());console.log('PASS',width);await page.close();
 }
}finally{await browser.close();await server.close()}
