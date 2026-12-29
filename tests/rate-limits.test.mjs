import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { request } from 'node:http';
import { randomBytes } from 'node:crypto';
import { createDatabase } from '../apps/server/dist/database.js';
import { createApp } from '../apps/server/dist/app.js';
import { createHumanAuth, signInStartAggregateLimit } from '../apps/server/dist/human-auth.js';
import { pairStartAggregateLimit } from '../apps/server/dist/kiosk-auth.js';

// Synthetic documentation-range addresses only (RFC 5737).
const origin='http://localhost:3000';
const config={origin,clientId:'synthetic-client',clientSecret:'synthetic-secret',
  sessionSecret:randomBytes(32).toString('base64url'),bootstrapEmail:'synthetic-rate-limit@gmail.com'};
const clientA='203.0.113.10', clientB='198.51.100.20', proxy='192.0.2.1';

function send(server,path,{method='GET',forwardedFor}={}){
  return new Promise((resolve,reject)=>{
    const headers={host:'localhost:3000',...(method==='POST'?{origin}:{}),...(forwardedFor?{'x-forwarded-for':forwardedFor}:{})};
    const req=request({host:'127.0.0.1',port:server.address().port,path,method,headers},res=>{
      res.resume();res.on('end',()=>resolve(res.statusCode));res.on('error',reject);
    });
    req.on('error',reject);req.end();
  });
}
// A started sign-in redirects to Google; a started pairing returns its code.
const success={GET:302,POST:200};
async function exhaust(server,path,method,limit,forwardedFor){
  for(let i=0;i<limit;i++)assert.equal(await send(server,path,{method,forwardedFor}),success[method],'request '+(i+1));
  assert.equal(await send(server,path,{method,forwardedFor}),429);
}
// Distinct synthetic documentation-range addresses (RFC 5737).
const address=i=>['192.0.2.','198.51.100.','203.0.113.'][i%3]+(1+Math.floor(i/3));

test('public sign-in and pairing starts are limited per client, not shared by everyone',async()=>{
  assert.ok(process.env.DATABASE_URL,'Use a disposable test database');
  const db=createDatabase(process.env.DATABASE_URL);
  const servers=[], auths=[];
  async function start(trustedProxyHops){
    const auth=createHumanAuth(db,process.env.DATABASE_URL,config);auths.push(auth);
    const server=createApp({checkDatabase:async()=>{},version:'test',assetsRoot:'/nonexistent',humanAuth:auth.router,trustedProxyHops}).listen(0,'127.0.0.1');
    servers.push(server);await once(server,'listening');
    return server;
  }
  const signIn='/api/v1/auth/google', pair='/api/v1/kiosk/pair/start';
  try{
    // One trusted proxy hop: the proxy appends the real client address, so the
    // last entry identifies the client and anything a client prepends is ignored.
    const behindProxy=await start(1);
    for(const [path,method,limit] of [[signIn,'GET',80],[pair,'POST',30]]){
      await exhaust(behindProxy,path,method,limit,clientA);
      assert.equal(await send(behindProxy,path,{method,forwardedFor:clientB}),success[method],'another client still gets through');
      assert.equal(await send(behindProxy,path,{method,forwardedFor:'198.51.100.99, '+clientA}),429,'a spoofed prefix cannot escape');
    }
    // A port suffix does not make a new client, and every malformed address shares one bucket.
    const portsAndJunk=await start(1);
    await exhaust(portsAndJunk,pair,'POST',30,clientA+':1111');
    assert.equal(await send(portsAndJunk,pair,{method:'POST',forwardedFor:clientA+':2222'}),429);
    assert.equal(await send(portsAndJunk,pair,{method:'POST',forwardedFor:'::ffff:'+clientA}),429);
    const junkStart=await start(1);
    await exhaust(junkStart,pair,'POST',30,'not-an-address');
    assert.equal(await send(junkStart,pair,{method:'POST',forwardedFor:'still-not-an-address'}),429);
    // Many addresses together still hit a generous aggregate ceiling, so public
    // traffic cannot keep taking the lock that check-ins use.
    const aggregate=await start(1);
    for(const [path,method,limit] of [[pair,'POST',pairStartAggregateLimit],[signIn,'GET',signInStartAggregateLimit]]){
      for(let i=0;i<limit;i++)assert.equal(await send(aggregate,path,{method,forwardedFor:address(i)}),success[method],path+' '+(i+1));
      assert.equal(await send(aggregate,path,{method,forwardedFor:address(limit)}),429,path+' aggregate');
    }
    // Default: forwarded headers are ignored, so rotating them cannot escape the limit.
    const direct=await start(0);
    await exhaust(direct,pair,'POST',30,clientA);
    assert.equal(await send(direct,pair,{method:'POST',forwardedFor:clientB}),429);
    assert.equal(await send(direct,pair,{method:'POST',forwardedFor:proxy}),429);
  }finally{
    for(const server of servers)await new Promise((resolve,reject)=>server.close(err=>err?reject(err):resolve()));
    for(const auth of auths)await auth.close();
    try{
      await db.orm.public.KioskPairing.where({}).deleteAll();
      await db.orm.public.UserSession.where({}).deleteAll();
    }finally{await db.close();}
  }
});
