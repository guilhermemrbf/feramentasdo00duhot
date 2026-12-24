import { createRequire } from "node:module";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
const { chromium } = createRequire(
  resolve(process.env.INTELLIGENCE_PG_TEST_DEPS || ".", "package.json"),
)("playwright-core");
const dir = process.env.MOUSEFY_LANDING_CAPTURE;
if (dir) mkdirSync(dir, { recursive: true });
(async () => {
  const browser = await chromium.launch({ channel: "chromium" });
  try {
    const demo = await browser.newPage({
      viewport: { width: 1366, height: 860 },
      reducedMotion: "no-preference",
    });
    await demo.goto("http://127.0.0.1:4502/", { waitUntil: "networkidle" });
    await demo.waitForTimeout(1700);
    const video = demo.locator(".mf-vsl video");
    assert.equal(await video.evaluate(el => el.networkState < 2), true);
    await demo.getByRole("button", { name: /Assistir com som/ }).click();
    await demo.waitForFunction(() => {
      const v = document.querySelector(".mf-vsl video");
      return v && !v.muted && !v.paused && v.controls && v.currentTime > 0;
    }, undefined, { timeout: 12000 });
    await video.evaluate(el => el.pause());
    await demo.locator(".mf-actions a:last-child").click();
    await demo.waitForSelector('.tour-screen[data-step="1"]', { timeout: 10000 });
    await demo.getByRole("button", { name: "Pausar demonstração" }).click();
    await demo.waitForTimeout(1300);
    if (dir) await demo.screenshot({ path: dir + "/fila.png" });
    await demo.getByRole("button", { name: "Reproduzir demonstração" }).click();
    await demo.waitForSelector('.tour-screen[data-step="2"]', { timeout: 8000 });
    await demo.locator(".mf-belt button").click();
    assert.equal(
      await demo.locator(".mf-track").evaluate((el) => getComputedStyle(el).animationPlayState),
      "paused",
    );
    await demo.close();
    console.log("Tour OK");
    for (const width of [1440, 390, 320, 768, 1019, 1024]) {
      const p = await browser.newPage({
        viewport: { width, height: width === 1019 ? 621 : 900 },
        reducedMotion: "reduce",
      });
      p.setDefaultTimeout(5500);
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      await p.goto("http://127.0.0.1:4502/", { waitUntil: "networkidle" });
      if (dir && [1440, 390, 1019].includes(width)) {
        await p.screenshot({ path: dir + "/" + width + ".png" });
      }
      if (dir && [1440, 390].includes(width)) {
        await p.locator("#painel-demo").screenshot({ path: dir + "/tour" + width + ".png" });
        await p
          .locator(".operation-primary")
          .screenshot({ path: dir + "/comparacao" + width + ".png" });
        await p.locator("#planos").screenshot({ path: dir + "/planos" + width + ".png" });
      }
      assert.equal(await p.locator("#planos article").count(), 4);
      assert.equal(
        await p.locator(".operation-primary a").first().getAttribute("aria-label"),
        "ManyChat",
      );
      assert.ok(
        await p
          .locator(".operation-primary a")
          .first()
          .locator("img")
          .evaluate((img) => img.naturalWidth > 0),
      );
      assert.ok(
        await p.evaluate(
          () =>
            document.querySelector("#frentes").getBoundingClientRect().top <
            document.querySelector("#reels").getBoundingClientRect().top,
        ),
      );
      assert.equal(await p.locator("#planos :is(a,button,details)").count(), 0);
      assert.deepEqual(
        await p
          .locator("#planos article")
          .evaluateAll((cards) => cards.map((c) => c.querySelectorAll("li").length)),
        [10, 10, 10, 10],
      );
      assert.deepEqual(await p.locator("#mf-links a").allTextContents(), [
        "Planos",
        "Como funciona",
        "Recursos",
        "Parceiros",
        "Guias",
        "FAQ",
      ]);
      assert.deepEqual(await p.locator(".mf-top>.mf-wrap>a:not(.mf-brand)").allTextContents(), [
        "Entrar",
        "Testar grátis",
      ]);
      assert.ok(
        await p.locator(".mf-top>.mf-wrap").evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      );
      assert.equal(await p.locator(".mf-top button").isVisible(), width <= 1020);
      assert.equal(await p.locator("#mf-links").isVisible(), width > 1020);
      console.log(
        "altura dos planos",
        width,
        await p
          .locator("#planos article")
          .first()
          .evaluate((el) => el.offsetHeight),
      );

      assert.equal(
        await p
          .locator("#planos article")
          .evaluateAll((cards) => new Set(cards.map((c) => c.offsetTop)).size),
        1,
      );
      assert.equal(await p.locator(".mf-board li").count(), 8);
      assert.deepEqual(
        await p
          .locator(".mf-track a,.operation-primary a")
          .evaluateAll((as) =>
            as.filter((a) => !document.getElementById(a.hash.slice(1))).map((a) => a.hash),
          ),
        [],
      );

      assert.deepEqual(
        await p
          .locator("#mf-links a")
          .evaluateAll((links) =>
            links
              .filter((link) => !document.getElementById(link.hash.slice(1)))
              .map((link) => link.hash),
          ),
        [],
      );
      console.log("height", width, await p.evaluate(() => document.documentElement.scrollHeight));
      await p.locator(".operation-primary a").first().click();
      await p.waitForSelector("#comparar-direct", { state: "visible" });
      await p.locator("#frentes summary").click();
      for (const [i, key] of ["stories", "vendas", "reels"].entries()) {
        await p
          .locator(".mf-feature-select button")
          .nth((i + 1) % 3)
          .click();
        await p.waitForSelector("#" + key, { state: "visible" });
      }
      await p.locator("#ferramentas summary").click();
      assert.ok((await p.locator("#ferramentas article").count()) >= 10);
      await p.locator("#ferramentas summary").click();
      await p.locator(".mf-intro .mf-btn").click();
      await p.waitForSelector('input[autocomplete="new-password"]');
      if (dir && [1440, 390].includes(width)) {
        await p.locator("#acesso").scrollIntoViewIfNeeded();
        await p.waitForTimeout(900);
        await p.locator("#acesso").screenshot({ path: dir + "/acesso" + width + ".png" });
      }
      assert.equal(await p.locator("#guia a").getAttribute("href"), "/agendar-reels-instagram");
      assert.equal(
        await p.locator("#parceiros a").getAttribute("href"),
        "https://incogniton.com/pt-br/download-incogniton/",
      );
      if (width <= 1020) await p.locator(".mf-top button").click();
      await p.locator('nav a[href="#faq"]').first().click();
      await p.locator("#faq summary").first().click();
      assert.equal(await p.locator("#faq details[open]").count(), 1);
      assert.equal(
        await p.locator("[data-login]").getAttribute("href"),
        "https://mousefy.online/#acesso",
      );
      await p.locator(".mf-top .mf-btn").click();
      await p.waitForSelector(".mf-preview-access a");
      assert.ok(
        await p
          .locator(".organic-access input")
          .first()
          .evaluate((el) => !!el.closest("[inert]")),
      );
      for (const name of ["Stories", "Painel", "Reels"])
        await p.locator(".tour-bar").getByText(name, { exact: true }).click();
      for (const name of ["Comentar GUIA", "Quero receber", "Já segui", "Reiniciar demonstração"])
        await p.locator("#minichat button").filter({ hasText: name }).click();
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
      assert.deepEqual(errors, []);
      if (dir && width === 1440)
        await p.locator("#minichat").screenshot({ path: dir + "/direct.png" });
      await p.close();
      console.log(width, "OK");
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
