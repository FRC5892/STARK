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

  const [{ createApp }, { createDatabase }, { createHumanAuth }, { meetingDay, duplicateScanMs }] = await Promise.all([
    import('../apps/server/dist/app.js'), import('../apps/server/dist/database.js'), import('../apps/server/dist/human-auth.js'), import('../apps/server/dist/attendance.js'),
  ]);
  db = createDatabase(databaseUrl);
  nock.disableNetConnect();
  nock.enableNetConnect('localhost:3000');
  auth = createHumanAuth(db, databaseUrl, {
    origin, clientId, clientSecret: 'unused-sandbox-client-secret', sessionSecret: randomBytes(32).toString('base64url'),
    bootstrapEmail: accounts.system.email, liveKioskAttendance: true,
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
    const pair = await post(system, '/admin/kiosks/pair', { code, label });
    assert.equal(pair.status(), 201);
    const { device } = await pair.json();
    assert.equal((await post(kiosk, '/kiosk/pair/claim')).status(), 200);
    await adminPage.reload();
    await expect(adminPage.getByText(label, { exact: true })).toBeVisible();
    await kioskPage.reload();
    assert.equal((await (await get(kiosk, '/kiosk/status')).json()).status, 'standby');
    const knownId = '0762101', unknownId = '0762102';
    const rosterStudent = await post(mentor, '/admin/students', {
      externalId: knownId, firstName: 'Synthetic', lastName: 'Student', preferredName: null, graduationYear: new Date().getFullYear() + 1, active: true,
    });
    assert.equal(rosterStudent.status(), 201);
    assert.equal((await post(system, '/admin/kiosks/' + device.id + '/activate', { expectedActivationId: null })).status(), 200);
    await kioskPage.reload();
    await expect(kioskPage.getByRole('button', { name: 'Scan or use keypad' })).toBeEnabled();
    const { Student, AttendanceSession, KioskTestScan } = db.orm.public;
    const known = await Student.where({ externalId: knownId }).first();
    assert.ok(known);
    async function scanFromBrowser(id, outcome) {
      const submitted = kioskPage.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/kiosk/attendance/barcode'
        && r.request().method() === 'POST' && r.request().postDataJSON()?.externalId === id);
      await kioskPage.keyboard.type(id);
      await kioskPage.keyboard.press('Enter');
      const response = await submitted;
      assert.equal(response.status(), 200);
      const data = await response.json();
      assert.equal(data.outcome, outcome);
      await expect(kioskPage.locator('.kiosk-attendance-toast[data-outcome='+outcome+']')).toBeVisible();
      return data;
    }
    assert.equal((await scanFromBrowser(knownId, 'checked_in')).detailsPending, false);
    const rosterEntry = kioskPage.locator('.kiosk-roster-entry').filter({ hasText: /^Synthetic Student$/ });
    await expect(rosterEntry).toBeVisible();
    await kioskPage.reload();
    await expect(rosterEntry).toBeVisible();
    await expect(kioskPage.getByRole('button', { name: 'Scan or use keypad' })).toBeEnabled();
    // The scanner intentionally rejects a repeated scan inside this window.
    await new Promise(resolve => setTimeout(resolve, duplicateScanMs + 100));
    await scanFromBrowser(knownId, 'checked_out');
    const completed = await AttendanceSession.where({ studentId: known.id }).first();
    assert.ok(completed?.checkOutAt && completed.creditedMs > 0n);

    for (const digit of unknownId) await kioskPage.keyboard.press('Numpad' + digit);
    await expect(kioskPage.getByRole('textbox', { name: 'Student ID' })).toHaveValue(unknownId);
    await kioskPage.keyboard.press('NumpadEnter');
    await expect(kioskPage.getByText('Confirm student', { exact: true })).toBeVisible();
    await expect(kioskPage.getByText('ID ••••' + unknownId.slice(-4), { exact: true })).toBeVisible();
    await expect(kioskPage.getByRole('button', { name: 'Confirm', exact: true })).toBeEnabled();
    assert.equal(await Student.where({ externalId: unknownId }).first(), null);
    const confirmed = kioskPage.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/kiosk/attendance/manual/confirm'
      && r.request().method() === 'POST' && r.request().postDataJSON()?.externalId === unknownId);
    await kioskPage.keyboard.press('NumpadEnter');
    const manualReceipt = await confirmed;
    assert.equal(manualReceipt.status(), 200);
    const manualResult = await manualReceipt.json();
    assert.equal(manualResult.outcome, 'checked_in');
    assert.equal(manualResult.detailsPending, true);
    await expect(kioskPage.locator('.kiosk-attendance-toast[data-outcome="checked_in"]')).toBeVisible();
    const provisional = await Student.where({ externalId: unknownId }).first();
    assert.ok(provisional && provisional.firstName === null);
    assert.equal((await AttendanceSession.where({ studentId: provisional.id }).all()).length, 1);
    assert.equal((await KioskTestScan.where({ deviceId: device.id }).all()).length, 0);

    // Seed an earlier open session to exercise the Central-day Pending rule
    // without changing the system clock or rewriting a real kiosk event.
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const missed = await AttendanceSession.create({
      studentId: known.id, meetingDay: meetingDay(yesterday), checkInAt: yesterday, openSlot: 'open',
    });
    const pending = await get(mentor, '/admin/attendance/reviews');
    assert.equal(pending.status(), 200);
    assert.ok((await pending.json()).reviews.some(row => row.id === missed.id));
    await mentorPage.goto(origin + '/admin/?view=reviews');
    await expect(mentorPage.getByText('Synthetic Student', { exact: true })).toBeVisible();
    const reportFilter = { search: 'Synthetic Student', status: 'active', sort: 'name', page: 1,
      attendance: { from: meetingDay(yesterday), to: meetingDay(new Date()) } };
    const hours = await post(mentor, '/admin/students/search', reportFilter);
    assert.equal(hours.status(), 200);
    const totals = (await hours.json()).students.find(row => row.id === known.id);
    assert.ok(totals?.completedMs > 0 && totals.pendingCount === 1);

    // Complete one real review through the mentor UI, not a mocked response.
    // Confirm the credit reaches the combined Students roster and the original check-in is retained.
    const review = mentorPage.getByRole('button', { name: 'Approve', exact: true });
    await expect(review).toBeVisible();
    await review.click();
    const reviewDialog = mentorPage.getByRole('dialog', { name: 'Approve hours' });
    await expect(reviewDialog).toBeVisible();
    const approved = mentorPage.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/admin/attendance/reviews'
      && r.request().method() === 'POST' && r.request().postDataJSON()?.sessionIds?.includes(missed.id));
    await reviewDialog.getByRole('button', { name: 'Approve 1 hour', exact: true }).click();
    const approvalReceipt = await approved;
    assert.equal(approvalReceipt.status(), 200);
    assert.equal((await approvalReceipt.json()).resolved, 1);
    // The modal hides background controls from accessible queries before the save completes.
    await expect(reviewDialog).toBeHidden();
    await expect(review).toHaveCount(0);
    const afterReview = await post(mentor, '/admin/students/search', reportFilter);
    assert.equal(afterReview.status(), 200);
    const credited = (await afterReview.json()).students.find(row => row.id === known.id);
    assert.equal(credited?.approvedMs, 3_600_000);
    assert.equal(credited?.pendingCount, 0);
    assert.equal(credited?.completedMs, totals.completedMs);
    assert.equal(credited?.totalMs, totals.completedMs + 3_600_000);
    const original = await AttendanceSession.where({id:missed.id}).first();
    assert.equal(original?.checkInAt.toISOString(), yesterday.toISOString());
    assert.equal(original?.checkOutAt, null);
    console.log('Full-stack sandbox passed: roles, pairing, regular check-in/checkout, keypad entry, persistence, Pending approval and combined student hours.');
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
