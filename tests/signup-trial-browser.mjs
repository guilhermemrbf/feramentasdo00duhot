// Run after building with VITE_SUPABASE_URL=http://127.0.0.1:4489 and VITE_SUPABASE_PUBLISHABLE_KEY=fixture-anon.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { resolve } from "node:path";
const require = createRequire(
  resolve(process.env.INTELLIGENCE_PG_TEST_DEPS || ".", "package.json"),
);
const { chromium } = require("playwright-core");
const base = "http://127.0.0.1:4493";
let server, browser, end;
try {
  {
    server = spawn(process.execPath, [".output/server/index.mjs"], {
      env: {
        HOST: "127.0.0.1",
        PORT: "4493",
        SUPABASE_URL: "http://127.0.0.1:4489",
        SUPABASE_PUBLISHABLE_KEY: "fixture-anon",
        SystemRoot: process.env.SystemRoot,
        PATH: process.env.PATH,
      },
      stdio: "inherit",
      windowsHide: true,
    });
    for (let attempt = 0; attempt < 22; attempt++) {
      assert.equal(server.exitCode, null);
      if (
        await fetch(base, { signal: AbortSignal.timeout(4000) }).then(
          (response) => response.ok,
          () => false,
        )
      )
        break;
      await new Promise((done) => setTimeout(done, 500));
    }
  }
  browser = await chromium.launch({
    executablePath:
      process.env.INTELLIGENCE_CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe",
    headless: true,
  });
  const page = await browser.newPage({ acceptDownloads: true });
  {
    const user = {
      id: "00000000-0000-4000-8000-000000000003",
      email: "metadata@example.test",
      role: "authenticated",
      app_metadata: { provider: "email" },
      user_metadata: {},
    };
    const expiresAt = Math.floor(Date.now() / 1000) + 3600;
    const token = [{ alg: "HS256" }, { sub: user.id, role: user.role, exp: expiresAt }]
      .map((part) => Buffer.from(JSON.stringify(part)).toString("base64url"))
      .concat("fixture")
      .join(".");
    const session = {
      access_token: token,
      refresh_token: "fixture",
      token_type: "bearer",
      expires_at: expiresAt,
      user,
    };
    async function setupAccess(page) {
      await page.addInitScript(
        (value) => localStorage.setItem("sb-127-auth-token", value),
        JSON.stringify(session),
      );
      await page.route("http://127.0.0.1:4489/**", async (route) => {
        const url = new URL(route.request().url());
        const headers = {
          "Access-Control-Allow-Origin": base,
          "Access-Control-Allow-Headers":
            "authorization,apikey,content-type,x-client-info,x-supabase-api-version,accept-profile,content-profile,prefer",
          "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
        };
        if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers });
        const json = url.pathname.endsWith("/platform_access_status")
          ? {
              status: Date.now() < end ? "trial" : "free",
              trial_source: "signup",
              trial_expires_at: new Date(end).toISOString(),
              server_now: new Date().toISOString(),
            }
          : url.pathname.endsWith("/auth/v1/user")
            ? user
            : [];
        await route.fulfill({ headers, json });
      });
    }

    await setupAccess(page);
    page.on("pageerror", (e) => console.error(e.message));
    page.setDefaultTimeout(14000);
    end = Date.now() + 7200000;
    await page.goto(base + "/limpar-metadados");
    await page
      .getByText(/Teste grátis até/)
      .first()
      .waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
    );
    await page
      .getByText(/Teste grátis até/)
      .first()
      .waitFor();
    const batch = page.getByRole("region", { name: "Limpeza de Metadados em Massa" });
    const input = batch.getByLabel("Arquivos para limpeza em massa");
    const photo = {
      name: "test.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64",
      ),
    };
    await input.setInputFiles(photo);
    await batch.getByRole("button", { name: "Iniciar limpeza em massa" }).click();
    await batch
      .getByRole("button", { name: /Baixar ZIP/ })
      .first()
      .waitFor({ timeout: 10000 });
    assert.equal(new URL(page.url()).pathname, "/limpar-metadados");
    end = Date.now() + 5000;
    await page.reload();
    await page
      .getByText(/Teste grátis até/)
      .first()
      .waitFor();
    await input.setInputFiles(photo);
    await page
      .getByText(/Teste grátis até/)
      .first()
      .waitFor({ state: "detached", timeout: 10000 });
    assert.equal(new URL(page.url()).pathname, "/limpar-metadados");
    await batch.getByRole("button", { name: "Iniciar limpeza em massa" }).click();
    await page.waitForURL("**/assinatura", { timeout: 8000 });
    console.log(
      "PASS trial mobile, execução, expiração em aba aberta, navegação e redirecionamento para Planos.",
    );
  }
} finally {
  await browser?.close();
  server?.kill();
}
