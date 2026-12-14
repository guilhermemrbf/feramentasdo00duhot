import { build } from "esbuild";
import { mkdir, copyFile } from "node:fs/promises";

const output = "dist/web/";
await mkdir(output, {recursive:true});
for (const name of ["manifest.json","index.html","style.css"])
  await copyFile("web/"+name,output+name);
await copyFile("../../public/brand/organic-favicon.png",output+"mousefy.png");
await copyFile("../../public/fonts/poppins-400.woff2",output+"poppins-400.woff2");
await build({entryPoints:["web/panel.mjs","web/background.js"],outdir:output,bundle:true,format:"esm",target:"chrome120"});
