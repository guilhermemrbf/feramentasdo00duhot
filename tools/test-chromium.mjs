import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { mkdtemp, writeFile, readFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { mousefyConnectExtensionId } from "../src/lib/mousefy-connect-extension.ts";
import connectManifest from "../apps/mousefy-connect/manifest.json" with { type: "json" };
import assert from "node:assert/strict";
const { chromium } = createRequire(
  join(
    process.env.PLAYWRIGHT_ROOT || join(process.env.USERPROFILE, "MousefyConnect-test-tools"),
    "package.json",
  ),
)("playwright");
import { ZipReader, Uint8ArrayReader, Uint8ArrayWriter } from "@zip.js/zip.js";
const base = await mkdtemp(join(tmpdir(), "mousefy-checked-"));
const paths = [];
for (const [index, path] of [
  `public/mousefy-connect/Mousefy-Connect-${connectManifest.version}.zip`,
  "src/lib/tool-packages/Mousefy-Downloader-3.0.8.zip",
  "src/lib/tool-packages/telegram-downloader-extension-chromium.zip",
].entries()) {
  const zip = new ZipReader(new Uint8ArrayReader(await readFile(path)));
  const dest = join(base, String(index));
  for (const item of await zip.getEntries()) {
    if (item.directory) continue;
    const f = resolve(dest, item.filename);
    assert.ok(f.startsWith(dest + (process.platform === "win32" ? "\\" : "/")));
    await mkdir(join(f, ".."), { recursive: true });
    await writeFile(f, await item.getData(new Uint8ArrayWriter()));
  }
  await zip.close();
  paths.push(index === 1 ? join(dest, "Mouse Hot") : dest);
}
const exe = process.env.BROWSER_BIN;
const ctx = await chromium.launchPersistentContext(await mkdtemp(join(tmpdir(), "mousefy-qa-")), {
  ...(exe ? { executablePath: exe } : { channel: process.argv[2] || "msedge" }),
  headless: true,
  ignoreDefaultArgs: ["--disable-extensions"],
  args: [
    "--enable-unsafe-extension-debugging",
    "--disable-background-networking",
    ...(process.argv[2] === "chrome"
      ? []
      : ["--disable-extensions-except=" + paths.join(","), "--load-extension=" + paths.join(",")]),
  ],
  timeout: 20000,
});
try {
  console.log(ctx.browser().version());
  const session = await ctx.browser().newBrowserCDPSession();
  await new Promise((r) => setTimeout(r, 1200));
  const ids = [];
  for (const path of paths) {
    let id;
    for (const worker of ctx.serviceWorkers()) {
      if (!worker.url().startsWith("chrome-extension://")) continue;
      const name = await worker
        .evaluate(() => globalThis.chrome?.runtime?.getManifest()?.name)
        .catch(() => null);
      if (
        name ===
        ["Mousefy Connect", "Mousefy Downloader", "Mousefy Telegram Downloader"][ids.length]
      )
        id = new URL(worker.url()).hostname;
    }
    if (!id) ({ id } = await session.send("Extensions.loadUnpacked", { path }));
    ids.push(id);
  }
  assert.equal(ids[0], mousefyConnectExtensionId);
  console.log(ids);
  await new Promise((r) => setTimeout(r, 1000));
  const page = await ctx.newPage();
  page.setDefaultTimeout(7000);
  await page.goto("chrome-extension://" + ids[0] + "/panel.html");
  await page.click("#demo");
  await page.click("#load");
  await page.locator("#queue").waitFor();
  await page.goto("chrome-extension://" + ids[1] + "/src/popup/index.html");
  assert.match(await page.innerText("body"), /Ver mídias/);
  await page.goto("chrome-extension://" + ids[2] + "/index.html");
  await page.locator("#choose").waitFor();
  const folder = join(base, "Export", "photos");
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "x.jpg"), "TEST");
  await page.evaluate(() => {
    window.showSaveFilePicker = undefined;
    window.showDirectoryPicker = undefined;
  });
  if (["opera", "gx"].includes(process.argv[2])) {
    await page.setInputFiles("#files", join(folder, "x.jpg"));
  } else await page.setInputFiles("#folder", join(base, "Export"));
  await page.waitForFunction(() => !document.querySelector("#save").disabled);
  const dl = page.waitForEvent("download");
  await page.click("#save");
  const zip = new ZipReader(new Uint8ArrayReader(await readFile(await (await dl).path())));
  assert.equal(
    Buffer.from(await (await zip.getEntries())[0].getData(new Uint8ArrayWriter())).toString(),
    "TEST",
  );
  await zip.close();
  for (const origin of ["https://mausehot.vercel.app", "https://mousefy.online"]) {
    await ctx.route(origin + "/**", (route) =>
      route.fulfill({ contentType: "text/html", body: "<html>Teste</html>" }),
    );
    await page.goto(origin + "/automacao-instagram");
    const reply = await page.evaluate(
      (id) =>
        chrome.runtime.sendMessage(id, {
          actorId: "local",
          protocol: 1,
          kind: "receipts",
          workspaceId: "a",
          accountId: "b",
          username: "test",
        }),
      ids[0],
    );
    assert.deepEqual(reply, { ok: true, value: [] });
    await page.goto(origin + "/outra-rota");
    const ignored = await page.evaluate(
      (id) => chrome.runtime.sendMessage(id, { actorId: "local", protocol: 1, kind: "receipts" }),
      ids[0],
    );
    assert.equal(ignored, undefined, "Connect must ignore messages outside Automatic Post");
  }
  console.log("PASS 3 painéis, lote de demonstração e consulta do Connect");
} finally {
  await ctx.close();
}
