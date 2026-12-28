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
    assert.equal(await db.orm.public.KioskDevice.select('id').first(),null);
    assert.equal(await db.orm.public.KioskPairing.select('id').first(),null);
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

    const login = await send(server,'/api/v1/auth/google?remember=true'); // GET cannot opt in
    assert.equal(login.status,302);
    const url = new URL(login.headers.location);
    assert.equal(url.origin,'https://accounts.google.com');
    assert.equal(url.searchParams.get('redirect_uri'),origin+'/api/v1/auth/google/callback');
    assert.equal(url.searchParams.get('code_challenge_method'),'S256');
    assert.equal(url.searchParams.has('prompt'),false,'Do not force the Google account picker');
    assert.ok(url.searchParams.get('state'));
    assert.match(login.headers['set-cookie'][0],/HttpOnly/i);
    assert.match(login.headers['set-cookie'][0],/SameSite=Lax/i);

    const token = nock('https://www.googleapis.com').post('/oauth2/v4/token', body =>
      Boolean(body.code_verifier && body.code === 'synthetic'))
      .reply(200,{access_token:'synthetic-access',token_type:'Bearer'});
    const userinfo = nock('https://www.googleapis.com').get('/oauth2/v3/userinfo')
      .query(true).reply(200,{sub:subject,email,email_verified:true,name:'Synthetic OAuth'});
    const beforeSignIn = Date.now();
    const callback = await send(server,'/api/v1/auth/google/callback?code=synthetic&state='+encodeURIComponent(url.searchParams.get('state')),{cookie:sessionCookie(login)});
    assert.equal(callback.status,303,callback.body);
    assert.equal(callback.headers.location,'/admin/');
    assert.ok(token.isDone() && userinfo.isDone());
    const cookie = sessionCookie(callback);
    assert.ok(cookie && cookie !== sessionCookie(login),'Session ID must rotate at login');
    const signedCookie = decodeURIComponent(cookie.slice(cookie.indexOf('=') + 1));
    const sid = signedCookie.slice(2,signedCookie.lastIndexOf('.'));
    const expiresAt = response => Date.parse(/; Expires=([^;]+)/i.exec(response.headers['set-cookie'][0])?.[1] ?? '');
    const ttl = 24 * 60 * 60 * 1000;
    const cookieExpiry = expiresAt(callback);
    assert.ok(cookieExpiry >= beforeSignIn + ttl - 1000 && cookieExpiry <= Date.now() + ttl,
      'Authenticated cookie must expire 24 hours after sign-in');
    assert.ok(cookieExpiry - expiresAt(login) >= 15 * 60 * 60 * 1000,
      'Pre-sign-in cookie must not receive the authenticated lifetime');
    const storedSession = () => db.orm.public.UserSession.where({sid}).select('expire').first();
    const storedExpiry = new Date((await storedSession())?.expire).getTime();
    assert.ok(Math.abs(storedExpiry - cookieExpiry) <= 2000,'Cookie and PostgreSQL session should have the same deadline');
    assert.equal((await send(server,'/api/v1/auth/me',{cookie:sessionCookie(login)})).status,401);

    await stop(); await start(); // same DB and secret, new server/store instances
    const me = await send(server,'/api/v1/auth/me',{cookie});
    assert.equal(me.status,200);
    assert.equal(me.headers['cache-control'],'no-store');
    assert.equal(me.headers['set-cookie'],undefined,'Normal reads must not renew the cookie');
    assert.equal(new Date((await storedSession())?.expire).getTime(),storedExpiry,'Normal reads must not extend the stored session');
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
    async function signIn(accountEmail, accountSubject, remember=false) {
      const start = await send(server,'/api/v1/auth/google',remember?{method:'POST',requestOrigin:origin}:{});
      assert.equal(start.status,302);
      const state = new URL(start.headers.location).searchParams.get('state');
      nock('https://www.googleapis.com').post('/oauth2/v4/token').reply(200,{access_token:'synthetic-access',token_type:'Bearer'});
      nock('https://www.googleapis.com').get('/oauth2/v3/userinfo').query(true)
        .reply(200,{sub:accountSubject,email:accountEmail,email_verified:true,name:'Synthetic staff'});
      const startedAt = Date.now();
      const response = await send(server,'/api/v1/auth/google/callback?code=synthetic&state='+encodeURIComponent(state),{cookie:sessionCookie(start)});
      assert.equal(response.status,303,response.body);
      const authenticatedCookie = sessionCookie(response);
      if (remember) {
        const deadline = expiresAt(response);
        assert.ok(deadline >= startedAt + 7 * ttl - 1000 && deadline <= Date.now() + 7 * ttl);
        const signed = decodeURIComponent(authenticatedCookie.slice(authenticatedCookie.indexOf('=') + 1));
        const rememberedSid = signed.slice(2,signed.lastIndexOf('.'));
        const stored = () => db.orm.public.UserSession.where({sid:rememberedSid}).select('expire').first();
        const expiry = new Date((await stored())?.expire).getTime();
        assert.ok(Math.abs(expiry - deadline) <= 2000);
        const identity = await send(server,'/api/v1/auth/me',{cookie:authenticatedCookie});
        assert.equal(identity.status,200);
        assert.equal(identity.headers['set-cookie'],undefined);
        assert.equal(new Date((await stored())?.expire).getTime(),expiry);
      }
      return authenticatedCookie;
    }
    for (const requestOrigin of [undefined, 'null', 'https://wrong.example']) {
      assert.equal((await send(server,'/api/v1/auth/google',{method:'POST',requestOrigin})).status,403);
    }
    const rememberCookie = await signIn(email,subject,true);
    assert.equal((await send(server,'/api/v1/auth/logout',{method:'POST',requestOrigin:origin,cookie:rememberCookie})).status,204);
    assert.equal((await send(server,'/api/v1/auth/me',{cookie:rememberCookie})).status,401);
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
    const roster='/api/v1/admin/students';
    const synthetic={externalId:'000987654321',firstName:'Synthetic',lastName:'Student',preferredName:'Test',graduationYear:2028,active:true};
    assert.equal((await send(server,roster)).status,401);
    assert.equal((await send(server,roster,{...mentorOptions,method:'POST',requestOrigin:'https://wrong.example',body:synthetic})).status,403);
    assert.equal((await send(server,roster,{...mentorOptions,method:'POST',body:{...synthetic,externalId:123}})).status,400);
    const created=await send(server,roster,{...mentorOptions,method:'POST',body:synthetic});
    assert.equal(created.status,201,created.body);
    const student=JSON.parse(created.body).student;
    assert.equal(student.externalId,synthetic.externalId);
    const read=await send(server,roster,requestOptions);
    assert.equal(read.status,200);
    assert.equal(read.headers['cache-control'],'no-store');
    assert.ok(JSON.parse(read.body).students.some(s=>s.id===student.id));
    assert.ok(!read.body.includes(synthetic.externalId));
    assert.equal((await send(server,roster+'/search',{method:'POST',body:{}})).status,401);
    const searched=await send(server,roster+'/search',{...mentorOptions,method:'POST',body:{search:synthetic.externalId,status:'active',sort:'name',page:1}});
    assert.equal(searched.status,200,searched.body);
    assert.equal(JSON.parse(searched.body).matched,1);
    assert.equal(JSON.parse(searched.body).students[0].externalId,'••••4321');
    assert.ok(!searched.body.includes(synthetic.externalId));
    const single=await send(server,roster+'/'+student.id,mentorOptions);
    assert.equal(single.status,200);
    assert.equal(JSON.parse(single.body).student.externalId,synthetic.externalId);

    assert.equal((await send(server,roster,{...requestOptions,method:'POST',body:synthetic})).status,409);
    const corrected={...synthetic,externalId:'000987654322',lastName:'Corrected',active:false,expectedUpdatedAt:student.updatedAt};
    const changed=await send(server,roster+'/'+student.id,{...requestOptions,method:'PATCH',body:corrected});
    assert.equal(changed.status,200,changed.body);
    const after=JSON.parse(changed.body).student;
    assert.equal(after.id,student.id);
    assert.equal(after.externalId,corrected.externalId);
    assert.equal(after.active,false);
    assert.equal((await send(server,roster+'/'+student.id,{...mentorOptions,method:'PATCH',body:corrected})).status,409);
    const history=await send(server,roster+'/'+student.id+'/audit',mentorOptions);
    assert.equal(history.status,200,history.body);
    const studentLogs=JSON.parse(history.body).logs;
    assert.equal(studentLogs.length,2);
    assert.ok(studentLogs.some(a=>a.action==='CREATED'&&a.actorId===mentor.id&&a.after.externalId===synthetic.externalId));
    assert.ok(studentLogs.some(a=>a.action==='DEACTIVATED'&&a.actorId===user.id&&a.before.lastName===synthetic.lastName&&a.after.lastName==='Corrected'));
    assert.equal((await send(server,roster+'/'+student.id,{...requestOptions,method:'DELETE'})).status,404);
    // Equal timestamps exercise the deterministic ID tie-breaker, and more
    // than the old 100-row cap proves that earlier records remain reachable.
    for(let i=0;i<105;i++)await db.orm.public.StudentAudit.create({
      studentId:student.id,actorId:mentor.id,action:'PAGING_FIXTURE',before:null,after:studentLogs[0].after,
      occurredAt:new Date('2025-01-01T00:00:00.000Z'),
    });
    const visited=[];
    for(let page=1;page<=5;page++){
      const response=await send(server,roster+'/'+student.id+'/audit?page='+page,mentorOptions);
      assert.equal(response.status,200,response.body);
      const result=JSON.parse(response.body);
      assert.equal(result.hasMore,page<5);
      assert.equal(result.logs.length,page<5?25:7);
      visited.push(...result.logs.map(log=>log.id));
    }
    assert.equal(new Set(visited).size,107);
    assert.equal((await send(server,roster+'/'+student.id+'/audit?page=100001',mentorOptions)).status,400);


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

    // Browser-bound kiosk pairing and explicit activation switching.
    const kiosk='/api/v1/kiosk', devices='/api/v1/admin/kiosks';
    const post=(path,opts={},body)=>send(server,path,{...opts,method:'POST',requestOrigin:origin,body});
    assert.equal((await send(server,devices,demoted)).status,403);
    assert.equal((await send(server,devices)).status,401);
    assert.equal((await send(server,kiosk+'/pair/start',{method:'POST'})).status,403);
    assert.equal(JSON.parse((await send(server,kiosk+'/status')).body).status,'unpaired');
    async function pairDevice(label) {
      const start=await post(kiosk+'/pair/start');
      assert.equal(start.status,200,start.body);
      assert.match(start.headers['set-cookie'][0],/HttpOnly/i);
      assert.match(start.headers['set-cookie'][0],/SameSite=Strict/i);
      const pairCookie=sessionCookie(start), {code}=JSON.parse(start.body);
      assert.match(code,/^[0-9A-F]{10}$/);
      assert.equal((await post(kiosk+'/pair/claim',{cookie:pairCookie})).status,202);
      assert.equal((await post(devices+'/pair',demoted,{code,label})).status,403);
      const approved=await post(devices+'/pair',remaining,{code,label});
      assert.equal(approved.status,201,approved.body);
      const device=JSON.parse(approved.body).device;
      assert.equal(device.status,'standby');
      assert.equal((await post(devices+'/pair',remaining,{code,label})).status,409);
      assert.equal((await post(kiosk+'/pair/claim')).status,409);
      const claim=await post(kiosk+'/pair/claim',{cookie:pairCookie});
      assert.equal(claim.status,200,claim.body);
      assert.match(claim.headers['set-cookie'][0],/HttpOnly/i);
      const deviceCookie=sessionCookie(claim);
      assert.equal((await send(server,devices,{cookie:deviceCookie})).status,401);
      assert.equal((await send(server,roster,{cookie:deviceCookie})).status,401);
      const status=await send(server,kiosk+'/status',{cookie:deviceCookie});
      assert.equal(JSON.parse(status.body).status,'standby');
      assert.equal(status.headers['cache-control'],'no-store');
      assert.ok(!status.body.includes('credentialHash'));
      return {id:device.id,cookie:deviceCookie};
    }
    const pi=await pairDevice('Synthetic Pi'), phone=await pairDevice('Synthetic phone');
    // Public status traffic cannot consume any registered device's budget.
    for(let i=0;i<301;i++)assert.equal((await send(server,kiosk+'/status')).status,200);
    assert.equal((await send(server,kiosk+'/status',{cookie:pi.cookie})).status,200);
    assert.equal((await send(server,kiosk+'/status',{cookie:phone.cookie})).status,200);


    // Check the production router through HTTP with real server-side sessions.
    // Only invalid bodies are sent for writes here: 400 means the caller got
    // past the guards, without changing anything. Valid writes are covered below
    // and by the roster and staff workflows above.
    const integrationHours='/api/v1/admin/integrations/attendance/hours';
    const hoursRange='?from=2026-12-01&to=2026-12-19';
    const protectedRoutes = [
      {method:'GET',path:'/api/v1/auth/me',mentor:true},
      {method:'GET',path:'/api/v1/admin/attendance/reports?from=2026-12-01&to=2026-12-19',mentor:true},
      {method:'GET',path:'/api/v1/admin/attendance/reviews',mentor:true},
      {method:'GET',path:'/api/v1/admin/attendance/reviews/count',mentor:true},
      {method:'POST',path:'/api/v1/admin/attendance/reviews',mentor:true},
      {method:'GET',path:roster,mentor:true},
      {method:'GET',path:roster+'/'+student.id,mentor:true},
      {method:'GET',path:roster+'/'+student.id+'/audit',mentor:true},
      {method:'GET',path:roster+'/'+student.id+'/audit?page=2',mentor:true},
      {method:'GET',path:'/api/v1/admin/enrollment/history?page=2',mentor:true},
      {method:'POST',path:roster,mentor:true},
      {method:'PATCH',path:roster+'/'+student.id,mentor:true},
      {method:'GET',path:staffPath,mentor:false},
      {method:'GET',path:'/api/v1/admin/security-logs',mentor:false},
      {method:'GET',path:'/api/v1/admin/security-logs?page=2',mentor:false},
      {method:'POST',path:staffPath,mentor:false},
      {method:'PATCH',path:staffPath+'/'+user.id,mentor:false},
      {method:'GET',path:devices,mentor:false},
      {method:'GET',path:devices+'/audit',mentor:false},
      {method:'GET',path:devices+'/audit?page=2',mentor:false},
      {method:'POST',path:devices+'/pair',mentor:false},
      {method:'PATCH',path:devices+'/'+pi.id,mentor:false},
      ...['activate','deactivate','revoke','test'].map(command=>({
        method:'POST',path:devices+'/'+pi.id+'/'+command,mentor:false,
      })),
    ];
    const callers = [
      {label:'signed out',cookie:undefined},
      {label:'revoked human session',cookie:mentorCookie},
      {label:'paired kiosk',cookie:pi.cookie},
      {label:'mentor',cookie:demoted.cookie},
      {label:'system administrator',cookie:remaining.cookie},
    ];
    for (const route of protectedRoutes) {
      const isWrite = route.method!=='GET';
      const request = {method:route.method,requestOrigin:origin,...(isWrite?{body:{}}:{})};
      for (const caller of callers) {
        const authError = !caller.cookie || caller.label==='revoked human session' || caller.label==='paired kiosk'
          ? 'not_authenticated'
          : caller.label==='mentor' && !route.mentor ? 'forbidden' : null;
        const error = authError ?? (isWrite ? 'invalid_input' : null);
        const status = authError==='not_authenticated'?401:authError==='forbidden'?403:isWrite?400:200;
        const label = route.method+' '+route.path+' as '+caller.label;
        const response = await send(server,route.path,{...request,cookie:caller.cookie});
        assert.equal(response.status,status,label);
        assert.equal(response.headers['cache-control'],'no-store',label);
        if (error) assert.equal(JSON.parse(response.body).error,error,label);
      }
      const wrongHost = await send(server,route.path,{...request,cookie:remaining.cookie,host:'example.test'});
      assert.equal(wrongHost.status,421,route.method+' '+route.path+' on wrong host');
      assert.equal(JSON.parse(wrongHost.body).error,'wrong_origin');
      if (!isWrite) continue;
      for (const requestOrigin of [undefined,'null','https://wrong.example']) {
        const blocked = await send(server,route.path,{...request,cookie:remaining.cookie,requestOrigin});
        assert.equal(blocked.status,403,route.method+' '+route.path+' origin '+requestOrigin);
        assert.equal(JSON.parse(blocked.body).error,'invalid_origin');
      }
    }

    for(const requester of [{},remaining]){
      assert.equal((await send(server,integrationHours+hoursRange,requester)).status,404);
      assert.equal((await send(server,integrationHours+hoursRange,{...requester,method:'POST'})).status,404);
    }

    // A human sign-in cannot stand in for a browser-bound device credential.
    assert.deepEqual(JSON.parse((await send(server,kiosk+'/status',remaining)).body),{status:'unpaired'});
    assert.equal((await post(kiosk+'/pair/claim',remaining)).status,409);
    assert.equal((await send(server,kiosk+'/pair/claim',{method:'POST'})).status,403);

    // Expired codes cannot be approved.
    const expired=await post(kiosk+'/pair/start');
    const expiredCode=JSON.parse(expired.body).code;
    const { createHash }=await import('node:crypto');
    const expiredHash=createHash('sha256').update(expiredCode).digest('hex');
    await db.orm.public.KioskPairing.where({codeHash:expiredHash}).updateFirst({expiresAt:new Date(0)});
    assert.equal((await post(devices+'/pair',remaining,{code:expiredCode,label:'Expired'})).status,409);
    const change=(device,expectedActivationId,command='activate')=>post(devices+'/'+device.id+'/'+command,remaining,{expectedActivationId});
    const contenders=await Promise.all([change(pi,null),change(phone,null)]);
    assert.deepEqual(contenders.map(r=>r.status),[200,200]);
    const open=id=>db.orm.public.KioskActivation.where({deviceId:id,openSlot:'active'}).first();
    const piActive=await open(pi.id), phoneActive=await open(phone.id);
    assert.notEqual(piActive.id,phoneActive.id);
    const listing=JSON.parse((await send(server,devices,remaining)).body).devices;
    for(const [device,activation] of [[pi,piActive],[phone,phoneActive]]){
      const listed=listing.find(entry=>entry.id===device.id);
      assert.equal(listed.status,'active');
      assert.equal(listed.activation.id,activation.id);
      assert.equal(JSON.parse((await send(server,kiosk+'/status',{cookie:device.cookie})).body).device.activation.id,activation.id);
    }
    // Neither a stale edit nor another device's activation may change a kiosk.
    assert.equal((await change(phone,piActive.id,'deactivate')).status,409);
    await assert.rejects(db.orm.public.KioskActivation.create({deviceId:phone.id,openSlot:'active',openedById:user.id}));
    assert.equal((await change(pi,piActive.id,'deactivate')).status,200);
    assert.equal(await open(pi.id),null);
    assert.equal((await open(phone.id)).id,phoneActive.id);
    const reenable=await Promise.all([change(pi,null),change(pi,null)]);
    assert.deepEqual(reenable.map(r=>r.status).sort(),[200,409]);
    const again=await open(pi.id);
    assert.notEqual(again.id,piActive.id);
    assert.equal((await change(pi,piActive.id,'revoke')).status,409);
    await stop();await start();
    assert.equal(JSON.parse((await send(server,kiosk+'/status',{cookie:pi.cookie})).body).device.activation.id,again.id);
    assert.equal(JSON.parse((await send(server,kiosk+'/status',{cookie:phone.cookie})).body).device.activation.id,phoneActive.id);
    assert.equal((await send(server,devices+'/'+phone.id,{...remaining,method:'PATCH',body:{label:'Renamed phone'}})).status,200);
    assert.equal((await change(pi,again.id,'revoke')).status,200);
    assert.equal(JSON.parse((await send(server,kiosk+'/status',{cookie:pi.cookie})).body).status,'unpaired');
    assert.equal(await open(pi.id),null);
    assert.equal((await open(phone.id)).id,phoneActive.id);
    const kioskAudit=JSON.parse((await send(server,devices+'/audit',remaining)).body).logs;
    const kioskAdmin=JSON.parse((await send(server,'/api/v1/auth/me',remaining)).body).user;
    const renamed=kioskAudit.find(log=>log.action==='KIOSK_RENAMED');
    assert.equal(renamed.actorId,kioskAdmin.id);
    assert.equal(renamed.actor,kioskAdmin.displayName??kioskAdmin.email);
    for(const action of ['KIOSK_REGISTERED','KIOSK_ACTIVATED','KIOSK_ACTIVATION_CLOSED','KIOSK_RENAMED','KIOSK_REVOKED'])assert.ok(kioskAudit.some(log=>log.action===action),action);
    const logout = await send(server,'/api/v1/auth/logout',{cookie,method:'POST',requestOrigin:origin});
    assert.equal(logout.status,204);
    assert.equal((await send(server,'/api/v1/auth/me',{cookie})).status,401);
  } finally {
    await stop();
    nock.cleanAll(); nock.enableNetConnect();
    try {
      if (fixtureStarted) {
        await db.orm.public.KioskAudit.where({}).deleteAll();
        await db.orm.public.KioskActivation.where({}).deleteAll();
        await db.orm.public.KioskPairing.where({}).deleteAll();
        await db.orm.public.KioskDevice.where({}).deleteAll();
        await db.orm.public.StudentAudit.where({}).deleteAll();
        await db.orm.public.Student.where({externalId:'000987654321'}).deleteAll();
        await db.orm.public.Student.where({externalId:'000987654322'}).deleteAll();
        await db.orm.public.SecurityAudit.where({}).deleteAll();
        for (const fixtureEmail of [email,'synthetic-stark-mentor@gmail.com','synthetic-stark-invited@gmail.com']) {
          await db.orm.public.User.where({email:fixtureEmail}).deleteFirst();
        }
        await db.orm.public.AuthBootstrap.where({id:'initial-admin'}).deleteFirst();
        // The test requires an initially empty session table in a disposable DB.
        await db.orm.public.UserSession.where({}).deleteAll();
      }
    } finally { await db.close(); }
  }
});
