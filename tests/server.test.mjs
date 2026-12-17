import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../apps/server/dist/app.js';

async function withServer(checkDatabase, run, assetsRoot = '/nonexistent') {
  const server = createApp({ checkDatabase, version: 'test', assetsRoot }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  try { await run('http://127.0.0.1:' + server.address().port); }
  finally { await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve())); }
}

test('readiness confirms database and is never cached', async () => {
  let calls = 0;
  await withServer(async () => { calls++; }, async url => {
    const res = await fetch(url + '/api/v1/health');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await res.json(), { service: 'stark', status: 'ready', version: 'test' });
    assert.equal(calls, 1);
  });
});

test('database failure reports unavailable without leaking error details', async () => {
  await withServer(async () => { throw new Error('secret database detail'); }, async url => {
    const res = await fetch(url + '/api/v1/health');
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { service: 'stark', status: 'unavailable', version: 'test' });
  });
});

test('attendance, enrollment mutation and presence endpoints are not enabled', async () => {
  await withServer(async () => {}, async url => {
    for (const path of ['kiosk/scan', 'kiosk/presence', 'enroll/example', 'students']) {
      assert.equal((await fetch(url + '/api/v1/' + path, { method: 'POST' })).status, 404);
      assert.equal((await fetch(url + '/api/v1/' + path)).status, 404);
    }
  });
});

test('release probe advertises the build without database work or caching', async () => {
  let calls = 0;
  await withServer(async () => { calls++; }, async url => {
    const response = await fetch(url + '/api/v1/version');
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('x-stark-version'), 'test');
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await response.json(), {version:'test'});
    const status = await fetch(url + '/api/v1/kiosk/status');
    assert.equal(status.headers.get('x-stark-version'), 'test');
    assert.equal(calls, 0);
  });
});

test('entry documents bypass stale validators while hashed assets stay immutable', async () => {
  const root = await mkdtemp(join(tmpdir(),'stark-cache-'));
  try {
    for (const name of ['admin','kiosk','enrollment']) {
      const dist=join(root,name,'dist');
      await mkdir(join(dist,'assets'),{recursive:true});
      await writeFile(join(dist,'index.html'),'<script src="/'+name+'/assets/current-123.js"></script>');
      await writeFile(join(dist,'assets','current-123.js'),'current release');
      await writeFile(join(dist,'favicon.png'),'synthetic icon');
    }
    await withServer(async () => {}, async url => {
      for(const name of ['admin','kiosk','enrollment']) {
        for(const path of ['/', '/index.html', '/?stark_reload=123']) {
          const html=await fetch(url+'/'+name+path,{headers:{'If-None-Match':'W/"old"','If-Modified-Since':'Wed, 01 Jan 2031 00:00:00 GMT'}});
          assert.equal(html.status,200);
          assert.equal(html.headers.get('cache-control'),'no-store');
          assert.equal(html.headers.get('etag'),null);
          assert.equal(html.headers.get('last-modified'),null);
          assert.match(await html.text(),/current-123/);
        }
        const asset=await fetch(url+'/'+name+'/assets/current-123.js');
        assert.equal(asset.headers.get('cache-control'),'public, max-age=31536000, immutable');
        const icon=await fetch(url+'/'+name+'/favicon.png');
        assert.equal(icon.headers.get('cache-control'),'no-store');
      }
    },root);
  } finally { await rm(root,{recursive:true,force:true}); }
});
