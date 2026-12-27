import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import test from 'node:test';
import {checkSheetsReadAccess,checkSheetsWriteAccess,sheetsServiceAccountEmail} from '../apps/server/dist/google-sheets-access.js';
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

test('explicit write probe only creates and removes its synthetic tab and verifies literal A1',async()=>{
  for(const scenario of ['success','lost_response','denied','mismatch','cleanup_failure']){
    let calls=0,properties,marker;
    const result=await checkSheetsWriteAccess(credentials,workbook,async(url,opts)=>{
      calls++;
      assert.equal(opts.redirect,'error');assert.equal(opts.cache,'no-store');assert.ok(opts.signal);
      if(calls===1){
        assert.equal(String(url),'https://oauth2.googleapis.com/token');
        const claims=JSON.parse(Buffer.from(opts.body.get('assertion').split('.')[1],'base64url'));
        assert.equal(claims.scope,'https://www.googleapis.com/auth/spreadsheets');
        return token();
      }
      assert.equal(opts.headers.Authorization,'Bearer synthetic-access-token');
      if(calls===2){
        assert.equal(url,'https://sheets.googleapis.com/v4/spreadsheets/synthetic_workbook:batchUpdate');
        assert.equal(opts.method,'POST');
        const {requests,includeSpreadsheetInResponse}=JSON.parse(opts.body);
        assert.equal(includeSpreadsheetInResponse,false);
        assert.equal(requests.length,2);
        properties=requests[0].addSheet.properties;
        assert.ok(properties.sheetId>0);
        assert.match(properties.title,/^STARK connection test [a-f0-9-]+$/);
        assert.equal(properties.hidden,true);
        assert.deepEqual(properties.gridProperties,{rowCount:1,columnCount:1});
        marker=requests[1].updateCells.rows[0].values[0].userEnteredValue.stringValue;
        assert.equal(marker,properties.title.replace('connection test','synthetic test'));
        assert.deepEqual(requests[1],{updateCells:{start:{sheetId:properties.sheetId,rowIndex:0,columnIndex:0},rows:[{values:[{userEnteredValue:{stringValue:marker}}]}],fields:'userEnteredValue'}});
        if(scenario==='denied')return new Response('provider private data',{status:403});
        if(scenario==='lost_response')throw Error('ambiguous network failure');
        return Response.json({spreadsheetId:workbook});
      }
      if(calls===3){
        const parsed=new URL(url);
        assert.equal(parsed.pathname,'/v4/spreadsheets/synthetic_workbook');
        assert.equal(parsed.searchParams.get('ranges'),"'"+properties.title+"'!A1");
        assert.equal(parsed.searchParams.get('fields'),'spreadsheetId,sheets(properties(sheetId,title),data(rowData(values(userEnteredValue))))');
        assert.equal(opts.method,'GET');
        return Response.json({spreadsheetId:workbook,sheets:[{properties,data:[{rowData:[{values:[{userEnteredValue:{stringValue:scenario==='mismatch'?'not ours':marker}}]}]}]}]});
      }
      assert.equal(calls,4);
      assert.equal(url,'https://sheets.googleapis.com/v4/spreadsheets/synthetic_workbook:batchUpdate');
      assert.deepEqual(JSON.parse(opts.body),{requests:[{deleteSheet:{sheetId:properties.sheetId}}],includeSpreadsheetInResponse:false});
      return scenario==='cleanup_failure'?new Response('provider details',{status:503}):Response.json({spreadsheetId:workbook});
    });
    assert.equal(result,scenario==='denied'?'write_access_denied':['mismatch','cleanup_failure'].includes(scenario)?'write_test_incomplete':'write_access_verified',scenario);
    assert.equal(calls,scenario==='denied'?2:scenario==='mismatch'?3:4,scenario);
  }
  assert.equal(await checkSheetsWriteAccess('disabled',workbook,assertNever),'credentials_missing');
  assert.equal(await checkSheetsWriteAccess(credentials,'../evil',assertNever),'access_denied');
});

test('only the configured service account email is exposed for sharing instructions',()=>{
  assert.equal(sheetsServiceAccountEmail(credentials),'synthetic@fixture.iam.gserviceaccount.com');
  for(const value of [undefined,'disabled','broken','{}',JSON.stringify({type:'service_account',client_email:'user@example.test',private_key:'key'})])assert.equal(sheetsServiceAccountEmail(value),null);
});
