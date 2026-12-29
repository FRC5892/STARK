import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {once} from 'node:events';
import {request} from 'node:http';
import express from 'express';
import {githubSchedulerVerifier,schedulerAudience,schedulerPath,createSheetsScheduler} from '../apps/server/dist/sheets-scheduler.js';

test('scheduler accepts only a fresh signed GitHub Actions token for the exact scheduled workflow',async()=>{
  const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
  const jwk={...publicKey.export({format:'jwk'}),kid:'fixture-key',alg:'RS256',use:'sig'};
  const now=1798000000;
  const claims={iss:'https://token.actions.githubusercontent.com',aud:schedulerAudience,iat:now-5,nbf:now-5,exp:now+295,
    repository_id:'1498642045',repository_owner_id:'33107967',repository:'FRC5892/STARK',
    workflow_ref:'FRC5892/STARK/.github/workflows/sheets-sync.yml@refs/heads/main',ref:'refs/heads/main',event_name:'schedule',runner_environment:'github-hosted'};
  const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
  const token=(change={},header={alg:'RS256',kid:jwk.kid,typ:'JWT'})=>{
    const body=encode(header)+'.'+encode({...claims,...change});
    return 'Bearer '+body+'.'+sign('RSA-SHA256',Buffer.from(body),privateKey).toString('base64url');
  };
  let requests=0;
  const verifier=githubSchedulerVerifier(async(url,options)=>{
    assert.equal(url,'https://token.actions.githubusercontent.com/.well-known/jwks');
    assert.equal(options.redirect,'error');requests++;return Response.json({keys:[jwk]});
  },()=>now*1000);
  for(const changes of [{repository_id:'9'},{repository_owner_id:'9'},{repository:'other/STARK'},
    {aud:'https://different.test'},{iss:'https://different.test'},{event_name:'pull_request'},
    {event_name:'workflow_dispatch'},{ref:'refs/heads/preview'},{workflow_ref:'FRC5892/STARK/.github/workflows/ci.yml@refs/heads/main'},
    {runner_environment:'self-hosted'},{exp:now},{nbf:now+300},{iat:now-1000,exp:now+300}]){
    assert.equal(await verifier(token(changes)),false,JSON.stringify(changes));
  }
  assert.equal(await verifier(token({}, {alg:'none',kid:jwk.kid})),false);
  assert.equal(requests,0);
  assert.equal(await verifier(token()),true);assert.equal(requests,1);
  const good=token();
  const forged=good.slice(0,good.lastIndexOf('.')+1)+Buffer.alloc(256).toString('base64url');
  assert.equal(await verifier(forged),false);
  assert.equal(await verifier(good),true);assert.equal(requests,1);
  assert.equal(await verifier(undefined),false);
  let runs=0;
  const app=express();
  app.use(createSheetsScheduler({},'fixture-credential',verifier,async(db,trigger,credentials)=>{
    assert.deepEqual(db,{});assert.deepEqual(trigger,{kind:'scheduled'});assert.equal(credentials,'fixture-credential');runs++;return {status:200,result:'paused'};
  }));
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');
  const url='http://127.0.0.1:'+server.address().port+schedulerPath;
  const call=(host,authorization)=>new Promise((resolve,reject)=>{
    const req=request(url,{method:'POST',headers:{Host:host,Authorization:authorization}},res=>{
      let body='';res.setEncoding('utf8');res.on('data',chunk=>body+=chunk);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body}));
    });req.on('error',reject);req.end('untrusted input');
  });
  try{
    assert.equal((await call('app.energy-stark.com',forged)).status,401);
    assert.equal((await call('preview.example.test',good)).status,401);
    assert.equal(runs,0);
    const result=await call('app.energy-stark.com',good);
    assert.equal(result.status,204);assert.equal(result.body,'');assert.equal(result.headers['cache-control'],'no-store');assert.equal(runs,1);
  }finally{await new Promise(resolve=>server.close(resolve));}
});
