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
  if (path === '/' || path === '/privacy/') {
    return new Response('<link href="/public/brand.css" rel="stylesheet"><a href="/admin/"></a><a href="/kiosk/"></a><a href="/privacy/"></a>', {
      status:process.env.TEST_NO_LANDING==='true'&&path==='/'?302:200,
      headers:{'content-type':'text/html','cache-control':process.env.TEST_STALE_HTML==='true'?'public, max-age=3600':'no-store'}
    });
  }
  if(path.startsWith('/public/')) return new Response('body{}',{headers:{'content-type':'text/css','cache-control':'no-store'}});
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

test('release verifier rejects a missing public landing page', () => {
  const result = verify({TEST_NO_LANDING: 'true'});
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /did not return HTTP 200/);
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

test('failed kiosk shell installations remove only a newly created cache',async()=>{
  const {readFile}=await import('node:fs/promises');
  const {runInNewContext}=await import('node:vm');
  const template=await readFile('scripts/kiosk-service-worker.js','utf8');
  const existing=new Set(['stark-kiosk-shell-prior']);
  let cacheInstall,skipWaiting=0;
  class FixtureRequest {constructor(url){this.url=url;}}
  function install(release,fail){
    const cache='stark-kiosk-shell-'+release;
    runInNewContext(template.replace('/* SHELL_MANIFEST */ null',JSON.stringify({release,urls:['/kiosk/fixture.html']})),{
      Request:FixtureRequest,
      caches:{
        has:async name=>existing.has(name),
        open:async name=>{
          existing.add(name);
          return {addAll:async()=>{if(fail)throw new Error('Synthetic fetch failure');}};
        },
        delete:async name=>existing.delete(name),
      },
      self:{addEventListener:(name,handler)=>{if(name==='install')cacheInstall=handler;},skipWaiting:async()=>{skipWaiting++;}},
    });
    let result;
    cacheInstall({waitUntil:promise=>{result=promise;}});
    return {cache,result};
  }
  const failed=install('new',true);
  await assert.rejects(failed.result,/Synthetic fetch failure/);
  assert.deepEqual([...existing],['stark-kiosk-shell-prior']);
  const previous=install('prior',true);
  await assert.rejects(previous.result,/Synthetic fetch failure/);
  assert.deepEqual([...existing],['stark-kiosk-shell-prior']);
  const success=install('good',false);
  await success.result;
  assert.ok(existing.has(success.cache));
  assert.equal(skipWaiting,1);
});
