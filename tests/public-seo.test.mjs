import assert from "node:assert/strict";
import test from "node:test";
import { indexablePage, robotsText, sitemapXml } from "../src/lib/public-seo.ts";

test("the sitemap includes only canonical public pages and leaves application paths outside", () => {
  const origin = "https://mausehot.vercel.app";
  const sitemap = sitemapXml(origin);
  for (const path of [
    "/",
    "/agendar-reels-instagram",
    "/traqueamento-avancado",
    "/planos",
    "/privacidade",
  ]) {
    assert.equal(indexablePage(path), true);
    assert.ok(sitemap.includes("<loc>" + origin + path + "</loc>"));
  }
  for (const path of [
    "/assinatura",
    "/automacao-instagram",
    "/vendas",
    "/api",
    "/convite",
    "/nao-existe",
  ]) {
    assert.equal(indexablePage(path), false);
    assert.equal(sitemap.includes("<loc>" + origin + path + "</loc>"), false);
  }
  assert.match(robotsText(origin), /Disallow: \/api\//);
  assert.ok(robotsText(origin).includes("Sitemap: " + origin + "/sitemap.xml"));
  assert.match(robotsText(null), /Disallow: \/\s*$/);
});
