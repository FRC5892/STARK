import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { request } from 'node:http';
import { randomBytes } from 'node:crypto';
import nock from 'nock';
import { createDatabase } from '../apps/server/dist/database.js';
import { createApp } from '../apps/server/dist/app.js';
import { createHumanAuth } from '../apps/server/dist/human-auth.js';

const origin = 'http://localhost:3000';
const email = 'synthetic-stark-oauth@gmail.com';
const subject = 'synthetic-oauth-subject';
const config = { origin, clientId:'synthetic-client', clientSecret:'synthetic-secret',
  sessionSecret:randomBytes(32).toString('base64url'), bootstrapEmail:email };

function send(server, path, { cookie, method='GET', requestOrigin, host='localhost:3000' } = {}) {
  return new Promise((resolve, reject) => {
    const headers = { host, ...(cookie ? {cookie} : {}), ...(requestOrigin ? {origin:requestOrigin} : {}) };
    const req = request({ host:'127.0.0.1', port:server.address().port, path, method, headers }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => resolve({ status:res.statusCode, headers:res.headers, body }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end();
  });
}

function sessionCookie(response) { return response.headers['set-cookie']?.[0]?.split(';')[0]; }

test('OAuth state, PKCE, verified profile, session persistence, revocation and CSRF', async () => {
  assert.ok(process.env.DATABASE_URL, 'Use a disposable test database');
  const db = createDatabase(process.env.DATABASE_URL);
  let server, auth, fixtureStarted = false;
  async function start() {
    auth = createHumanAuth(db, process.env.DATABASE_URL, config);
    server = createApp({ checkDatabase:async()=>{}, version:'test', assetsRoot:'/nonexistent', humanAuth:auth.router }).listen(0, '127.0.0.1');
    await once(server, 'listening');
  }
  async function stop() {
    if (server) await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
    if (auth) await auth.close();
    auth = undefined; server = undefined;
  }
  try {
    assert.equal(await db.orm.public.User.select('id').first(), null);
    assert.equal(await db.orm.public.AuthBootstrap.select('id').first(), null);
    assert.equal(await db.orm.public.UserSession.select('sid').first(), null);
    fixtureStarted = true;
    // Prevent real requests to Google; only the precise synthetic token/profile exchanges are allowed.
    nock.disableNetConnect();
    nock.enableNetConnect('127.0.0.1');
    await start();
    assert.equal((await send(server,'/api/v1/auth/me')).status, 401);
    assert.equal((await send(server,'/api/v1/auth/me',{host:'example.test'})).status, 421);
    const deniedStart = await send(server,'/api/v1/auth/google');
    const denied = await send(server,'/api/v1/auth/google/callback?code=synthetic&state=wrong',{cookie:sessionCookie(deniedStart)});
    assert.equal(denied.status,302);
    assert.equal(denied.headers.location,'/admin/?auth=denied');

    const login = await send(server,'/api/v1/auth/google');
    assert.equal(login.status,302);
    const url = new URL(login.headers.location);
    assert.equal(url.origin,'https://accounts.google.com');
    assert.equal(url.searchParams.get('redirect_uri'),origin+'/api/v1/auth/google/callback');
    assert.equal(url.searchParams.get('code_challenge_method'),'S256');
    assert.ok(url.searchParams.get('state'));
    assert.match(login.headers['set-cookie'][0],/HttpOnly/i);
    assert.match(login.headers['set-cookie'][0],/SameSite=Lax/i);

    const token = nock('https://www.googleapis.com').post('/oauth2/v4/token', body =>
      Boolean(body.code_verifier && body.code === 'synthetic'))
      .reply(200,{access_token:'synthetic-access',token_type:'Bearer'});
    const userinfo = nock('https://www.googleapis.com').get('/oauth2/v3/userinfo')
      .query(true).reply(200,{sub:subject,email,email_verified:true,name:'Synthetic OAuth'});
    const callback = await send(server,'/api/v1/auth/google/callback?code=synthetic&state='+encodeURIComponent(url.searchParams.get('state')),{cookie:sessionCookie(login)});
    assert.equal(callback.status,303,callback.body);
    assert.equal(callback.headers.location,'/admin/');
    assert.ok(token.isDone() && userinfo.isDone());
    const cookie = sessionCookie(callback);
    assert.ok(cookie && cookie !== sessionCookie(login),'Session ID must rotate at login');
    assert.equal((await send(server,'/api/v1/auth/me',{cookie:sessionCookie(login)})).status,401);

    await stop(); await start(); // same DB and secret, new server/store instances
    const me = await send(server,'/api/v1/auth/me',{cookie});
    assert.equal(me.status,200);
    assert.equal(me.headers['cache-control'],'no-store');
    const { user } = JSON.parse(me.body);
    assert.equal(user.email,email);
    assert.equal(user.role,'SYSTEM_ADMIN');
    assert.deepEqual(Object.keys(user).sort(),['displayName','email','id','role']);
    assert.equal((await send(server,'/api/v1/auth/logout',{cookie,method:'POST',requestOrigin:'https://wrong.example'})).status,403);
    assert.equal((await send(server,'/api/v1/auth/me',{cookie})).status,200);
    await db.orm.public.User.where({id:user.id}).update({active:false});
    assert.equal((await send(server,'/api/v1/auth/me',{cookie})).status,401);
    const logout = await send(server,'/api/v1/auth/logout',{cookie,method:'POST',requestOrigin:origin});
    assert.equal(logout.status,204);
    assert.equal((await send(server,'/api/v1/auth/me',{cookie})).status,401);
  } finally {
    await stop();
    nock.cleanAll(); nock.enableNetConnect();
    try {
      if (fixtureStarted) {
        const user = await db.orm.public.User.where({email}).first();
        if (user) {
          await db.orm.public.SecurityAudit.where({actorId:user.id}).deleteAll();
          await db.orm.public.User.where({id:user.id}).delete();
        }
        await db.orm.public.AuthBootstrap.where({id:'initial-admin'}).delete();
        // The test requires an initially empty session table in a disposable DB.
        await db.orm.public.UserSession.where({}).deleteAll();
      }
    } finally { await db.close(); }
  }
});
