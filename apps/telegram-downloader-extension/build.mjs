import { build } from "esbuild";
import { copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { Uint8ArrayReader, Uint8ArrayWriter, ZipWriter } from "@zip.js/zip.js";

const output = process.env.TELEGRAM_EXTENSION_OUTPUT || "dist/chrome";
await mkdir(output, { recursive: true });
await build({
  entryPoints: ["panel.mjs"],
  outfile: output + "/panel.js",
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "chrome120",
  legalComments: "eof",
});
await Promise.all([
  ...["manifest.json", "background.js", "index.html", "style.css"].map(
    (name) => copyFile(name, output + "/" + name)),
  copyFile("../../public/brand/organic-favicon.png", output + "/mousefy.png"),
  ...["400", "600"].map((weight) =>
    copyFile("../../public/fonts/poppins-" + weight + ".woff2", output + "/poppins-" + weight + ".woff2")),
]);

const archive = new ZipWriter(new Uint8ArrayWriter());
await mkdir("dist", { recursive: true });
for (const name of (await readdir(output)).sort()) {
  await archive.add(name, new Uint8ArrayReader(await readFile(output + "/" + name)));
}
await writeFile("dist/Mousefy-Telegram-Downloader-1.0.0.zip", await archive.close());
