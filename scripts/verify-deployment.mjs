import assert from 'node:assert/strict';

assert.equal(process.env.DEPLOY_OUTCOME, 'succeeded', 'Prisma did not deploy (check connection and credentials)');
const urls = Object.values(JSON.parse(process.env.DEPLOY_URLS || '{}'));
assert.equal(urls.length, 1, 'Expected exactly one public service');
const origin = new URL(process.env.DEPLOY_URL || urls[0]);
assert.equal(origin.protocol, 'https:');
assert.equal(origin.origin, 'https://rgcouro9pndcnlr79rfc8j5q.ewr.prisma.build', 'Expected the existing STARK provider-issued HTTPS URL');
assert.ok(!origin.username && !origin.password && !origin.port);
assert.equal(origin.pathname, '/');
const expected = process.env.STARK_VERSION;
assert.match(expected ?? '', /^[a-f0-9]{40}$/);

const origins = [origin, new URL('https://app.energy-stark.com')];

async function get(path, origin) {
  const response = await fetch(new URL(path, origin), {
    signal: AbortSignal.timeout(10000),
    redirect: 'error',
    cache: 'no-store',
  });
  assert.equal(response.status, 200, path + ' did not return HTTP 200');
  return response;
}

for (let attempt = 1; ; attempt++) {
  try {
    for (const origin of origins) {
      const res = await get('/api/v1/health', origin);
      assert.equal(res.headers.get('cache-control'), 'no-store');
      const health = await res.json();
      assert.deepEqual(health, { service: 'stark', status: 'ready', version: expected });
      for (const path of ['/', '/privacy/']) {
        const html = await get(path, origin);
        assert.match(html.headers.get('content-type') ?? '', /text\/html/);
        assert.equal(html.headers.get('cache-control'), 'no-store', 'HTML must not be cached: ' + path);
        const body = await html.text();
        assert.ok(!/<script\b/i.test(body), 'Public information must not require JavaScript: ' + path);
        assert.ok(body.includes('href="/public/brand.css"'), 'Missing public information stylesheet: ' + path);
        if (path === '/') {
          for (const target of ['/admin/', '/kiosk/', '/privacy/']) {
            assert.ok(body.includes('href="' + target + '"'), 'Missing public navigation: ' + target);
          }
        }
      }
      for (const path of ['/public/brand.css', '/public/layout.css']) {
        const css = await get(path, origin);
        assert.match(css.headers.get('content-type') ?? '', /text\/css/);
      }
      for (const path of ['/kiosk/', '/enrollment/', '/admin/']) {
        const html = await get(path, origin);
        assert.match(html.headers.get('content-type') ?? '', /text\/html/);
        assert.equal(html.headers.get('cache-control'), 'no-store', 'HTML must not be cached: ' + path);
        const asset = (await html.text()).match(/src="([^"]+\.js)"/)?.[1];
        assert.ok(asset?.startsWith(path + 'assets/'), 'Missing frontend bundle: ' + path);
        const js = await get(asset, origin);
        assert.match(js.headers.get('content-type') ?? '', /javascript/);
        assert.equal(js.headers.get('cache-control'), 'public, max-age=31536000, immutable');
        if (path !== '/enrollment/') {
          assert.ok((await js.text()).includes(expected), 'Frontend bundle does not contain current release: ' + path);
        }
      }
      if (origin.hostname === 'app.energy-stark.com') {
        const me = await fetch(new URL('/api/v1/auth/me', origin), {signal:AbortSignal.timeout(10000), redirect:'error', cache:'no-store'});
        assert.equal(me.status, 401, 'Canonical human auth must be configured and deny unauthenticated access');
        assert.equal(me.headers.get('cache-control'), 'no-store');
        for (const path of ['/api/v1/admin/users','/api/v1/admin/security-logs','/api/v1/admin/kiosks','/api/v1/admin/kiosks/audit','/api/v1/admin/students']) {
          const response = await fetch(new URL(path, origin), {signal:AbortSignal.timeout(10000), redirect:'error', cache:'no-store'});
          assert.equal(response.status, 401, 'Administrative data must deny unauthenticated access');
          assert.equal(response.headers.get('cache-control'), 'no-store');
        }
        const kiosk=await get('/api/v1/kiosk/status',origin);
        assert.equal(kiosk.headers.get('cache-control'),'no-store');
        assert.deepEqual(await kiosk.json(),{status:'unpaired'},'Public kiosk status must not reveal registered devices');
      }
      console.log('Verified public landing and privacy pages: ' + origin.origin);
      console.log('Verified current release, database readiness and three frontend bundles: ' + origin.origin);
    }
    break;
  } catch (error) {
    if (attempt >= 12) throw error;
    console.log('Deployment not ready, retry ' + attempt);
    await new Promise(resolve => setTimeout(resolve, 5000));
  }
}
