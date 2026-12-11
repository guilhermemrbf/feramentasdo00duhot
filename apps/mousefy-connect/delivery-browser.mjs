import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { demoBatch } from "./core.mjs";

const tools = resolve(process.env.INTELLIGENCE_PG_TEST_DEPS ?? ".", "package.json");
const { chromium } = createRequire(tools)("playwright");
const extensionPath = dirname(fileURLToPath(import.meta.url));
const profile = await mkdtemp(join(tmpdir(), "mousefy-connect-delivery-"));
const launch = () => chromium.launchPersistentContext(profile, {
  channel: "chromium",
  headless: true,
  args: ["--disable-extensions-except=" + extensionPath, "--load-extension=" + extensionPath],
});
const origin = "https://mausehot.vercel.app";
const accountA = { ...demoBatch(), username: "conta_a" };
const accountB = { ...accountA, username: "conta_b", accountId: "account-b",
  items: accountA.items.map((item) => ({ ...item, accountId: "account-b", mediaName: "video-b.mp4" })) };
let browser;
try {
  browser = await launch();
  const worker = browser.serviceWorkers()[0] ?? await browser.waitForEvent("serviceworker");
  const extensionId = new URL(worker.url()).hostname;
  await browser.route(origin + "/**", (route) => route.fulfill({ contentType: "text/html", body: "<title>Fixture da Mousefy</title>" }));
  const mousefy = await browser.newPage();
  await mousefy.goto(origin + "/automacao-instagram?tab=stories");
  const send = (page, body) => page.evaluate(({ extensionId, body }) => new Promise((resolve) => {
    chrome.runtime.sendMessage(extensionId, { protocol: 1, actorId: "owner-a", ...body }, (data) => {
      resolve(data ?? { ok: false, error: chrome.runtime.lastError?.message });
    });
  }), { extensionId, body });
  const receipts = (batch) => ({
    kind: "receipts", accountId: batch.accountId, workspaceId: batch.workspaceId, username: batch.username,
  });
  const openBatch = async (batch) => {
    const newPage = browser.waitForEvent("page");
    const response = await send(mousefy, { kind: "deliver", batch });
    assert.equal(response.ok, true, JSON.stringify(response));
    const panel = await newPage;
    await panel.locator("#scope").filter({ hasText: "@" + batch.username }).waitFor();
    return panel;
  };
  const panelA = await openBatch(accountA);
  await panelA.locator("#confirmuser").fill("conta_b");
  await panelA.locator("#checkscheduled").check();
  await panelA.locator("#scheduled").click();
  await panelA.getByText("Confirme o @ exato da conta.").waitFor();
  await panelA.locator("#confirmuser").fill("conta_a");
  await panelA.locator("#scheduled").click();
  await panelA.getByText("Agendamento informado pelo operador.").waitFor();
  const panelB = await openBatch(accountB);
  await panelB.getByLabel("Conta do lote").selectOption({ label: "@conta_a · " + accountA.workspaceId });
  assert.equal(await panelB.locator("#confirmuser").inputValue(), "");
  assert.equal((await send(mousefy, receipts(accountB))).value.length, 0);
  assert.equal((await send(mousefy, receipts(accountA))).value[0].items[0].status, "scheduled-reported");
  assert.equal((await send(mousefy, { ...receipts(accountA), actorId: "owner-b" })).ok, false);
  await mousefy.goto(origin + "/outra-rota");
  assert.equal((await send(mousefy, receipts(accountA))).ok, false);
  await browser.close();

  browser = await launch();
  const restarted = await browser.newPage();
  await restarted.goto("chrome-extension://" + extensionId + "/panel.html");
  await restarted.getByLabel("Conta do lote").selectOption({ label: "@conta_a · " + accountA.workspaceId });
  await restarted.locator("#items").getByText(/Agendamento informado/).waitFor({ state: "attached" });
  console.log("PASS: Chromium transfere dois lotes, isola perfis e recupera confirmações após reiniciar. Fixture sem publicação real.");
} finally {
  await browser?.close();
  await rm(profile, { recursive: true, force: true }).catch(() => {});
}
