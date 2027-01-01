import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { assemble } from '@prisma/composer/node/control';
import service from '../apps/server/src/compute-service.ts';
import '../module.mjs';

const cwd = await mkdtemp(join(tmpdir(), 'stark-compute-'));
try {
  // Use Composer's actual assembly path without cloud credentials or provisioning.
  const artifact = await assemble({
    build: service.build,
    address: 'stark.web',
    cwd,
    configDirectory: process.cwd(),
  });
  const bundle = dirname(join(artifact.dir, artifact.entry));
  for (const name of ['kiosk', 'enrollment', 'admin']) {
    const html = await readFile(join(bundle, 'web', name, 'dist', 'index.html'), 'utf8');
    const asset = html.match(/src="\/[^/]+\/([^"]+\.js)"/)?.[1];
    assert.ok(asset, name + ' must reference a JS bundle');
    assert.ok((await readFile(join(bundle, 'web', name, 'dist', asset))).length > 0);
  }
  for (const path of ['index.html', 'privacy/index.html', 'public/brand.css', 'public/layout.css', 'public/favicon.png']) {
    assert.ok((await readFile(join(bundle, 'web', 'public-site', path))).length > 0, 'Missing public page asset: ' + path);
  }
  assert.equal((await readFile(join(bundle, 'version.txt'), 'utf8')).trim(), process.env.STARK_VERSION ?? 'local');
  // Test dependency resolution from the staged artifact rather than the source tree.
  await import(pathToFileURL(join(bundle, 'app.js')).href);
  await import(pathToFileURL(join(bundle, 'database.js')).href);
  await import(pathToFileURL(join(bundle, 'human-auth.js')).href);
  await import(pathToFileURL(join(bundle, 'compute-service.js')).href);
  console.log('Composer artifact includes all frontends, version and runtime modules');
} finally {
  await rm(cwd, { recursive: true, force: true });
}
