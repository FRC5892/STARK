import { cp, mkdir, rm, writeFile } from 'node:fs/promises';

const root = new URL('../apps/server/dist/', import.meta.url);
const web = new URL('web/', root);
await rm(web, { recursive: true, force: true });
for (const name of ['kiosk', 'enrollment', 'admin']) {
  const target = new URL(name + '/dist/', web);
  await mkdir(target, { recursive: true });
  await cp(new URL('../apps/' + name + '/dist/', import.meta.url), target, { recursive: true });
}
await writeFile(new URL('version.txt', root), (process.env.STARK_VERSION ?? 'local') + '\n');
