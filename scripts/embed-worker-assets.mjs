import { readdir, readFile, writeFile } from "node:fs/promises";
import { extname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../frontend/dist/", import.meta.url));
const output = new URL("../.worker-assets.mjs", import.meta.url);
const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".webp": "image/webp",
  ".xml": "application/xml; charset=utf-8",
};

async function walk(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const absolutePath = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(absolutePath));
    else if (entry.isFile()) files.push(absolutePath);
  }
  return files;
}

const assets = {};
for (const file of await walk(root)) {
  const name = relative(root, file).split(sep).join("/");
  const type = contentTypes[extname(file).toLowerCase()] || "application/octet-stream";
  assets[`/${name}`] = { contentType: type, data: (await readFile(file)).toString("base64") };
}

await writeFile(output, `export const assets = Object.freeze(${JSON.stringify(assets)});\n`);
console.log(`Embedded ${Object.keys(assets).length} Astro assets in .worker-assets.mjs`);
