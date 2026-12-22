import { build } from "esbuild";
import { mkdir, readFile, writeFile, cp, readdir } from "node:fs/promises";
import { resolve, join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { Uint8ArrayReader, Uint8ArrayWriter, ZipWriter } from "@zip.js/zip.js";
export function manifestFor(app, source, target) {
  const m = structuredClone(source);
  if (target === "chromium") return m;
  delete m.minimum_chrome_version;
  delete m.key;
  delete m.externally_connectable;
  m.background = { scripts: [source.background.service_worker] };
  if (target === "firefox")
    m.browser_specific_settings = {
      gecko: { id: app + "@mousefy.app", strict_min_version: "140.0" },
    };
  if (app === "mousefy-connect")
    m.content_scripts = [
      {
        matches: source.externally_connectable.matches,
        js: ["relay.js"],
        run_at: "document_start",
      },
    ];
  return m;
}
export async function pack(app, target) {
  const dir = resolve("apps", app),
    out = resolve("dist/extensions", target, app);
  const m = manifestFor(
    app,
    JSON.parse(await readFile(join(dir, "manifest.json"), "utf8")),
    target,
  );
  await mkdir(out, { recursive: true });
  const copy = (src, dest = src) => cp(join(dir, src), join(out, dest), { recursive: true });
  const bundle = (src, dest = src, format = "iife") =>
    build({
      entryPoints: [join(dir, src)],
      outfile: join(out, dest),
      bundle: true,
      target: ["firefox140", "chrome120", "safari18"],
      format,
      define: { __MOUSE_HOT_FIXTURE__: "false" },
      minify: false,
      legalComments: "eof",
    });
  if (app === "mouse-hot-downloader") {
    await copy("assets/icons", "icons");
    await copy("src/popup/index.html");
    await bundle("src/content/content.js");
    await bundle("src/background/service-worker.js");
  } else if (app === "mousefy-connect") {
    for (const f of ["panel.html", "panel.css", "panel.mjs", "core.mjs"]) await copy(f);
    await bundle("background.js");
    if (target !== "chromium") await copy("relay.js");
  } else {
    for (const f of ["index.html", "style.css", "background.js"]) await copy(f);
    await bundle("panel.mjs", "panel.js", "esm");
    await cp("public/brand/organic-favicon.png", join(out, "mousefy.png"));
    for (const w of [400, 600]) {
      let f = "poppins-" + w + ".woff2";
      await cp("public/fonts/" + f, join(out, f));
    }
  }
  await writeFile(join(out, "manifest.json"), JSON.stringify(m, null, 2));
  const archive = new ZipWriter(new Uint8ArrayWriter());
  for (const f of (await readdir(out, { recursive: true, withFileTypes: true })).filter((f) =>
    f.isFile(),
  )) {
    const path = join(f.parentPath, f.name);
    await archive.add(
      relative(out, path).replaceAll("\\", "/"),
      new Uint8ArrayReader(await readFile(path)),
      { lastModDate: new Date("2026-01-01T00:00:00Z") },
    );
  }
  const zip = await archive.close();
  await writeFile(out + ".zip", zip);
  if (target === "chromium" && app === "mousefy-connect")
    await writeFile(`public/mousefy-connect/Mousefy-Connect-${m.version}.zip`, zip);
  if (target === "firefox" && app === "mousefy-connect")
    await writeFile(`src/lib/tool-packages/${app}-firefox-${m.version}.zip`, zip);
  else if (target === "firefox" || (app === "telegram-downloader-extension" && target === "chromium"))
    await writeFile("src/lib/tool-packages/" + app + "-" + target + ".zip", zip);
  console.log(target, app, zip.length);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  for (const target of ["chromium", "firefox", "safari-source"])
    for (const app of ["mousefy-connect", "mouse-hot-downloader", "telegram-downloader-extension"])
      await pack(app, target);
