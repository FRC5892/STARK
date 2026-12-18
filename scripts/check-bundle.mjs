import { readdir, readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';

const assets = new URL('../apps/kiosk/dist/assets/', import.meta.url);
const totals = { js: 0, css: 0 };
for (const name of await readdir(assets)) {
  const ext = name.split('.').at(-1);
  if (!(ext in totals)) continue;
  const content = await readFile(new URL(name, assets));
  totals[ext] += gzipSync(content).length;
  if (ext === 'css') {
    const modernOnly = /@(?:container|scope)\b|:has\s*\(|\bsubgrid\b|\bcolor-mix\s*\(|\b(?:scroll|view)-timeline\b/i;
    const unsupported = content.toString().match(modernOnly);
    if (unsupported) {
      console.error('Kiosk CSS uses a disallowed feature:', unsupported[0], 'in', name);
      process.exitCode = 1;
    }
  }
}
console.log('Kiosk gzip sizes (bytes)', totals);
if (!totals.js || totals.js > 100 * 1024 || totals.css > 10 * 1024) process.exitCode = 1;
