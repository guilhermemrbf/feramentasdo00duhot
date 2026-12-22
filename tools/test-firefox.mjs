import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { mkdtemp, cp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
import { createServer } from "node:http";
import { build } from "esbuild";
const client = (
  await build({
    entryPoints: ["src/lib/mousefy-connect-extension.ts"],
    bundle: true,
    format: "iife",
    globalName: "api",
    write: false,
  })
).outputFiles[0].text;
const server = createServer((req, res) => {
  if (req.url === "/media/test.mp4") {
    res.setHeader("Content-Type", "video/mp4");
    return res.end("test-video");
  }
  res.setHeader("Content-Type", "text/html");
  res.end("<html><body>Fixture<script>" + client + "</script></body></html>");
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;
const profile = await mkdtemp(join(tmpdir(), "mousefy-firefox-"));
await writeFile(
  join(profile, "user.js"),
  'user_pref("browser.download.folderList",2);\nuser_pref("browser.download.dir",' +
    JSON.stringify(profile) +
    ');\nuser_pref("browser.download.useDownloadDir",true);',
);
const child = spawn(
  process.env.FIREFOX_BIN ||
    join(process.env.LOCALAPPDATA || tmpdir(), "ms-playwright/firefox-1572/firefox/firefox.exe"),
  ["-headless", "-no-remote", "-profile", profile, "--remote-debugging-port", "0"],
  { windowsHide: true },
);
let sock,
  seq = 0;
const pending = new Map();
function send(method, params = {}) {
  return new Promise((ok, fail) => {
    console.log(method);
    const id = ++seq;
    pending.set(id, { ok, fail });
    sock.send(JSON.stringify({ id, method, params }));
  });
}
const timeout = setTimeout(() => {
  child.kill();
  process.exit(1);
}, 90000);
try {
  const url = await new Promise((resolve, reject) => {
    for (const stream of [child.stdout, child.stderr])
      stream.on("data", (b) => {
        let m = String(b).match(/ws:\/\/[^\s]+/);
        if (m) resolve(m[0]);
      });
    child.once("exit", () => reject(Error("Firefox encerrou")));
  });
  sock = new WebSocket(new URL("/session", url));
  await once(sock, "open");
  sock.onmessage = (e) => {
    let r = JSON.parse(e.data);
    if (r.id) {
      let p = pending.get(r.id);
      pending.delete(r.id);
      if (r.error) p.fail(Error(r.error + " " + r.message));
      else p.ok(r.result);
    } else if (r.method === "log.entryAdded" && r.params.level === "error")
      console.warn(r.params.text);
  };
  const session = await send("session.new", { capabilities: { alwaysMatch: {} } });
  console.log("Firefox", session.capabilities.browserVersion);
  await send("session.subscribe", { events: ["log.entryAdded"] });
  for (const app of ["mouse-hot-downloader", "mousefy-connect", "telegram-downloader-extension"]) {
    const result = await send("webExtension.install", {
      extensionData: { type: "path", path: resolve("dist/extensions/firefox", app) },
    });
    console.log(app, result);
    if (!result.extension) throw Error(app);
  }
  await wait(800);

  const fixture = await mkdtemp(join(tmpdir(), "connect-check-"));
  await cp("dist/extensions/firefox/mousefy-connect", fixture, { recursive: true });
  const manifestText = await readFile(join(fixture, "manifest.json"), "utf8");
  assert.deepEqual(JSON.parse(manifestText).content_scripts[0].matches, [
    "https://mausehot.vercel.app/*",
    "https://mousefy.online/*",
  ]);
  for (const f of ["manifest.json", "background.js", "relay.js"]) {
    const path = join(fixture, f);
    await writeFile(
      path,
      (await readFile(path, "utf8"))
        .replace("mousefy-connect@mousefy.app", "test-connect@mousefy.app")
        .replaceAll(
          "https://mousefy.online",
          f === "manifest.json" ? "http://127.0.0.1" : origin,
        ),
    );
  }
  await send("webExtension.install", { extensionData: { type: "path", path: fixture } });
  const { context } = (await send("browsingContext.getTree")).contexts[0];
  await send("browsingContext.navigate", {
    context,
    url: origin + "/automacao-instagram",
    wait: "complete",
  });
  const check = await send("script.evaluate", {
    target: { context },
    expression:
      'api.requestMousefyConnect({kind:"receipts",actorId:"test",workspaceId:"a",accountId:"b",username:"local"}).then(v=>JSON.stringify(v),e=>e.message)',
    awaitPromise: true,
  });
  console.log("Connect:", JSON.stringify(check).slice(0, 460));
  if (check.result?.value !== "[]") throw Error("Falha de comunicação");

  const dl = await mkdtemp(join(tmpdir(), "downloader-check-"));
  await cp("dist/extensions/firefox/mouse-hot-downloader", dl, { recursive: true });
  const manifest = JSON.parse(await readFile(join(dl, "manifest.json"), "utf8"));
  manifest.browser_specific_settings.gecko.id = "test-dl@mousefy.app";
  manifest.content_scripts = [{ matches: ["http://127.0.0.1/ig/*"], js: ["probe.js"] }];
  await writeFile(join(dl, "manifest.json"), JSON.stringify(manifest));
  await build({
    entryPoints: ["apps/mouse-hot-downloader/src/background/service-worker.js"],
    outfile: join(dl, manifest.background.scripts[0]),
    bundle: true,
    define: { __MOUSE_HOT_FIXTURE__: "true" },
  });
  await writeFile(
    join(dl, "probe.js"),
    `(async()=>{
    const register=await chrome.runtime.sendMessage({type:"capture:register"});
    await chrome.runtime.sendMessage({type:"capture:items",url:location.href,scope:"instagram:@fixture",items:[{kind:"video",handle:"fixture",postUrl:location.origin+"/ig/reel/test/",source:location.origin+"/media/test.mp4"}]});
    const state=await chrome.runtime.sendMessage({type:"capture:snapshot"});
    const queued=await chrome.runtime.sendMessage({type:"capture:enqueue",key:state.value.capture.items[0].key});
    await new Promise(r=>setTimeout(r,1300));
    const jobs=await chrome.runtime.sendMessage({type:"capture:snapshot"});
    document.body.dataset.probe=JSON.stringify([register?.ok,state?.ok,queued?.ok,jobs.value.jobs[0]?.status,jobs.value.jobs[0]?.message]);
  })()`,
  );
  await send("webExtension.install", { extensionData: { type: "path", path: dl } });
  await send("browsingContext.navigate", {
    context,
    url: origin + "/ig/fixture/",
    wait: "complete",
  });
  await wait(2900);
  const state = await send("script.evaluate", {
    target: { context },
    expression: "document.body.dataset.probe",
    awaitPromise: true,
  });
  console.log("Downloader:", state.result);
  if (!state.result?.value?.includes('"done"')) throw Error("Downloader");
  const telegram = await mkdtemp(join(tmpdir(), "telegram-check-"));
  await cp("dist/extensions/firefox/telegram-downloader-extension", telegram, { recursive: true });
  const tgManifest = JSON.parse(await readFile(join(telegram, "manifest.json"), "utf8"));
  tgManifest.browser_specific_settings.gecko.id = "test-tg@mousefy.app";
  await writeFile(join(telegram, "manifest.json"), JSON.stringify(tgManifest));
  const bg = join(telegram, "background.js");
  await writeFile(
    bg,
    (await readFile(bg, "utf8")) +
      '\nchrome.runtime.onInstalled.addListener(()=>chrome.tabs.create({url:chrome.runtime.getURL("index.html")}));',
  );
  const panel = join(telegram, "panel.js");
  await writeFile(
    panel,
    (await readFile(panel, "utf8")) +
      "\n;" +
      "(async()=>{\n   const dt=new DataTransfer();\n   const file=new File(['MOUSEFY'],'teste.mp4',{type:'video/mp4'});\n   Object.defineProperty(file,'webkitRelativePath',{value:'Teste/video_files/teste.mp4'});\n   dt.items.add(file);\n   const input=document.getElementById('folder');\n   input.files=dt.files; input.dispatchEvent(new Event('change'));\n   await new Promise(r=>setTimeout(r,350));\n   document.getElementById('save').click();\n   await new Promise(r=>setTimeout(r,850));\n   location.hash=encodeURIComponent(document.getElementById('status').textContent)\n  })()",
  );
  await send("webExtension.install", { extensionData: { type: "path", path: telegram } });
  await wait(3300);
  const urlTG = (await send("browsingContext.getTree")).contexts.find(
    (c) => c.url.startsWith("moz-extension:") && c.url.includes("/index.html"),
  )?.url;
  const status = decodeURIComponent(urlTG?.split("#")[1] || "");
  console.log("Telegram", status);
  if (!status.includes("ZIP com 1 arquivo")) throw Error("Telegram");
  await send("session.end");
} finally {
  server.close();
  clearTimeout(timeout);
  sock?.close();
  child.kill();
}
