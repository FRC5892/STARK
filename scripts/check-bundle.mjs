import { readdir, readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';

const assets = new URL('../apps/kiosk/dist/assets/', import.meta.url);
const totals = { js: 0, css: 0 };
for (const name of await readdir(assets)) {
  const ext = name.split('.').at(-1);
  if (!(ext in totals)) continue;
  totals[ext] += gzipSync(await readFile(new URL(name, assets))).length;
}
console.log('Kiosk gzip sizes (bytes)', totals);
if (!totals.js || totals.js > 100 * 1024 || totals.css > 10 * 1024) process.exitCode = 1;
