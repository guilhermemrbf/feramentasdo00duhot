import assert from "node:assert/strict";
import http from "node:http";
import { createRequire } from "node:module";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
const req = createRequire(resolve("package.json"));
const { build } = req("esbuild");
const { chromium } = createRequire(
  resolve(process.env.INTELLIGENCE_PG_TEST_DEPS || ".", "package.json"),
)("playwright-core");
const result = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: "tsx",
    contents:
      'import React,{useState} from "react"; import {createRoot} from "react-dom/client"; import {InstagramWorkspaceSetup} from "./src/components/postkit/InstagramWorkspaceSetup";' +
      'function App(){const [saved,setSaved]=useState(location.search === "?assinante");const [profile,setProfile]=useState("");return <main className="mx-auto max-w-5xl p-4"><InstagramWorkspaceSetup app={{mode:saved?"own":"missing",appId:saved?"123456":"",configId:saved?"345678":"",callbackUrl:location.origin+"/api/instagram/oauth/callback",platformAppConfigured:false,canManage:true}} workspaceId="fixture" onChoosePlan={location.search === "?free" ? () => window.plansOpened = true : undefined} initialGuideStep={0} onSaved={async()=>{if(window.failSavedRefresh){window.failSavedRefresh=false;throw Error("fixture");}setSaved(true);}} onBack={()=>{}} onConnect={()=>setProfile("perfil_fixture")} connectedProfile={profile} connectionCheck="ready" onVerifyConnection={()=>setProfile("perfil_fixture")}/></main>} createRoot(document.getElementById("root")).render(<App/>);',
  },
  jsx: "automatic",
  bundle: true,
  write: false,
  format: "esm",
  plugins: [
    {
      name: "guide-fixture",
      setup(b) {
        b.onResolve({ filter: /instagram-workspace-app\.functions$/ }, () => ({
          path: "meta",
          namespace: "fixture",
        }));
        b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
          contents:
            'export async function registerInstagramWorkspaceApp({data}){window.saveCalls=(window.saveCalls??0)+1;return {outcome:data.appSecret==="3".repeat(32)?"saved":"credentials"}}',
        }));
      },
    },
  ],
});
const assets = await readdir(".output/public/assets");
const css = assets.find((name) => name.startsWith("styles-") && name.endsWith(".css"));
const server = http.createServer(async (req, res) => {
  try {
    if (new URL(req.url, "http://localhost").pathname === "/") {
      res.setHeader("Content-Type", "text/html");
      return res.end(
        '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"><div id="root"></div><script type="module" src="/main.js"></script>',
      );
    }
    if (req.url === "/styles.css") {
      res.setHeader("Content-Type", "text/css");
      return res.end(await readFile(resolve(".output/public/assets", css)));
    }
    if (req.url === "/main.js") {
      res.setHeader("Content-Type", "text/javascript");
      return res.end(result.outputFiles[0].contents);
    }
    if (/^\/tutorial-meta\/meta-[\w-]+\.webp$/.test(req.url)) {
      res.setHeader("Content-Type", "image/webp");
      return res.end(await readFile(resolve("public", "." + req.url)));
    }
    res.writeHead(404).end();
  } catch {
    res.writeHead(500).end();
  }
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
let browser;
try {
  browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe",
    headless: true,
  });
  const page = await browser.newPage({ viewport: { width: 390, height: 850 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.setDefaultTimeout(9000);
  const origin = "http://127.0.0.1:" + server.address().port;
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin });
  await page.goto(origin + "?teste");
  const guide = page.getByRole("region", { name: "Guia de configuração do Meta" });
  await guide.getByRole("heading", { name: "Crie o app na Meta" }).waitFor();
  if (process.env.INSTAGRAM_BROWSER_SCREENSHOTS)
    await page.screenshot({
      path: resolve(process.env.INSTAGRAM_BROWSER_SCREENSHOTS, "mousefy-meta-guia-mobile.png"),
      fullPage: true,
    });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await guide.getByRole("button", { name: "Próximo", exact: true }).click();
  assert.equal(await guide.getByRole("progressbar").getAttribute("value"), "1");
  for (let step = 1; step <= 7; step++) {
    await guide.getByRole("button", { name: new RegExp("Etapa " + step + " de 7") }).click();
    for (const img of await guide.getByRole("img").all()) await img.evaluate((el) => el.decode());
  }
  await guide.getByRole("button", { name: /Etapa 4 de 7/ }).click();
  const features = guide.getByRole("region", { name: "Configuração por funcionalidade" });
  await features.getByText("Stories com link clicável", { exact: true }).waitFor();
  await features.getByText("Passo a passo: Stories com links no Business Suite").click();
  await features.getByRole("link", { name: "Abrir Meta Business Suite" }).waitFor();
  assert.equal(
    await features.getByRole("link", { name: "Abrir Meta Business Suite" }).getAttribute("href"),
    "https://business.facebook.com/",
  );
  for (const img of await features.getByRole("img").all()) await img.evaluate((el) => el.decode());
  await features.getByRole("link", { name: /Ampliar captura: Prévia real/ }).click();
  await features.getByRole("dialog").waitFor();
  await features.getByRole("button", { name: "Fechar", exact: true }).click();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  if (process.env.INSTAGRAM_BROWSER_SCREENSHOTS)
    await features.screenshot({
      path: resolve(process.env.INSTAGRAM_BROWSER_SCREENSHOTS, "mousefy-meta-funcoes-mobile.png"),
    });
  await features.getByText("Passo a passo: Stories com links no Business Suite").click();
  await guide.getByRole("button", { name: /Copiar ler métricas/i }).click();
  assert.equal(
    await page.evaluate(() => navigator.clipboard.readText()),
    "instagram_manage_insights",
  );
  await guide.getByRole("button", { name: /Etapa 5 de 7/ }).click();
  await guide.getByRole("button", { name: "Copiar endereço" }).click();
  assert.equal(
    await page.evaluate(() => navigator.clipboard.readText()),
    origin + "/api/instagram/oauth/callback",
  );
  await page.reload();
  await guide.getByRole("heading", { name: "Cadastre a URL de redirecionamento" }).waitFor();
  await guide.getByRole("button", { name: /Etapa 6 de 7/ }).click();
  await guide.getByRole("button", { name: "Validar e salvar app" }).click();
  await page.getByText("Cole somente o número em ID do Aplicativo, na tela Básico.").waitFor();
  assert.equal(await page.locator('input[name="appId"]').getAttribute("aria-invalid"), "true");
  await guide.getByRole("link", { name: /Ampliar captura: Meta, Login Unificado/ }).click();
  await guide.getByRole("dialog").waitFor();
  await guide.getByRole("button", { name: "Fechar", exact: true }).click();
  assert.equal(await guide.getByRole("dialog").count(), 0);

  await page.evaluate(() => navigator.clipboard.writeText("123456"));
  await page.getByRole("button", { name: "Colar ID do app Meta" }).click();
  await page.waitForFunction(
    () => document.querySelector('input[name="appId"]')?.value === "123456",
  );
  await page.evaluate(() => navigator.clipboard.writeText("https://example.test"));
  await page.getByRole("button", { name: "Colar ID da configuração do Login Unificado" }).click();
  await page
    .getByText(
      "Cole somente o número em Identificação da configuração, no quadro do Login Unificado.",
    )
    .waitFor();
  assert.equal(await page.locator('input[name="configId"]').inputValue(), "");
  await page.locator('input[name="configId"]').fill("345678");
  await page.locator('input[name="appSecret"]').fill("4".repeat(32));
  await page.getByRole("button", { name: "Validar e salvar app" }).click();
  await page.getByRole("alert").filter({ hasText: "Meta não aceitou" }).waitFor();

  if (process.env.INSTAGRAM_BROWSER_SCREENSHOTS)
    await page.screenshot({
      path: resolve(process.env.INSTAGRAM_BROWSER_SCREENSHOTS, "mousefy-meta-cadastro-mobile.png"),
      fullPage: true,
    });
  await page.evaluate(() => {
    window.failSavedRefresh = true;
    return navigator.clipboard.writeText("3".repeat(32));
  });
  await page.getByRole("button", { name: "Colar Segredo do app" }).click();
  await page.waitForFunction(
    () => document.querySelector('input[name="appSecret"]')?.value === "3".repeat(32),
  );
  assert.equal(await page.locator('input[name="appSecret"]').getAttribute("type"), "password");
  assert.equal(
    await page.evaluate(() =>
      localStorage.getItem("mousefy:meta-guide:v1:fixture").includes("3".repeat(32)),
    ),
    false,
  );
  await page.getByRole("button", { name: "Validar e salvar app" }).click();
  await page
    .getByText("O app foi salvo. Clique em Atualizar cadastro para confirmar e continuar.")
    .waitFor();
  await page.getByRole("button", { name: "Atualizar cadastro" }).click();
  assert.equal(await page.evaluate(() => window.saveCalls), 2);
  await guide.getByRole("button", { name: "Conectar a primeira conta" }).waitFor();
  await guide
    .getByText("Se o perfil já tem acesso ao app, siga direto para a autorização.")
    .waitFor();
  assert.equal(await guide.getByRole("button", { name: "Ver planos", exact: true }).count(), 0);
  await guide
    .getByText("Nenhum perfil conectado foi encontrado nesta operação.", { exact: true })
    .waitFor();
  await guide.getByRole("button", { name: "Verificar conexão" }).click();
  await guide
    .getByText("Perfil @perfil_fixture conectado nesta operação.", { exact: true })
    .waitFor();
  await page.setViewportSize({ width: 1440, height: 1000 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  if (process.env.INSTAGRAM_BROWSER_SCREENSHOTS)
    await page.screenshot({
      path: resolve(process.env.INSTAGRAM_BROWSER_SCREENSHOTS, "mousefy-meta-guia-desktop.png"),
      fullPage: true,
    });
  await page.goto(origin + "?free");
  await guide.getByRole("button", { name: /Etapa 7 de 7/ }).click();
  assert.equal(await page.evaluate(() => window.plansOpened), undefined);
  await guide.getByRole("button", { name: "Conectar a primeira conta", exact: true }).click();
  assert.equal(await page.evaluate(() => window.plansOpened), true);
  await page.goto(origin + "?assinante");
  await guide.getByRole("button", { name: /Etapa 7 de 7/ }).click();
  await guide.getByRole("button", { name: "Conectar a primeira conta", exact: true }).waitFor();
  assert.equal(await guide.getByRole("button", { name: "Ver planos", exact: true }).count(), 0);
  assert.deepEqual(errors, []);
  console.log(
    "PASS Chrome: 7 etapas, imagens, layout 390/1440, cópia, retomada, credenciais e confirmação com dados de teste",
  );
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
}
