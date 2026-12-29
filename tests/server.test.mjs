import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import { requestErrors } from '../apps/server/dist/server-log.js';
import { createApp } from '../apps/server/dist/app.js';
import { createReadinessCheck } from '../apps/server/dist/readiness.js';
import { trustedProxyHops, clientRateKey, normalizeClientAddress, invalidAddressKey } from '../apps/server/dist/client-rate-key.js';

async function withServer(checkDatabase, run, assetsRoot = '/nonexistent', humanAuth) {
  const server = createApp({ checkDatabase, version: 'test', assetsRoot, humanAuth }).listen(0, '127.0.0.1');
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

test('database failure logs one sanitized cause without leaking error details', async t => {
  const log = t.mock.method(console, 'error', () => {});
  const dbError = Object.assign(new Error('secret database detail'), { code: 'ECONNRESET' });
  await withServer(async () => { throw new Error('private connection string', { cause: dbError }); }, async url => {
    const res = await fetch(url + '/api/v1/health');
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { service: 'stark', status: 'unavailable', version: 'test' });
    assert.equal((await fetch(url + '/api/v1/health')).status, 503);
  });
  assert.equal(log.mock.calls.length, 1);
  const logged = JSON.parse(log.mock.calls[0].arguments[0]);
  assert.deepEqual(logged, { level: 'error', event: 'readiness_failed', reason: 'database_error',
    elapsedMs: logged.elapsedMs, errorType: 'Error', code: 'ECONNRESET' });
  assert.ok(Number.isInteger(logged.elapsedMs) && logged.elapsedMs >= 0);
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
    // Kiosks derive their clock offset from this header on every API response.
    const before=Date.now();
    const serverTime=Number(status.headers.get('x-stark-time'));
    assert.ok(Number.isSafeInteger(serverTime)&&serverTime<=Date.now()&&serverTime>=before-60_000);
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
    assert.equal(protectedRoute.status,404);
    assert.deepEqual(await protectedRoute.json(),{error:'not_found'});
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
  const log = t.mock.method(console, 'error', () => {});
  const info = t.mock.method(console, 'info', () => {});
  let now=0, calls=0, finish;
  const check=createReadinessCheck(() => {
    calls++;
    return calls===1?new Promise(resolve => { finish=resolve; }):Promise.resolve();
  }, {now:()=>now,timeoutMs:4000,cacheMs:5000});

  const stuck=check();
  await Promise.resolve();
  now=4000;
  t.mock.timers.tick(4000);
  assert.equal(await stuck,false);
  now=9000;
  assert.equal(await check(),false);
  assert.equal(calls,1);
  finish();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(await check(),true);
  assert.equal(calls,2);
  assert.equal(log.mock.calls.length,1);
  assert.deepEqual(JSON.parse(log.mock.calls[0].arguments[0]),{
    level:'error',event:'readiness_failed',reason:'timeout',elapsedMs:4000,
  });
  assert.equal(info.mock.calls.length,1);
  assert.deepEqual(JSON.parse(info.mock.calls[0].arguments[0]),{
    level:'info',event:'readiness_recovered',elapsedMs:0,
  });
});

test('unexpected API failures are logged without credentials, record IDs, or request contents', async t => {
  const log = t.mock.method(console, 'error', () => {});
  const router = express.Router();
  router.get('/admin/students/export.csv', async () => {
    throw Object.assign(new Error('secret student name and SQL'), { code:'23505' });
  });
  router.post('/admin/students/import/preview', express.json(), (_req,res) => {
    res.status(409).json({error:'stale_preview'});
  });
  router.get('/admin/students/:id', async () => {
    throw Object.assign(new TypeError('secret name'), {code:'secret arbitrary code'});
  });
  router.use(requestErrors(503, true));
  await withServer(async () => {}, async url => {
    const headers = { Cookie:'session=secret', Authorization:'Bearer secret' };
    const response = await fetch(url+'/api/v1/admin/students/export.csv?token=secret', {headers});
    assert.equal(response.status,503);
    assert.deepEqual(await response.json(), {error:'authentication_unavailable'});
    const malformed = await fetch(url+'/api/v1/admin/students/import/preview', {
      method:'POST', headers:{...headers,'Content-Type':'application/json'}, body:'{"student":"secret"',
    });
    assert.equal(malformed.status,400);
    assert.deepEqual(await malformed.json(),{error:'invalid_input'});
    const conflict = await fetch(url+'/api/v1/admin/students/import/preview', {
      method:'POST', headers:{'Content-Type':'application/json'},body:'{"student":"secret"}',
    });
    assert.equal(conflict.status,409);
    const detail = await fetch(url+'/api/v1/admin/students/private-student-id', {headers});
    assert.equal(detail.status,503);
  }, '/nonexistent', router);
  const entries=log.mock.calls.map(call=>JSON.parse(call.arguments[0]));
  assert.deepEqual(entries, [
    {level:'error',event:'request_failed',area:'roster_export',method:'GET',status:503,errorType:'Error',code:'23505'},
    {level:'error',event:'request_failed',area:'students',method:'GET',status:503,errorType:'TypeError'},
  ]);
});

test('outer application catches and sanitizes unhandled router errors', async t => {
  const log = t.mock.method(console,'error', () => {});
  const router=express.Router();
  router.get('/kiosk/diagnostics-test', async () => { throw new Error('private error'); });
  await withServer(async () => {}, async url => {
    const response=await fetch(url+'/api/v1/kiosk/diagnostics-test?token=private');
    assert.equal(response.status,500);
    assert.deepEqual(await response.json(),{error:'internal_error'});
  },'/nonexistent',router);
  assert.equal(log.mock.calls.length,1);
  assert.deepEqual(JSON.parse(log.mock.calls[0].arguments[0]),{
    level:'error',event:'request_failed',area:'kiosk',method:'GET',status:500,errorType:'Error',
  });
});

test('trusted proxy hops default to none and reject unbounded or malformed values',()=>{
  assert.equal(trustedProxyHops(undefined),0);
  assert.equal(trustedProxyHops(''),0);
  assert.equal(trustedProxyHops('1'),1);
  for(const value of ['true','-1','1.5','6','all','loopback'])assert.throws(()=>trustedProxyHops(value),/STARK_TRUSTED_PROXY_HOPS/);
  // Synthetic documentation addresses; IPv6 shares one /56 bucket.
  assert.equal(clientRateKey({ip:'203.0.113.10'}),'203.0.113.10');
  assert.equal(clientRateKey({ip:'2001:db8:0:1::1'}),clientRateKey({ip:'2001:db8:0:2::9'}));
});

test('client addresses are normalized for rate limits and malformed ones share one bucket',()=>{
  // Synthetic documentation addresses only.
  for(const [input,expected] of [
    ['203.0.113.10','203.0.113.10'],['203.0.113.10:5678','203.0.113.10'],['::ffff:203.0.113.10','203.0.113.10'],
    ['[2001:db8::1]:443','2001:db8::1'],['2001:DB8::1','2001:db8::1'],['fe80::1%eth0','fe80::1'],[' 198.51.100.20 ','198.51.100.20'],
  ])assert.equal(normalizeClientAddress(input),expected,input);
  for(const input of ['','not-an-ip','999.1.1.1','203.0.113.10:99999','1.2.3','203.0.113.10, 198.51.100.20','[2001:db8::1',undefined,null])
    assert.equal(normalizeClientAddress(input),null,String(input));
  const key=ip=>clientRateKey({ip,socket:{}});
  assert.equal(key('203.0.113.10:1111'),key('203.0.113.10:2222'));
  assert.equal(key('::ffff:203.0.113.10'),key('203.0.113.10'));
  assert.notEqual(key('203.0.113.10'),key('198.51.100.20'));
  assert.equal(key('garbage-one'),invalidAddressKey);
  assert.equal(key('garbage-two'),invalidAddressKey);
  assert.equal(key(undefined),invalidAddressKey);
});
