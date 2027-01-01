import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { publicPage } from '../apps/server/public/pages.mjs';

const root = new URL('../apps/server/dist/', import.meta.url);
const web = new URL('web/', root);
await rm(web, { recursive: true, force: true });
for (const name of ['kiosk', 'enrollment', 'admin']) {
  const target = new URL(name + '/dist/', web);
  await mkdir(target, { recursive: true });
  await cp(new URL('../apps/' + name + '/dist/', import.meta.url), target, { recursive: true });
}
// The public pages share the existing native design system, with no client JS.
const publicRoot = new URL('public-site/', web);
await mkdir(new URL('privacy/', publicRoot), { recursive: true });
await mkdir(new URL('public/', publicRoot), { recursive: true });
await writeFile(new URL('index.html', publicRoot), publicPage('home'));
await writeFile(new URL('privacy/index.html', publicRoot), publicPage('privacy'));
await cp(new URL('../packages/shared/src/brand.css', import.meta.url), new URL('public/brand.css', publicRoot));
await cp(new URL('../apps/server/public/layout.css', import.meta.url), new URL('public/layout.css', publicRoot));
await cp(new URL('admin/dist/favicon.png', web), new URL('public/favicon.png', publicRoot));

// Package the kiosk's public shell as one immutable release. Never add API
// responses or user-specific content to this manifest.
const kiosk = new URL('kiosk/dist/', web);
const files = ['index.html','apple-touch-icon.png','favicon.png',
  ...(await readdir(new URL('assets/', kiosk), {recursive:true})).filter(name=>/\.(?:js|css|svg|png|woff2?)$/.test(name)).sort().map(name=>'assets/'+name)];
const digest = createHash('sha256');
for(const name of files) digest.update(name).update(await readFile(new URL(name,kiosk)));
const release = digest.digest('hex').slice(0,24);
const shell = 'assets/offline-shell-'+release+'.html';
await cp(new URL('index.html',kiosk),new URL(shell,kiosk));
const template = await readFile(new URL('./kiosk-service-worker.js',import.meta.url),'utf8');
const urls = [shell,...files.filter(name=>name!=='index.html')].map(name=>'/kiosk/'+name);
await writeFile(new URL('sw.js',kiosk),template.replace('/* SHELL_MANIFEST */ null',JSON.stringify({release,urls})));

await writeFile(new URL('version.txt', root), (process.env.STARK_VERSION ?? 'local') + '\n');
