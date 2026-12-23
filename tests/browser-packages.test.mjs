import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { manifestFor } from "../tools/browser-packages.mjs";
for (const app of ["mousefy-connect", "mouse-hot-downloader", "telegram-downloader-extension"]) {
  test(app + " mantém Chrome e separa Firefox", async () => {
    const src = JSON.parse(await readFile("apps/" + app + "/manifest.json", "utf8"));
    const m = manifestFor(app, src, "firefox");
    assert.deepEqual(manifestFor(app, src, "chromium"), src);
    assert.deepEqual(m.background.scripts, [src.background.service_worker]);
    assert.ok(m.browser_specific_settings.gecko.id);
    assert.ok(!m.background.service_worker && !m.key && !m.externally_connectable);
    if (app === "mousefy-connect")
      assert.deepEqual(m.content_scripts[0].matches, ["https://mausehot.vercel.app/*", "https://mousefy.online/*"]);
  });
}
