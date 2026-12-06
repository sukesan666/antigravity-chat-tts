import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const entryFile = path.join(__dirname, "app.js");
const templateFile = path.join(__dirname, "template.html");
const distDir = path.join(__dirname, "dist");
const outFile = path.join(distDir, "settings.html");

const result = await build({
  entryPoints: [entryFile],
  bundle: true,
  minify: true,
  format: "iife",
  write: false,
  target: ["es2022"],
});

const jsBundle = result.outputFiles[0].text;
const template = fs.readFileSync(templateFile, "utf-8");
const finalHtml = template.replace("<!-- __APP_BUNDLE__ -->", () => `<script>${jsBundle}</script>`);

fs.mkdirSync(distDir, { recursive: true });
fs.writeFileSync(outFile, finalHtml, "utf-8");
console.log(`Built ${outFile} (${(finalHtml.length / 1024).toFixed(1)} KiB)`);
