import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const require = createRequire(
  resolve(process.env.INTELLIGENCE_PG_TEST_DEPS || ".", "package.json"),
);
const { chromium } = require("playwright-core");
const base = process.env.UI_TEST_URL || "https://mausehot.vercel.app";
const canonical = process.env.SEO_CANONICAL_ORIGIN || base;
const paths = [
  "/",
  "/agendar-reels-instagram",
  "/traqueamento-avancado",
  "/planos",
  "/privacidade",
];
const browser = await chromium.launch({
  executablePath:
    process.env.INTELLIGENCE_CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe",
});

try {
  const page = await browser.newPage({
    javaScriptEnabled: false,
    viewport: { width: 360, height: 800 },
  });
  if (process.env.SEO_BASELINE !== "1") {
    const sitemap = await page.request.get(base + "/sitemap.xml");
    assert.equal(sitemap.status(), 200);
    assert.match(sitemap.headers()["content-type"], /application\/xml/);
    assert.deepEqual(
      [...(await sitemap.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((entry) => entry[1]),
      paths.map((path) => base + path),
    );
    const robots = await page.request.get(base + "/robots.txt");
    assert.equal(robots.status(), 200);
    assert.match(await robots.text(), /^User-agent: \*\nDisallow: \/api\//);
    assert.ok((await robots.text()).includes("Sitemap: " + base + "/sitemap.xml"));
    const titles = new Set();
    const descriptions = new Set();
    const links = new Set();
    for (const path of paths) {
      const response = await page.goto(base + path + "?utm_source=seo-test");
      assert.equal(response.status(), 200, path);
      assert.doesNotMatch(response.headers()["x-robots-tag"] || "", /noindex/i, path);
      assert.equal(await page.locator("h1").count(), 1, path);
      assert.equal(await page.locator('meta[name="robots"][content*="noindex"]').count(), 0, path);
      assert.equal(
        await page.locator('link[rel="canonical"]').getAttribute("href"),
        canonical + path,
        path,
      );
      assert.equal(
        await page.locator('meta[property="og:url"]').getAttribute("content"),
        canonical + path,
        path,
      );
      const schema = JSON.parse(
        await page.locator('script[type="application/ld+json"]').textContent(),
      );
      assert.ok(schema["@graph"].length >= 2, path);
      titles.add(await page.title());
      descriptions.add(await page.locator('meta[name="description"]').getAttribute("content"));
      assert.equal(await page.locator("img:not([alt])").count(), 0, path);
      for (const width of [320, 360, 768, 1440]) {
        await page.setViewportSize({ width, height: 800 });
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          path + " overflow " + width,
        );
      }
      const publicLinks = await page.locator("a[href]").evaluateAll((anchors) =>
        anchors
          .map(({ href }) => new URL(href))
          .filter((url) => url.origin === location.origin && !url.search)
          .map((url) => url.pathname + url.hash),
      );
      for (const link of publicLinks) links.add(link);
    }
    assert.equal(titles.size, paths.length);
    assert.equal(descriptions.size, paths.length);
    for (const link of links) {
      const url = new URL(link, base);
      const response = await page.request.get(url.href);
      assert.ok(response.ok(), link + " responded " + response.status());
      if (url.hash) {
        await page.goto(url.href);
        assert.ok(
          await page.evaluate(
            () => !!document.getElementById(decodeURIComponent(location.hash.slice(1))),
          ),
          link,
        );
      }
    }
    const image = await page.request.get(base + "/brand/social-mousefy.jpg");
    assert.equal(image.status(), 200);
    assert.match(image.headers()["content-type"], /^image\/jpeg/);
    const secured = await page.goto(base + "/automacao-instagram");
    assert.match(secured.headers()["x-robots-tag"] || "", /noindex/i);
    assert.equal(await page.getByText("Carregando sua sessão").count(), 1);
    assert.match(
      (await page.request.get(base + "/assinatura")).headers()["x-robots-tag"] || "",
      /noindex/i,
    );
    const missing = await page.request.get(base + "/teste-rota-inexistente-seo");
    assert.equal(missing.status(), 404);
    assert.match(missing.headers()["x-robots-tag"] || "", /noindex/i);
    console.log(
      "PASS sitemap, robots, canonical, SSR, schema, ALT, links, 404 e mobile de 320 a 1440 px.",
    );
  }
  await page.close();

  const samples = [];
  for (let index = 0; index < 3; index++) {
    const mobile = await browser.newPage({
      viewport: { width: 393, height: 851 },
      isMobile: true,
      hasTouch: true,
    });
    await mobile.addInitScript(() => {
      window.seoMetrics = { lcp: null, cls: 0 };
      new PerformanceObserver((list) => {
        window.seoMetrics.lcp = list.getEntries().at(-1)?.startTime ?? null;
      }).observe({ type: "largest-contentful-paint", buffered: true });
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries())
          if (!entry.hadRecentInput) window.seoMetrics.cls += entry.value;
      }).observe({ type: "layout-shift", buffered: true });
    });
    const session = await mobile.context().newCDPSession(mobile);
    await session.send("Network.enable");
    await session.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 80,
      downloadThroughput: 400000,
      uploadThroughput: 125000,
    });
    await session.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await mobile.goto(base + "/", { waitUntil: "load" });
    await mobile.waitForFunction(() => window.seoMetrics?.lcp !== null);
    await mobile.evaluate(() => document.fonts.ready);
    samples.push(await mobile.evaluate(() => window.seoMetrics));
    await mobile.close();
  }
  console.log(
    JSON.stringify({ profile: "Chrome mobile, CPU 4x, 3.2 Mbps, latência 80 ms", samples }),
  );
} finally {
  await browser.close();
}
