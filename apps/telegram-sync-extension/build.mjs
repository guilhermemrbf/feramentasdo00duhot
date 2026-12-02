import { build } from "esbuild";
import { copyFile, mkdir } from "node:fs/promises";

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
