import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import test from 'node:test';
import {checkSheetsReadAccess} from '../apps/server/dist/google-sheets-access.js';
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{type:'pkcs8',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}});
const credentials=JSON.stringify({type:'service_account',client_email:'synthetic@fixture.iam.gserviceaccount.com',private_key:privateKey,token_uri:'https://untrusted.invalid/token'});
const workbook='synthetic_workbook';
const assertNever=()=>{assert.fail('unexpected network call');};
const token=()=>Response.json({access_token:'synthetic-access-token'});

test('Google Sheets access probe signs only for Google and requests identifier metadata with read-only token',async()=>{
  let calls=0;
  const result=await checkSheetsReadAccess(credentials,workbook,async(url,opts)=>{
    calls++;
    assert.equal(opts.redirect,'error');assert.equal(opts.cache,'no-store');assert.ok(opts.signal);
    if(calls===1){
      assert.equal(String(url),'https://oauth2.googleapis.com/token');assert.equal(opts.method,'POST');
      assert.equal(opts.body.get('grant_type'),'urn:ietf:params:oauth:grant-type:jwt-bearer');
      const [header,payload,signature]=opts.body.get('assertion').split('.');
      assert.deepEqual(JSON.parse(Buffer.from(header,'base64url')),{alg:'RS256',typ:'JWT'});
      const claims=JSON.parse(Buffer.from(payload,'base64url'));
      assert.equal(claims.iss,'synthetic@fixture.iam.gserviceaccount.com');
      assert.equal(claims.aud,'https://oauth2.googleapis.com/token');
      assert.equal(claims.scope,'https://www.googleapis.com/auth/spreadsheets.readonly');
      assert.equal(claims.exp-claims.iat,300);
      assert.ok(verify('RSA-SHA256',Buffer.from(header+'.'+payload),publicKey,Buffer.from(signature,'base64url')));
      return token();
    }
    assert.equal(String(url),'https://sheets.googleapis.com/v4/spreadsheets/synthetic_workbook?fields=spreadsheetId&includeGridData=false');
    assert.equal(opts.method,'GET');assert.equal(opts.headers.Authorization,'Bearer synthetic-access-token');
    return Response.json({spreadsheetId:workbook});
  });
  assert.equal(result,'read_access_verified');assert.equal(calls,2);
});

test('missing/invalid credentials and unsafe IDs never send requests',async()=>{
  for(const value of [undefined,'disabled',''])assert.equal(await checkSheetsReadAccess(value,workbook,assertNever),'credentials_missing');
  for(const value of ['not JSON','{}',JSON.stringify({type:'service_account',client_email:'synthetic@fixture.iam.gserviceaccount.com',private_key:'bad'})])assert.equal(await checkSheetsReadAccess(value,workbook,assertNever),'credentials_invalid');
  assert.equal(await checkSheetsReadAccess(credentials,'../evil',assertNever),'access_denied');
});

test('Google failures produce fixed safe statuses without returning provider data',async()=>{
  assert.equal(await checkSheetsReadAccess(credentials,workbook,async()=>new Response('sensitive provider details',{status:400})),'credentials_invalid');
  for(const status of [403,404,429,503]){
    let calls=0;
    assert.equal(await checkSheetsReadAccess(credentials,workbook,async()=>++calls===1?token():new Response('secret',{status})),status<429?'access_denied':'google_unavailable');
    assert.equal(calls,2);
  }
  let calls=0;
  assert.equal(await checkSheetsReadAccess(credentials,workbook,async()=>++calls===1?token():Response.json({spreadsheetId:'other'})),'google_unavailable');
  assert.equal(await checkSheetsReadAccess(credentials,workbook,async()=>{throw Error('secret');}),'google_unavailable');
});
