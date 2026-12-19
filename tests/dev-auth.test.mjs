import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { request } from 'node:http';
import { randomBytes } from 'node:crypto';
import { createDatabase } from '../apps/server/dist/database.js';
import { createApp } from '../apps/server/dist/app.js';
import { createHumanAuth, devAuthSubject } from '../apps/server/dist/human-auth.js';

const origin = 'http://localhost:3000';
const admin = 'synthetic-stark-dev-admin@gmail.com';
const mentor = 'synthetic-stark-dev-mentor@gmail.com';
const config = { origin, sessionSecret:randomBytes(32).toString('base64url'), bootstrapEmail:admin, devAuthBypass:true };

function send(server, path, { cookie, method='GET', requestOrigin, body } = {}) {
  return new Promise((resolve, reject) => {
    const headers = { host:'localhost:3000', ...(cookie ? {cookie} : {}), ...(requestOrigin ? {origin:requestOrigin} : {}), ...(body ? {'content-type':'application/json'} : {}) };
    const req = request({ host:'127.0.0.1', port:server.address().port, path, method, headers }, res => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { text += chunk; });
      res.on('end', () => resolve({ status:res.statusCode, headers:res.headers, body:text }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}
const sessionCookie = response => response.headers['set-cookie']?.[0]?.split(';')[0];

test('development bypass signs in approved accounts through normal identity, roles and sessions', async () => {
  assert.ok(process.env.DATABASE_URL, 'Use a disposable test database');
  const db = createDatabase(process.env.DATABASE_URL);
  const auth = createHumanAuth(db, process.env.DATABASE_URL, config);
  const server = createApp({ checkDatabase:async()=>{}, version:'test', assetsRoot:'/nonexistent', humanAuth:auth.router }).listen(0, '127.0.0.1');
  let fixtureStarted = false;
  try {
    await once(server, 'listening');
    assert.equal(await db.orm.public.User.select('id').first(), null);
    assert.equal(await db.orm.public.AuthBootstrap.select('id').first(), null);
    fixtureStarted = true;

    // The callback route does not exist and nothing redirects to Google.
    assert.equal((await send(server,'/api/v1/auth/google/callback?code=x&state=y')).status, 404);
    // Unknown accounts are denied without bootstrapping.
    const unknown = await send(server,'/api/v1/auth/google?email=synthetic-stark-unknown@gmail.com');
    assert.equal(unknown.headers.location, '/admin/?auth=denied');

    const login = await send(server,'/api/v1/auth/google');
    assert.equal(login.status, 303);
    assert.equal(login.headers.location, '/admin/');
    const cookie = sessionCookie(login);
    const me = JSON.parse((await send(server,'/api/v1/auth/me',{cookie})).body).user;
    assert.equal(me.email, admin);
    assert.equal(me.role, 'SYSTEM_ADMIN');
    assert.equal((await db.orm.public.User.where({email:admin}).first()).googleSubject, devAuthSubject(admin));

    // Remembered sign-in still requires an exact-origin POST.
    assert.equal((await send(server,'/api/v1/auth/google',{method:'POST'})).status, 403);
    const remembered = await send(server,'/api/v1/auth/google',{method:'POST',requestOrigin:origin});
    assert.equal(remembered.status, 303);
    const expires = Date.parse(/Expires=([^;]+)/.exec(remembered.headers['set-cookie'][0])[1]);
    assert.ok(expires - Date.now() > 6 * 24 * 60 * 60 * 1000, 'remembered sessions last seven days');

    const approve = await send(server,'/api/v1/admin/users',{cookie,method:'POST',requestOrigin:origin,body:{email:mentor,role:'MENTOR'}});
    assert.ok(approve.status === 200 || approve.status === 201, 'approve mentor: '+approve.status);
    const mentorLogin = await send(server,'/api/v1/auth/google?email='+encodeURIComponent(mentor));
    const mentorMe = JSON.parse((await send(server,'/api/v1/auth/me',{cookie:sessionCookie(mentorLogin)})).body).user;
    assert.equal(mentorMe.role, 'MENTOR');
  } finally {
    await new Promise(resolve => server.close(resolve));
    await auth.close();
    try {
      if (fixtureStarted) {
        await db.orm.public.SecurityAudit.where({}).deleteAll();
        for (const email of [admin, mentor]) await db.orm.public.User.where({email}).deleteFirst();
        await db.orm.public.AuthBootstrap.where({id:'initial-admin'}).deleteFirst();
        await db.orm.public.UserSession.where({}).deleteAll();
      }
    } finally { await db.close(); }
  }
});
