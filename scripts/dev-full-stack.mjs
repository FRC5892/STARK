import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium, expect } from '@playwright/test';
import nock from 'nock';

const { values: { check, help } } = parseArgs({ options: { check: { type: 'boolean' }, help: { type: 'boolean' } } });
if (help) {
  console.log('npm run dev:full-stack [-- --check]\nStart a disposable local STARK sandbox. --check runs the full-stack smoke test headlessly.');
  process.exit(0);
}

const root = fileURLToPath(new URL('../', import.meta.url));
const origin = 'http://localhost:3000';
const clientId = 'stark-sandbox-client';
const callback = origin + '/api/v1/auth/google/callback';
const accounts = {
  system: { email: 'stark-sandbox-system@gmail.com', name: 'Sandbox System' },
  mentor: { email: 'stark-sandbox-mentor@gmail.com', name: 'Sandbox Mentor' },
};
const project = 'stark-sandbox-' + randomBytes(8).toString('hex');
const password = randomBytes(24).toString('hex');
const dockerEnv = { ...process.env, STARK_SANDBOX_DB_PASSWORD: password };

function command(file, args, { env = process.env, capture = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { cwd: root, env, stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit'] });
    let output = '';
    child.stdout?.setEncoding('utf8').on('data', chunk => { output += chunk; });
    child.once('error', reject);
    child.once('close', (code, signal) => code === 0
      ? resolve(output.trim())
      : reject(new Error(file + ' failed (' + (signal ?? code) + ')')));
  });
}

const compose = (args, capture = false) => command('docker', [
  'compose', '--project-name', project, '--file', 'compose.dev-sandbox.yaml', ...args,
], { env: dockerEnv, capture });

function mockGoogle(role) {
  const account = accounts[role];
  const token = nock('https://www.googleapis.com')
    .post('/oauth2/v4/token', body => Boolean(body.code_verifier && body.code === 'synthetic'))
    .reply(200, { access_token: 'synthetic-access', token_type: 'Bearer' });
  const profile = nock('https://www.googleapis.com').get('/oauth2/v3/userinfo').query(true)
    .reply(200, { sub: 'stark-sandbox-' + role, ...account, email_verified: true });
  return () => assert.ok(token.isDone() && profile.isDone(), 'Expected both provider fixtures');
}

async function browserContext(browser) {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || url.pathname === '/api/v1/auth/google') return route.abort('blockedbyclient');
    return route.continue();
  });
  return context;
}

async function signIn(context, role, view) {
  // Use the real sign-in start without following its external redirect. The
  // browser context keeps the state cookie for the subsequent real callback.
  const start = await context.request.get(origin + '/api/v1/auth/google', { maxRedirects: 0, timeout: 8000 });
  assert.equal(start.status(), 302);
  const redirect = new URL(start.headers().location);
  assert.equal(redirect.origin, 'https://accounts.google.com');
  assert.equal(redirect.searchParams.get('redirect_uri'), callback);
  assert.equal(redirect.searchParams.get('client_id'), clientId);
  assert.equal(redirect.searchParams.get('code_challenge_method'), 'S256');
  const state = redirect.searchParams.get('state');
  assert.ok(state);
  const target = new URL(callback);
  target.search = new URLSearchParams({ code: 'synthetic', state }).toString();
  const checkProvider = mockGoogle(role);
  const authenticated = await context.request.get(target.href, { maxRedirects: 0, timeout: 8000 });
  checkProvider();
  assert.equal(authenticated.status(), 303, 'Synthetic ' + role + ' sign-in failed');
  const page = await context.newPage();
  await page.goto(origin + '/admin/?view=' + view);
  await expect(page.getByText(accounts[role].name, { exact: true })).toBeVisible();
  return page;
}

const get = (context, path) => context.request.get(origin + '/api/v1' + path);
const post = (context, path, data) => context.request.post(origin + '/api/v1' + path, {
  headers: { origin }, ...(data ? { data } : {}),
});

let browser, server, db, auth, composeStarted = false;
let finish, interrupted = false;
const finished = new Promise(resolve => { finish = resolve; });
function stop() { interrupted = true; finish(); }
function ensureRunning() { if (interrupted) throw new Error('Sandbox cancelled'); }
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

try {
  // The sandbox must never connect to a remote Docker daemon or a configured app database.
  const host = process.env.DOCKER_CONTEXT || !process.env.DOCKER_HOST
    ? await command('docker', ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}'], { capture: true })
    : process.env.DOCKER_HOST;
  assert.match(host, /^(unix|npipe):\/\//, 'Select a local Docker context for the sandbox');
  ensureRunning();
  composeStarted = true;
  await compose(['up', '--detach', '--wait', 'db']);
  ensureRunning();
  const address = await compose(['port', 'db', '5432'], true);
  assert.match(address, /^127\.0\.0\.1:\d+$/, 'Expected a sandbox-only loopback database');
  const databaseUrl = 'postgresql://stark_sandbox:' + password + '@' + address + '/stark_sandbox';
  const appEnv = { ...process.env, DATABASE_URL: databaseUrl, DIRECT_URL: databaseUrl, STARK_VERSION: 'local', PRISMA_DISABLE_TELEMETRY: '1' };
  // npm scripts already run under Node; invoke the CLI directly across platforms.
  assert.ok(process.env.npm_execpath, 'Run npm run dev:full-stack');
  await command(process.execPath, [process.env.npm_execpath, 'run', 'build'], { env: appEnv });
  ensureRunning();
  await command(process.execPath, [process.env.npm_execpath, 'run', 'db:migrate'], { env: appEnv });
  ensureRunning();

  const [{ createApp }, { createDatabase }, { createHumanAuth }] = await Promise.all([
    import('../apps/server/dist/app.js'), import('../apps/server/dist/database.js'), import('../apps/server/dist/human-auth.js'),
  ]);
  db = createDatabase(databaseUrl);
  nock.disableNetConnect();
  nock.enableNetConnect('localhost:3000');
  auth = createHumanAuth(db, databaseUrl, {
    origin, clientId, clientSecret: 'unused-sandbox-client-secret', sessionSecret: randomBytes(32).toString('base64url'),
    bootstrapEmail: accounts.system.email,
  });
  server = createApp({
    checkDatabase: async () => { await db.orm.public.Student.select('id').first(); },
    version: 'local', assetsRoot: fileURLToPath(new URL('../apps/server/dist/web/', import.meta.url)), humanAuth: auth.router,
  }).listen(3000, '127.0.0.1');
  await once(server, 'listening');
  browser = await chromium.launch({ headless: Boolean(check), executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
  const system = await browserContext(browser);
  const mentor = await browserContext(browser);
  const kiosk = await browserContext(browser);

  assert.equal((await get(system, '/auth/me')).status(), 401);
  const adminPage = await signIn(system, 'system', 'kiosks');
  assert.equal((await post(system, '/admin/users', { email: accounts.mentor.email, role: 'MENTOR' })).status(), 201);
  const mentorPage = await signIn(mentor, 'mentor', 'students');
  assert.equal((await get(mentor, '/admin/kiosks')).status(), 403);
  const kioskPage = await kiosk.newPage();
  await kioskPage.goto(origin + '/kiosk/');
  if (check) {
    const start = await post(kiosk, '/kiosk/pair/start');
    assert.equal(start.status(), 200);
    const { code } = await start.json();
    const label = 'Sandbox smoke kiosk';
    assert.equal((await post(system, '/admin/kiosks/pair', { code, label })).status(), 201);
    assert.equal((await post(kiosk, '/kiosk/pair/claim')).status(), 200);
    await adminPage.reload();
    await expect(adminPage.getByText(label, { exact: true })).toBeVisible();
    await kioskPage.reload();
    assert.equal((await (await get(kiosk, '/kiosk/status')).json()).status, 'standby');
    console.log('Full-stack sandbox passed: real sessions, role checks, kiosk pairing and persistence after reload.');
  } else {
    console.log('STARK sandbox: separate Chromium windows for System, Mentor, and Kiosk. Use synthetic IDs only. Closing all windows or pressing Ctrl+C removes the sandbox database.');
    await mentorPage.bringToFront();
    await adminPage.bringToFront();
    browser.once('disconnected', finish);
    for (const context of [system, mentor, kiosk]) {
      for (const page of context.pages()) page.on('close', () => {
        if (browser.contexts().every(openContext => openContext.pages().length === 0)) finish();
      });
    }
    await finished;
  }
} catch (error) {
  if (!interrupted) { console.error(error.message); process.exitCode = 1; }
} finally {
  try {
    await browser?.close();
    if (server?.listening) await new Promise(resolve => server.close(resolve));
    await Promise.all([auth?.close(), db?.close()]);
  } finally {
    if (composeStarted) {
      try { await compose(['down', '--volumes']); }
      catch (error) {
        console.error('Could not remove the sandbox containers for project ' + project + ': ' + error.message);
        process.exitCode = 1;
      }
    }
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}
