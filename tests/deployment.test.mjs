import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

const provider = 'https://rgcouro9pndcnlr79rfc8j5q.ewr.prisma.build';
const canonical = 'https://app.energy-stark.com';
const version = 'a'.repeat(40);

const mock = `
globalThis.setTimeout = (fn) => { queueMicrotask(fn); };
globalThis.fetch = async (url, options) => {
  if (options.redirect !== 'error' || options.cache !== 'no-store') throw Error('Unsafe fetch');
  const path = url.pathname;
  if (path === '/api/v1/health') {
    const stale = process.env.TEST_STALE === 'true' && url.origin === '${canonical}';
    return new Response(JSON.stringify({service:'stark',status:'ready',version:stale ? 'old' : '${version}'}), {headers:{'cache-control':'no-store'}});
  }
  if (path === '/api/v1/kiosk/status') return new Response(JSON.stringify({status:'unpaired'}), {headers:{'cache-control':'no-store'}});
  if (path === '/api/v1/auth/me' || path.startsWith('/api/v1/admin/')) {
    return new Response(JSON.stringify({error:'not_authenticated'}), {status:process.env.TEST_OPEN_STAFF === 'true' && path.startsWith('/api/v1/admin/') ? 200 : 401, headers:{'cache-control':'no-store'}});
  }
  if (path.endsWith('/')) {
    return new Response('<script src="' + path + 'assets/app.js"></script>', {headers:{'content-type':'text/html','cache-control':process.env.TEST_STALE_HTML==='true'?'public, max-age=3600':'no-store'}});
  }
  return new Response(process.env.TEST_STALE_BUNDLE==='true'?'old release':'${version}', {headers:{'content-type':'application/javascript','cache-control':'public, max-age=31536000, immutable'}});
};
`;

function verify(overrides = {}) {
  return spawnSync(process.execPath, [
    '--import', 'data:text/javascript,' + encodeURIComponent(mock),
    'scripts/verify-deployment.mjs',
  ], {
    encoding: 'utf8',
    env: {...process.env, DEPLOY_OUTCOME: 'succeeded', DEPLOY_URL: provider,
      DEPLOY_URLS: JSON.stringify({web: provider}), STARK_VERSION: version, ...overrides},
    timeout: 10000,
  });
}

test('release verifier checks both provider and canonical origins', () => {
  const result = verify();
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.stdout.includes(provider));
  assert.ok(result.stdout.includes(canonical));
});

test('release verifier rejects an unexpected provider origin', () => {
  const result = verify({DEPLOY_URL: 'https://other.prisma.build'});
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /existing STARK provider-issued/);
});

test('release verifier rejects stale custom domain deployment', () => {
  const result = verify({TEST_STALE: 'true'});
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /old/);
});

test('release verifier rejects public staff access', () => {
  const result = verify({TEST_OPEN_STAFF:'true'});
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/Administrative data must deny unauthenticated access/);
});

test('release verifier rejects cacheable entry HTML', () => {
  const result=verify({TEST_STALE_HTML:'true'});
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/HTML must not be cached/);
});

test('release verifier rejects an old frontend with a current backend', () => {
  const result=verify({TEST_STALE_BUNDLE:'true'});
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/Frontend bundle does not contain current release/);
});
