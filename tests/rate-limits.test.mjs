import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { request } from 'node:http';
import { randomBytes } from 'node:crypto';
import { createDatabase } from '../apps/server/dist/database.js';
import { createApp } from '../apps/server/dist/app.js';
import { createHumanAuth } from '../apps/server/dist/human-auth.js';

const origin='http://localhost:3000';
const config={origin,clientId:'synthetic-client',clientSecret:'synthetic-secret',
  sessionSecret:randomBytes(32).toString('base64url'),bootstrapEmail:'synthetic-rate-limit@gmail.com'};

function send(server,path,method,index){
  // Rotate synthetic documentation-range addresses across requests; none
  // should grant another client budget, even behind forwarded IP headers.
  const headers={host:'localhost:3000',origin,'x-forwarded-for':'203.0.113.'+(index%2+1)};
  return new Promise((resolve,reject)=>{
    const req=request({host:'127.0.0.1',port:server.address().port,path,method,headers},res=>{
      res.resume();res.on('end',()=>resolve(res.statusCode));res.on('error',reject);
    });
    req.on('error',reject);req.end();
  });
}

test('public sign-in and pairing starts enforce independent shared budgets',async()=>{
  assert.ok(process.env.DATABASE_URL,'Use a disposable test database');
  const db=createDatabase(process.env.DATABASE_URL);
  const auth=createHumanAuth(db,process.env.DATABASE_URL,config);
  const server=createApp({checkDatabase:async()=>{},version:'test',
    assetsRoot:'/nonexistent',humanAuth:auth.router}).listen(0,'127.0.0.1');
  await once(server,'listening');
  const signIn='/api/v1/auth/google',pair='/api/v1/kiosk/pair/start';
  try{
    // Exhaust pairing first with alternating addresses. Even an exhausted
    // pairing budget must leave both OAuth start methods available.
    for(let i=0;i<30;i++)assert.equal(await send(server,pair,'POST',i),200,'pair start '+(i+1));
    assert.equal(await send(server,pair,'POST',30),429);
    assert.equal(await send(server,pair,'POST',31),429);
    for(let i=0;i<80;i++){
      const method=i%2?'POST':'GET';
      assert.equal(await send(server,signIn,method,i),302,'OAuth start '+(i+1));
    }
    assert.equal(await send(server,signIn,'GET',80),429);
    assert.equal(await send(server,signIn,'POST',81),429);
  }finally{
    await new Promise((resolve,reject)=>server.close(err=>err?reject(err):resolve()));
    await auth.close();
    try{
      await db.orm.public.KioskPairing.where({}).deleteAll();
      await db.orm.public.UserSession.where({}).deleteAll();
    }finally{await db.close();}
  }
});
