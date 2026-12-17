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

function send(server, path, { cookie, method='GET', requestOrigin, host='localhost:3000', body } = {}) {
  return new Promise((resolve, reject) => {
    const headers = { host, ...(cookie ? {cookie} : {}), ...(requestOrigin ? {origin:requestOrigin} : {}), ...(body ? {'content-type':'application/json'} : {}) };
    const req = request({ host:'127.0.0.1', port:server.address().port, path, method, headers }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => resolve({ status:res.statusCode, headers:res.headers, body }));
      res.on('error', reject);
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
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
    const staffPath = '/api/v1/admin/users';
    const requestOptions = {cookie, requestOrigin:origin};
    const mentorEmail = 'synthetic-stark-mentor@gmail.com';
    const invitedEmail = 'synthetic-stark-invited@gmail.com';
    async function signIn(accountEmail, accountSubject) {
      const start = await send(server,'/api/v1/auth/google');
      const state = new URL(start.headers.location).searchParams.get('state');
      nock('https://www.googleapis.com').post('/oauth2/v4/token').reply(200,{access_token:'synthetic-access',token_type:'Bearer'});
      nock('https://www.googleapis.com').get('/oauth2/v3/userinfo').query(true)
        .reply(200,{sub:accountSubject,email:accountEmail,email_verified:true,name:'Synthetic staff'});
      const response = await send(server,'/api/v1/auth/google/callback?code=synthetic&state='+encodeURIComponent(state),{cookie:sessionCookie(start)});
      assert.equal(response.status,303,response.body);
      return sessionCookie(response);
    }
    assert.equal((await send(server,staffPath)).status,401);
    assert.equal((await send(server,staffPath,{cookie,host:'example.test'})).status,421);
    assert.equal((await send(server,staffPath,{cookie,method:'POST',body:{email:mentorEmail,role:'MENTOR'}})).status,403);
    const list = await send(server,staffPath,{cookie});
    assert.equal(list.status,200);
    assert.equal(list.headers['cache-control'],'no-store');
    assert.equal(JSON.parse(list.body).users[0].bound,true);
    assert.ok(!list.body.includes(subject),'Do not expose Google subject');
    const added = await send(server,staffPath,{...requestOptions,method:'POST',body:{email:mentorEmail.toUpperCase(),role:'MENTOR'}});
    assert.equal(added.status,201,added.body);
    const mentor = JSON.parse(added.body).user;
    assert.equal(mentor.email,mentorEmail);
    assert.equal(mentor.bound,false);
    const update = (id, body, opts=requestOptions) => send(server,staffPath+'/'+id,{...opts,method:'PATCH',body});
    assert.equal((await send(server,staffPath,{...requestOptions,method:'POST',body:{email:mentorEmail,role:'MENTOR'}})).status,409);
    assert.equal((await send(server,staffPath,{...requestOptions,method:'POST',body:{email:invitedEmail,role:'SYSTEM_ADMIN'}})).status,201);
    assert.equal((await update(user.id,{active:false})).status,409); // unbound invitation cannot protect last admin
    assert.equal((await update(user.id,{role:'MENTOR'})).status,409);
    const mentorCookie = await signIn(mentorEmail,'synthetic-mentor-subject');
    const mentorOptions = {cookie:mentorCookie,requestOrigin:origin};
    assert.equal((await send(server,staffPath,mentorOptions)).status,403);
    assert.equal((await send(server,'/api/v1/admin/security-logs',mentorOptions)).status,403);
    assert.equal((await update(mentor.id,{role:'SYSTEM_ADMIN'},mentorOptions)).status,403);
    assert.equal((await update(mentor.id,{active:false})).status,200);
    assert.equal((await send(server,'/api/v1/auth/me',mentorOptions)).status,401);
    assert.equal((await update(mentor.id,{active:true})).status,200);
    assert.equal((await send(server,'/api/v1/auth/me',mentorOptions)).status,401); // reactivation needs fresh sign-in
    const newMentorCookie=await signIn(mentorEmail,'synthetic-mentor-subject');
    const newMentorOptions={cookie:newMentorCookie,requestOrigin:origin};
    assert.equal((await update(mentor.id,{role:'SYSTEM_ADMIN'})).status,200);
    assert.equal((await send(server,staffPath,newMentorOptions)).status,200); // existing session sees role update
    const outcomes=await Promise.all([update(user.id,{role:'MENTOR'}),update(mentor.id,{role:'MENTOR'},newMentorOptions)]);
    assert.deepEqual(outcomes.map(o=>o.status).sort(),[200,409]);
    const remaining = outcomes[0].status===200?newMentorOptions:requestOptions;
    const demoted = outcomes[0].status===200?requestOptions:newMentorOptions;
    assert.equal((await send(server,staffPath,demoted)).status,403);
    const audit=await send(server,'/api/v1/admin/security-logs',remaining);
    assert.equal(audit.status,200);
    const logs=JSON.parse(audit.body).logs;
    for(const action of ['USER_ADDED_MENTOR','USER_ADDED_SYSTEM_ADMIN','USER_DEACTIVATED','USER_REACTIVATED','USER_ROLE_MENTOR_TO_SYSTEM_ADMIN','USER_ROLE_SYSTEM_ADMIN_TO_MENTOR']) {
      assert.ok(logs.some(log=>log.action===action),action);
    }
    assert.equal(logs.filter(log=>log.action==='USER_ROLE_SYSTEM_ADMIN_TO_MENTOR').length,1);

    const logout = await send(server,'/api/v1/auth/logout',{cookie,method:'POST',requestOrigin:origin});
    assert.equal(logout.status,204);
    assert.equal((await send(server,'/api/v1/auth/me',{cookie})).status,401);
  } finally {
    await stop();
    nock.cleanAll(); nock.enableNetConnect();
    try {
      if (fixtureStarted) {
        await db.orm.public.SecurityAudit.where({}).deleteAll();
        for (const fixtureEmail of [email,'synthetic-stark-mentor@gmail.com','synthetic-stark-invited@gmail.com']) {
          await db.orm.public.User.where({email:fixtureEmail}).delete();
        }
        await db.orm.public.AuthBootstrap.where({id:'initial-admin'}).delete();
        // The test requires an initially empty session table in a disposable DB.
        await db.orm.public.UserSession.where({}).deleteAll();
      }
    } finally { await db.close(); }
  }
});
