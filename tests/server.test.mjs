import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from '../apps/server/dist/app.js';

async function withServer(checkDatabase, run) {
  const server = createApp({ checkDatabase, version: 'test', assetsRoot: '/nonexistent' }).listen(0, '127.0.0.1');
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
