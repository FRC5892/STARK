import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../apps/server/dist/app.js';
import { createReadinessCheck } from '../apps/server/dist/readiness.js';

async function withServer(checkDatabase, run, assetsRoot = '/nonexistent') {
  const server = createApp({ checkDatabase, version: 'test', assetsRoot }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  try { await run('http://127.0.0.1:' + server.address().port); }
  finally { await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve())); }
}

test('readiness checks the database without allowing HTTP caching', async () => {
  let calls = 0;
  await withServer(async () => { calls++; }, async url => {
    const res = await fetch(url + '/api/v1/health');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await res.json(), { service: 'stark', status: 'ready', version: 'test' });
    await (await fetch(url + '/api/v1/health', {method:'HEAD'})).arrayBuffer();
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

test('API requests share one boundary without exposing unversioned routes', async () => {
  await withServer(async () => {}, async url => {
    for (const path of ['/api', '/api/v1/unknown', '/api/v2/health', '/api/health', '/api/admin/integrations/attendance/hours']) {
      const response=await fetch(url+path);
      assert.equal(response.status,404,path);
      assert.deepEqual(await response.json(),{error:'not_found'});
      assert.equal(response.headers.get('cache-control'),'no-store',path);
    }
    const protectedRoute=await fetch(url+'/api/v1/admin/integrations/attendance/hours');
    assert.equal(protectedRoute.status,503);
    assert.deepEqual(await protectedRoute.json(),{error:'authentication_unavailable'});
    assert.equal(protectedRoute.headers.get('cache-control'),'no-store');
    assert.equal(protectedRoute.headers.get('x-stark-version'),'test');
    assert.equal((await fetch(url+'/api/v1/version',{method:'POST'})).status,404);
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

test('concurrent readiness callers share work and the snapshot expires', async () => {
  let now=0, calls=0, finish;
  const check=createReadinessCheck(() => {
    calls++;
    return new Promise(resolve => { finish=resolve; });
  }, {now:()=>now,cacheMs:5000});

  const first=check();
  assert.equal(check(),first);
  await Promise.resolve();
  assert.equal(calls,1);
  finish();
  assert.deepEqual(await Promise.all([first,check()]),[true,true]);
  now=4999;
  assert.equal(await check(),true);
  assert.equal(calls,1);
  now=5000;
  const fresh=check();
  await Promise.resolve();
  assert.equal(calls,2);
  finish();
  assert.equal(await fresh,true);
});

test('a timed-out readiness check will not start overlapping database work', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  let now=0, calls=0, finish;
  const check=createReadinessCheck(() => {
    calls++;
    return calls===1?new Promise(resolve => { finish=resolve; }):Promise.resolve();
  }, {now:()=>now,timeoutMs:4000,cacheMs:5000});

  const stuck=check();
  await Promise.resolve();
  t.mock.timers.tick(4000);
  assert.equal(await stuck,false);
  now=5000;
  assert.equal(await check(),false);
  assert.equal(calls,1);
  finish();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(await check(),true);
  assert.equal(calls,2);
});
