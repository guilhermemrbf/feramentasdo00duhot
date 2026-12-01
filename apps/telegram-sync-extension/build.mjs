import { build } from "esbuild";
import { copyFile, mkdir, rm } from "node:fs/promises";
import { resolve } from "node:path";

await mkdir("dist", { recursive: true });
await rm("dist/web-content.js", { force: true });
await build({
  bundle: true,
  entryPoints: ["panel.mjs"],
  outfile: "dist/panel.js",
  format: "esm",
  target: "chrome120",
  platform: "browser",
  legalComments: "eof",
});
await Promise.all([
  copyFile(resolve("../../public/brand/organic-favicon.png"), resolve("dist/mousefy.png")),
  copyFile(resolve("../../public/fonts/poppins-400.woff2"), resolve("dist/poppins-400.woff2")),
  copyFile(resolve("../../public/fonts/poppins-600.woff2"), resolve("dist/poppins-600.woff2")),
  ...["manifest.json", "background.js", "index.html", "style.css"].map(
    (file) => copyFile(file, resolve("dist", file)),
  ),
  ...["mtcute.wasm", "mtcute-simd.wasm"].map(
    (file) => copyFile(resolve("node_modules/@mtcute/wasm", file), resolve("dist", file)),
  ),
]);
