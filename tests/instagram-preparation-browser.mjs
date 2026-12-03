import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { build } from "esbuild";
const loginUrl = "https://www.instagram.com/accounts/login/?force_authentication=1";

const require = createRequire(resolve(process.env.INTELLIGENCE_PG_TEST_DEPS || ".", "package.json"));
const { chromium } = require("playwright-core");
const { outputFiles: [bundle] } = await build({
  stdin: {
    sourcefile: "instagram-preparation-fixture.tsx",
    resolveDir: process.cwd(),
    loader: "tsx",
    contents: [
      'import React from "react";',
      'import { createRoot } from "react-dom/client";',
      'import { InstagramConnectWizard } from "./src/components/postkit/InstagramConnectWizard";',
      'createRoot(document.querySelector("main")).render(',
      '<InstagramConnectWizard workspaceId="fixture" appId="123">',
      '<button onClick={() => document.body.dataset.authorize = "requested"}>Conectar Instagram</button>',
      '</InstagramConnectWizard>);',
    ].join("\n"),
  },
  bundle: true,
  write: false,
  tsconfig: "tsconfig.json",
  jsx: "automatic",
});
const browser = await chromium.launch({
  executablePath: process.env.CHROME_EXE || "C:/Program Files/Google/Chrome/Application/chrome.exe",
  headless: true,
});
try {
  const context = await browser.newContext();
  const site = "http://127.0.0.1:4416";
  await context.route(site + "/**", (route) =>
    route.request().url().endsWith("/app.js")
      ? route.fulfill({ contentType: "text/javascript", body: bundle.text })
      : route.fulfill({ contentType: "text/html", body: '<main></main><script src="/app.js"></script>' }),
  );
  await context.route("https://www.instagram.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<h1>Instagram de teste</h1>" }),
  );
  const page = await context.newPage();
  await page.addInitScript(() => {
    if (location.hostname === "127.0.0.1" && !localStorage.getItem("legacy-step-seeded")) {
      localStorage.setItem("mousefy:instagram-connect-step:v2:fixture", "4");
      localStorage.setItem("legacy-step-seeded", "true");
    }
  });
  await page.goto(site);
  const start = page.getByRole("link", { name: "Conectar Instagram" });
  await start.waitFor({ timeout: 3000 });
  assert.equal(await page.getByRole("button", { name: /refazer configuração/i }).count(), 0);
  const opened = context.waitForEvent("page");
  await start.click({ timeout: 3000 });
  const instagram = await opened;
  await instagram.waitForURL((url) => url.href === loginUrl);
  await instagram.close();
  await page.reload();
  await page.getByRole("heading", { name: "Entrar no Instagram" }).waitFor();
  assert.equal(await page.getByRole("link", { name: "Abrir configuração da Meta" }).count(), 0);
  const setup = page.getByRole("link", { name: "Abrir configuração de conta profissional" });
  assert.equal(await setup.count(), 0);
  await page.getByRole("button", { name: "Já entrei com a conta certa" }).click();
  await page.reload();
  assert.equal(await setup.getAttribute("href"),
    "https://www.instagram.com/accounts/convert_to_professional_account/");
  await page.getByRole("button", { name: "Meu perfil já é profissional · continuar" }).click();
  assert.equal(
    await page.getByRole("link", { name: "Abrir configuração da Meta" }).getAttribute("href"),
    "https://developers.facebook.com/apps/123/roles/roles/",
  );
  await page.getByRole("button", { name: "O convite foi enviado · continuar" }).click();
  assert.equal(
    await page.getByRole("link", { name: "Abrir convites do Instagram" }).getAttribute("href"),
    "https://www.instagram.com/accounts/manage_access/",
  );
  await page.getByRole("button", { name: "Convite aceito · continuar conexão" }).click();
  await page.reload();
  assert.equal(await page.getByRole("button", { name: /refazer configuração/i }).count(), 0);
  await page.getByRole("button", { name: "Conectar Instagram" }).click();
  assert.equal(await page.locator("body").getAttribute("data-authorize"), "requested");

  console.log("PASS Chrome: login abre em nova aba, retoma após recarregar, passa por convite e chega à conexão existente.");
} finally {
  await browser.close();
}
