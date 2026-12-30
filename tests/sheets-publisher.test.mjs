import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import test from 'node:test';
import {publishSeasonalSnapshot,snapshotMarker} from '../apps/server/dist/sheets-publisher-transport.js';
import {sampleReportPlan,starterReportRequests,liveReportPlan,liveSeasonTitles,reportIndex} from '../apps/server/dist/sheets-report.js';

const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048,privateKeyEncoding:{type:'pkcs8',format:'pem'},publicKeyEncoding:{type:'spki',format:'pem'}});
const email='sample@fixture.iam.gserviceaccount.com';
const credentials=JSON.stringify({type:'service_account',client_email:email,private_key:privateKey});
const workbookId='fixture_workbook';
const snapshot={from:'2027-01-01',to:'2027-06-01',roster:[
  {studentId:'00001234',firstName:'=Casey',lastName:'Sample',preferredName:'',graduationYear:2027,active:true},
  {studentId:'00001235',firstName:'Jordan',lastName:'Sample',preferredName:'Jay',graduationYear:null,active:false},
],daily:[{studentId:'00001234',day:'2027-01-02',totalMs:12345},{studentId:'00001235',day:'2027-01-03',totalMs:0}]};
const keys=['1'.repeat(32),'2'.repeat(32)];
const liveSnapshot={...snapshot,roster:snapshot.roster.map((r,i)=>({...r,recordKey:keys[i]})),daily:snapshot.daily.map((r,i)=>({...r,recordKey:keys[i]}))};
const base={workbookId,seasonId:'bb3bde76-63f3-45c2-b01e-01eb0901cb22',seasonLabel:'2027',rosterTabId:10,dailyHoursTabId:20,
  mode:'create',publishedAt:'2027-01-04T07:00:00.000Z'};
const target=(changes={},data=snapshot)=>{const t={...base,...changes};return {...t,marker:snapshotMarker(t,data===snapshot&&t.layout==='live'?liveSnapshot:data)};};
const other={properties:{sheetId:1,title:'Staff report',sheetType:'GRID',gridProperties:{rowCount:100,columnCount:15}}};
const never=()=>assert.fail('unexpected network request');

// A small Sheets transport fixture models atomic requests and returned metadata.
// It intentionally exposes no existing grid data in GET responses.
const ownerEmail='owner@example.test';
function google({sheets=[structuredClone(other)],failure,ownerResponse={id:workbookId,mimeType:'application/vnd.google-apps.spreadsheet',owners:[{emailAddress:ownerEmail}]}}={}){
  let metaId=1,writes=0,reads=0,ownerReads=0,lastBatch;
  const cellWrites=new Map();
  const fetcher=async(url,opts)=>{
    assert.equal(opts.redirect,'error');assert.equal(opts.cache,'no-store');assert.ok(opts.signal);
    if(String(url)==='https://oauth2.googleapis.com/token'){
      const scope=JSON.parse(Buffer.from(opts.body.get('assertion').split('.')[1],'base64url')).scope;
      if(scope==='https://www.googleapis.com/auth/drive.metadata.readonly')return Response.json({access_token:'owner-fixture'});
      assert.equal(scope,'https://www.googleapis.com/auth/spreadsheets');
      return Response.json({access_token:'fixture'});
    }
    if(String(url).startsWith('https://www.googleapis.com/drive/v3/files/')){
      ownerReads++;
      assert.equal(opts.method,'GET');assert.equal(opts.headers.Authorization,'Bearer owner-fixture');
      const parsed=new URL(url);
      assert.equal(parsed.pathname,'/drive/v3/files/'+workbookId);
      assert.deepEqual([...parsed.searchParams],[['fields','id,mimeType,driveId,owners(emailAddress)'],['supportsAllDrives','true']]);
      return ownerResponse?Response.json(ownerResponse):new Response('private provider response',{status:403});
    }
    assert.equal(opts.headers.Authorization,'Bearer fixture');
    if(opts.method==='GET'){
      reads++;
      const parsed=new URL(url);
      assert.equal(parsed.origin,'https://sheets.googleapis.com');
      assert.equal(parsed.pathname,'/v4/spreadsheets/'+workbookId);
      assert.equal(parsed.searchParams.get('includeGridData'),'false');
      assert.ok(!parsed.searchParams.get('fields').includes('rowData'));
      if(failure==='read-denied')return new Response('private provider error',{status:403});
      const ranges=parsed.searchParams.getAll('ranges');
      if(ranges.length){
        assert.ok(ranges.length>=1&&ranges.length<=4);
        assert.ok(parsed.searchParams.get('fields').includes('developerMetadata'));
        return Response.json({spreadsheetId:workbookId,sheets:sheets.filter(s=>ranges.includes("'"+s.properties.title.replaceAll("'","''")+"'"))});
      }
      assert.ok(!parsed.searchParams.get('fields').includes('developerMetadata'));
      return Response.json({spreadsheetId:workbookId,sheets:sheets.map(({properties})=>({properties}))});
    }
    writes++;
    assert.equal(url,'https://sheets.googleapis.com/v4/spreadsheets/'+workbookId+':batchUpdate');
    const body=JSON.parse(opts.body);assert.equal(body.includeSpreadsheetInResponse,false);
    const {requests}=body;lastBatch=requests;
    if(failure==='write-denied')return new Response('private provider error',{status:403});
    if(failure==='lost-before')throw new Error('ambiguous');
    const byId=id=>sheets.find(s=>s.properties.sheetId===id);
    for(const request of requests){
      if(request.addSheet){
        const p=request.addSheet.properties;
        assert.ok(!byId(p.sheetId));assert.ok(!sheets.some(s=>s.properties.title===p.title));
        sheets.push({properties:{...p,sheetType:'GRID'},developerMetadata:[],protectedRanges:[]});
      }else if(request.createDeveloperMetadata){
        const m=request.createDeveloperMetadata.developerMetadata;
        byId(m.location.sheetId).developerMetadata.push({...m,metadataId:metaId++});
      }else if(request.addProtectedRange){
        const p=request.addProtectedRange.protectedRange;
        byId(p.range.sheetId).protectedRanges.push({...p,requestingUserCanEdit:true});
      }else if(request.updateDeveloperMetadata){
        const u=request.updateDeveloperMetadata;
        const m=sheets.flatMap(s=>s.developerMetadata??[]).find(m=>m.metadataId===u.dataFilters[0].developerMetadataLookup.metadataId);
        assert.ok(m);m.metadataValue=u.developerMetadata.metadataValue;
      }else if(request.updateSheetProperties){
        const p=request.updateSheetProperties.properties;byId(p.sheetId).properties.gridProperties.rowCount=p.gridProperties.rowCount;
      }else if(request.updateCells){
        const u=request.updateCells;
        assert.equal(u.fields,'userEnteredValue');
        if(u.range){
          assert.equal(u.range.startRowIndex,0);
          assert.equal(u.range.endRowIndex,byId(u.range.sheetId).properties.gridProperties.rowCount);
          cellWrites.set(u.range.sheetId,u.rows);
        }else{
          assert.equal(u.start.rowIndex,0);assert.equal(u.start.columnIndex,0);
          assert.ok(byId(u.start.sheetId));cellWrites.set(u.start.sheetId,u.rows);
        }
      }else if(request.repeatCell){assert.ok(byId(request.repeatCell.range.sheetId));}
      else if(request.autoResizeDimensions){assert.ok(byId(request.autoResizeDimensions.dimensions.sheetId));}
      else if(request.setDataValidation||request.updateDimensionProperties){assert.ok(byId((request.setDataValidation??request.updateDimensionProperties).range.sheetId));}
      else assert.fail('unexpected mutation');
    }
    if(failure==='lost-after')throw new Error('ambiguous');
    return Response.json({spreadsheetId:workbookId});
  };
  return {fetcher,sheets,cellWrites,get writes(){return writes;},get reads(){return reads;},get ownerReads(){return ownerReads;},get lastBatch(){return lastBatch;}};
}

test('publisher creates only a protected pair using literal student IDs, numeric dates and exact hours; replay creates no duplicates',async()=>{
  const g=google(),t=target();
  assert.equal(await publishSeasonalSnapshot(credentials,t,snapshot,g.fetcher),'published');
  assert.equal(g.writes,1);assert.equal(g.reads,3);assert.equal(g.ownerReads,0);
  assert.deepEqual(g.sheets[0],other);
  assert.deepEqual(g.sheets.slice(1).map(s=>s.properties.title),['2027 Roster','2027 Daily hours']);
  for(const s of g.sheets.slice(1)){
    assert.equal(s.protectedRanges[0].warningOnly,false);
    assert.deepEqual(s.protectedRanges[0].editors.users,[email]);
    assert.deepEqual(s.protectedRanges[0].range,{sheetId:s.properties.sheetId});
    assert.equal(s.developerMetadata.find(m=>m.metadataKey==='stark.snapshot').metadataValue,t.marker);
  }
  const roster=g.cellWrites.get(10),daily=g.cellWrites.get(20);
  assert.deepEqual(roster[4].values[0],{userEnteredValue:{stringValue:'00001234'}});
  assert.deepEqual(roster[4].values[1],{userEnteredValue:{stringValue:'=Casey'}});
  assert.deepEqual(daily[4].values[1],{userEnteredValue:{numberValue:46389}}); // Jan 2, 2027
  assert.deepEqual(daily[4].values[2],{userEnteredValue:{numberValue:12345/3_600_000}});
  assert.equal(daily[5].values[2].userEnteredValue.numberValue,0);
  assert.ok(g.lastBatch.some(r=>r.repeatCell?.cell.userEnteredFormat.numberFormat?.pattern==='0.00'));
  assert.equal(await publishSeasonalSnapshot(credentials,t,snapshot,g.fetcher),'published');
  assert.equal(g.writes,1);
  const changed=structuredClone(snapshot);changed.daily[0].totalMs=100;
  assert.equal(await publishSeasonalSnapshot(credentials,t,changed,g.fetcher),'invalid_snapshot');
  assert.equal(g.writes,1);
});

test('refresh uses owned IDs and last marker, replaces both datasets atomically and clears old rows; new season leaves old tabs alone',async()=>{
  const g=google(),t=target();
  assert.equal(await publishSeasonalSnapshot(credentials,t,snapshot,g.fetcher),'published');
  const next=structuredClone(snapshot);next.daily[0].totalMs=3600000;next.daily.pop();next.roster.pop();
  const refresh=target({mode:'refresh',previousMarker:t.marker,publishedAt:'2027-01-05T07:00:00.000Z'},next);
  assert.equal(await publishSeasonalSnapshot(credentials,refresh,next,g.fetcher),'published');
  assert.equal(g.writes,2);
  assert.equal(g.lastBatch.filter(r=>r.addSheet).length,0);
  const update=g.lastBatch.find(r=>r.updateCells?.range.sheetId===20).updateCells;
  assert.equal(update.range.endRowIndex,6);assert.equal(update.rows.length,5);
  assert.equal(update.rows[4].values[2].userEnteredValue.numberValue,1);
  const archived=structuredClone(g.sheets.slice(1));
  const rollover=target({seasonId:'3b3d1c2a-9f75-4f67-aeaa-dbe8dc7b9c27',seasonLabel:'2028',rosterTabId:30,dailyHoursTabId:40});
  assert.equal(await publishSeasonalSnapshot(credentials,rollover,snapshot,g.fetcher),'published');
  assert.deepEqual(g.sheets.slice(1,3),archived);
  assert.deepEqual(g.sheets[0],other);
  assert.equal(await publishSeasonalSnapshot(credentials,t,snapshot,g.fetcher),'target_conflict');
  assert.equal(g.writes,3);
});

test('publisher refuses collisions, missing/renamed tabs, removed protection and stale markers before writing',async()=>{
  const collision=google({sheets:[{...other,properties:{...other.properties,title:'2027 roster'}}]});
  assert.equal(await publishSeasonalSnapshot(credentials,target(),snapshot,collision.fetcher),'target_conflict');assert.equal(collision.writes,0);
  for(const change of ['missing','renamed','unprotected','broadened','wrong-owner','stale']){
    const g=google(),t=target();
    assert.equal(await publishSeasonalSnapshot(credentials,t,snapshot,g.fetcher),'published');
    const s=g.sheets[1];
    if(change==='missing')g.sheets.splice(1,1);
    if(change==='renamed')s.properties.title='Renamed';
    if(change==='unprotected')s.protectedRanges=[];
    if(change==='broadened')s.protectedRanges[0].editors.users.push('other@example.test');
    if(change==='wrong-owner')s.developerMetadata[0].metadataValue='another-season';
    const refresh=target({mode:'refresh',previousMarker:change==='stale'?'0'.repeat(64):t.marker,publishedAt:'2027-01-05T07:00:00.000Z'});
    assert.equal(await publishSeasonalSnapshot(credentials,refresh,snapshot,g.fetcher),'target_conflict',change);
    assert.equal(g.writes,1,change);
  }
});

test('ambiguous batch result reconciles exact pair without retry; invalid snapshots fail before network',async()=>{
  for(const [failure,expected,writes] of [['lost-before','write_unconfirmed_tabs',1],['lost-after','published',1],['read-denied','access_denied',0],['write-denied','access_denied',1]]){
    const g=google({failure});assert.equal(await publishSeasonalSnapshot(credentials,target(),snapshot,g.fetcher),expected,failure);assert.equal(g.writes,writes);
  }
  assert.equal(await publishSeasonalSnapshot('disabled',target(),snapshot,never),'credentials_missing');
  for(const daily of [[...snapshot.daily,snapshot.daily[0]], [{...snapshot.daily[0],studentId:'999'}],[{...snapshot.daily[0],day:'2026-12-31'}]]){
    const invalid={...snapshot,daily};
    assert.equal(await publishSeasonalSnapshot(credentials,target({},invalid),invalid,never),'invalid_snapshot');
  }
  assert.equal(await publishSeasonalSnapshot(credentials,{...target(),workbookId:'../wrong'},snapshot,never),'invalid_target');
});

test('empty snapshots keep headers and protection; excessive batches stop before any write',async()=>{
  const empty={...snapshot,roster:[],daily:[]};
  const g=google();
  assert.equal(await publishSeasonalSnapshot(credentials,target({},empty),empty,g.fetcher),'published');
  assert.equal(g.cellWrites.get(10).length,4);
  assert.equal(g.cellWrites.get(20).length,4);
  assert.equal(g.sheets[1].properties.gridProperties.rowCount,5);
  const huge={...snapshot,roster:[{...snapshot.roster[0],firstName:'x'.repeat(2_000_000)},snapshot.roster[1]]};
  const big=google();
  assert.equal(await publishSeasonalSnapshot(credentials,target({},huge),huge,big.fetcher),'snapshot_too_large');
  assert.equal(big.writes,0);
});

test('recovery verifies the specific marker without ever retrying a write',async()=>{
  const t=target(),g=google();
  assert.equal(await publishSeasonalSnapshot(credentials,t,snapshot,g.fetcher,true),'write_unconfirmed_tabs');
  assert.equal(g.writes,0);
  assert.equal(await publishSeasonalSnapshot(credentials,t,snapshot,g.fetcher),'published');
  assert.equal(await publishSeasonalSnapshot(credentials,t,snapshot,g.fetcher,true),'published');
  assert.equal(g.writes,1);
  const otherMarker=target({publishedAt:'2027-01-05T07:00:00.000Z'});
  assert.equal(await publishSeasonalSnapshot(credentials,otherMarker,snapshot,g.fetcher,true),'write_unconfirmed_marker');
  assert.equal(g.writes,1);
});

test('normal-shaped season data fits the documented batch guard or fails without altering either managed tab',async()=>{
  const roster=Array.from({length:100},(_,i)=>({
    studentId:String(i+1).padStart(13,'0'),firstName:'Student '+i,lastName:'Sample',preferredName:'',graduationYear:2027,active:true,
  }));
  const build=(days)=>({from:'2027-01-01',to:'2027-06-01',roster,daily:Array.from({length:days},(_,i)=>{
    const day=new Date(Date.UTC(2027,0,1+i)).toISOString().slice(0,10);
    return roster.map(s=>({studentId:s.studentId,day,totalMs:9_012_345}));
  }).flat()});
  const regular=build(100),larger=build(144),g=google();
  const initial=target({},regular);
  assert.equal(await publishSeasonalSnapshot(credentials,initial,regular,g.fetcher),'published');
  assert.equal(g.cellWrites.get(20).length,10_004);
  const before=structuredClone(g.sheets);
  const refresh=target({mode:'refresh',previousMarker:initial.marker,publishedAt:'2027-01-05T07:00:00.000Z'},larger);
  assert.equal(await publishSeasonalSnapshot(credentials,refresh,larger,g.fetcher),'snapshot_too_large');
  assert.equal(g.writes,1);
  assert.deepEqual(g.sheets,before);
  assert.equal(g.cellWrites.get(20).length,10_004);
});


test('Google response defaults and sanitized verification reasons preserve the read-only recovery boundary',async()=>{
  const g=google(),t=target();
  assert.equal(await publishSeasonalSnapshot(credentials,t,snapshot,g.fetcher),'published');
  for(const s of g.sheets.slice(1)){
    delete s.properties.sheetType;
    Object.assign(s.protectedRanges[0].range,{startRowIndex:0,startColumnIndex:0});
  }
  assert.equal(await publishSeasonalSnapshot(credentials,t,snapshot,g.fetcher,true),'published');
  const s=g.sheets[1],p=s.protectedRanges[0];
  p.editors.users.push('unexpected@example.test');
  assert.equal(await publishSeasonalSnapshot(credentials,t,snapshot,g.fetcher,true),'write_unconfirmed_editors');
  p.editors.users.pop();
  p.range.endRowIndex=100;
  assert.equal(await publishSeasonalSnapshot(credentials,t,snapshot,g.fetcher,true),'write_unconfirmed_protection');
  delete p.range.endRowIndex;
  const meta=s.developerMetadata.pop();
  assert.equal(await publishSeasonalSnapshot(credentials,t,snapshot,g.fetcher,true),'write_unconfirmed_metadata');
  s.developerMetadata.push(meta);
  assert.equal(await publishSeasonalSnapshot(credentials,t,snapshot,g.fetcher,true),'published');
  assert.equal(g.writes,1);
});


test('readback accepts only provider-verified owner and service account; recovery never writes',async()=>{
  const g=google(),t=target();
  assert.equal(await publishSeasonalSnapshot(credentials,t,snapshot,g.fetcher),'published');
  for(const s of g.sheets.slice(1))s.protectedRanges[0].editors.users.push(ownerEmail);
  assert.equal(await publishSeasonalSnapshot(credentials,t,snapshot,g.fetcher,true),'published');
  assert.equal(g.ownerReads,1);assert.equal(g.writes,1);
  const refresh=target({mode:'refresh',previousMarker:t.marker,publishedAt:'2027-01-05T07:00:00.000Z'});
  assert.equal(await publishSeasonalSnapshot(credentials,refresh,snapshot,g.fetcher),'published');
  assert.equal(g.writes,2);
  for(const s of g.sheets.slice(1))s.protectedRanges[0].editors.users=[ownerEmail];
  assert.equal(await publishSeasonalSnapshot(credentials,refresh,snapshot,g.fetcher,true),'published');
  const p=g.sheets[1].protectedRanges[0];
  p.editors.users.push('unexpected@example.test');
  assert.equal(await publishSeasonalSnapshot(credentials,refresh,snapshot,g.fetcher,true),'write_unconfirmed_editors');
  p.editors.users.pop();p.editors.groups=['group@example.test'];
  const count=g.ownerReads;
  assert.equal(await publishSeasonalSnapshot(credentials,refresh,snapshot,g.fetcher,true),'write_unconfirmed_editors');
  assert.equal(g.ownerReads,count); // no ownership lookup can legitimize groups
  delete p.editors.groups;p.editors.domainUsersCanEdit=true;
  assert.equal(await publishSeasonalSnapshot(credentials,refresh,snapshot,g.fetcher,true),'write_unconfirmed_editors');
  assert.equal(g.ownerReads,count);assert.equal(g.writes,2);
});

test('owner metadata denied, missing, unrelated or shared-drive ownership never authorizes another write',async()=>{
  const t=target();
  for(const ownerResponse of [null,{id:workbookId,mimeType:'application/vnd.google-apps.spreadsheet'}, {id:'other',mimeType:'application/vnd.google-apps.spreadsheet',owners:[{emailAddress:ownerEmail}]},{id:workbookId,mimeType:'application/vnd.google-apps.spreadsheet',driveId:'shared',owners:[{emailAddress:ownerEmail}]}]){
    const g=google({ownerResponse});
    assert.equal(await publishSeasonalSnapshot(credentials,t,snapshot,g.fetcher),'published');
    for(const s of g.sheets.slice(1))s.protectedRanges[0].editors.users.push(ownerEmail);
    assert.equal(await publishSeasonalSnapshot(credentials,t,snapshot,g.fetcher,true),'write_unconfirmed_owner');
    const refresh=target({mode:'refresh',previousMarker:t.marker,publishedAt:'2027-01-05T07:00:00.000Z'});
    assert.equal(await publishSeasonalSnapshot(credentials,refresh,snapshot,g.fetcher),'owner_verification_unavailable');
    assert.equal(g.writes,1);
  }
});


test('sample report and protected season lookup are created atomically and existing staff edits preserved',async()=>{
  const g=google(),t=target(),plan=sampleReportPlan(t,snapshot);
  // Rehearse upgrade from the already published two-tab snapshot.
  assert.equal(await publishSeasonalSnapshot(credentials,t,snapshot,g.fetcher),'published');
  const refreshed=target({mode:'refresh',previousMarker:t.marker,publishedAt:'2027-01-05T07:00:00.000Z'});
  assert.equal(await publishSeasonalSnapshot(credentials,refreshed,snapshot,g.fetcher,false,true),'published');
  assert.equal(g.writes,2);assert.equal(g.sheets.length,5);
  const report=g.sheets.find(s=>s.properties.sheetId===plan.reportId);
  const index=g.sheets.find(s=>s.properties.sheetId===plan.indexId);
  assert.equal(report.protectedRanges.length,0);
  assert.equal(index.protectedRanges.length,1);
  const reportRows=g.cellWrites.get(plan.reportId),indexRows=g.cellWrites.get(plan.indexId);
  assert.equal(indexRows[1].values[0].userEnteredValue.stringValue,t.seasonLabel);
  assert.equal(indexRows[1].values[1].userEnteredValue.numberValue,46388);
  assert.match(reportRows[8].values[0].userEnteredValue.formulaValue,/ARRAYFORMULA\(EXACT\(dailyIDs,studentID\)\)/);
  assert.match(reportRows[8].values[0].userEnteredValue.formulaValue,/meetingDates>=\$B\$3,meetingDates<=\$B\$4/);
  assert.match(reportRows[8].values[0].userEnteredValue.formulaValue,/INDEX\(selectedRoster,0,6\)="Active"/);
  assert.ok(!reportRows[8].values[0].userEnteredValue.formulaValue.includes('ROUND('));
  // A no-match FILTER must count zero, even if its error occupies one cell.
  assert.match(reportRows[8].values[0].userEnteredValue.formulaValue,/IFNA\(COUNT\(FILTER\(meetingDates,/);
  assert.doesNotMatch(reportRows[8].values[0].userEnteredValue.formulaValue,/ROWS\(FILTER/);
  assert.ok(g.lastBatch.some(r=>r.setDataValidation?.rule.condition.type==='ONE_OF_RANGE'));
  assert.ok(g.lastBatch.some(r=>r.setDataValidation?.rule.condition.type==='DATE_IS_VALID'));
  // Simulate staff's changed dates and notes. No readback of or writes to them.
  reportRows[2].values[1].userEnteredValue={numberValue:46389};
  reportRows[10]={values:[{userEnteredValue:{stringValue:'Staff notes'}}]};
  const saved=structuredClone(reportRows);
  report.properties.title='Staff renamed report';
  const next=target({mode:'refresh',previousMarker:refreshed.marker,publishedAt:'2027-01-06T07:00:00.000Z'});
  assert.equal(await publishSeasonalSnapshot(credentials,next,snapshot,g.fetcher,false,true),'published');
  assert.equal(g.writes,3);assert.equal(g.sheets.length,5);
  assert.deepEqual(g.cellWrites.get(plan.reportId),saved);
  assert.equal(report.properties.title,'Staff renamed report');
  assert.deepEqual(g.cellWrites.get(plan.indexId),indexRows);
  assert.equal(g.lastBatch.filter(r=>r.addSheet).length,0);
  assert.equal(await publishSeasonalSnapshot(credentials,next,snapshot,g.fetcher,true,true),'published');
  assert.equal(g.writes,3);
  g.sheets.splice(g.sheets.indexOf(report),1);
  // Recovery remains strictly read-only even if the sample report is missing.
  assert.equal(await publishSeasonalSnapshot(credentials,next,snapshot,g.fetcher,true,true),'published');
  assert.equal(g.writes,3);
  const later=target({mode:'refresh',previousMarker:next.marker,publishedAt:'2027-01-07T07:00:00.000Z'});
  assert.equal(await publishSeasonalSnapshot(credentials,later,snapshot,g.fetcher,false,true),'published');
  const restored=g.sheets.find(s=>s.properties.sheetId===plan.reportId);
  assert.equal(restored.properties.title,plan.reportTitle);
  assert.equal(g.writes,4);
  assert.deepEqual(g.lastBatch.filter(r=>r.addSheet).map(r=>r.addSheet.properties.sheetId),[plan.reportId]);
  assert.deepEqual(g.cellWrites.get(plan.indexId),indexRows);
  assert.equal(g.sheets.find(s=>s.properties.sheetId===plan.indexId),index);
  assert.equal(await publishSeasonalSnapshot(credentials,later,snapshot,g.fetcher,false,true),'published');
  assert.equal(g.writes,4);
});

test('repairing a missing sample report refuses an unrelated sheet with the original name or ID',async()=>{
  const t=target(),plan=sampleReportPlan(t,snapshot);
  for(const collision of [{...other.properties,sheetId:987654,title:plan.reportTitle},{...other.properties,sheetId:plan.reportId}]){
    const g=google();
    assert.equal(await publishSeasonalSnapshot(credentials,t,snapshot,g.fetcher,false,true),'published');
    const report=g.sheets.find(s=>s.properties.sheetId===plan.reportId);
    g.sheets.splice(g.sheets.indexOf(report),1,{...other,properties:collision});
    const refresh=target({mode:'refresh',previousMarker:t.marker,publishedAt:'2027-01-05T07:00:00.000Z'});
    assert.equal(await publishSeasonalSnapshot(credentials,refresh,snapshot,g.fetcher,false,true),'target_conflict');
    assert.equal(g.writes,1);
  }
});

test('new sample publication cannot report success when the report is missing on readback',async()=>{
  const g=google(),t=target(),plan=sampleReportPlan(t,snapshot);
  const fetcher=async(url,options)=>{
    const result=await g.fetcher(url,options);
    if(String(url).endsWith(':batchUpdate')){
      const report=g.sheets.find(s=>s.properties.sheetId===plan.reportId);
      if(report)g.sheets.splice(g.sheets.indexOf(report),1);
    }
    return result;
  };
  assert.equal(await publishSeasonalSnapshot(credentials,t,snapshot,fetcher,false,true),'write_unconfirmed_report');
  assert.equal(g.writes,1);
  // The raw datasets are confirmed; a later explicit refresh can restore the report.
  assert.equal(await publishSeasonalSnapshot(credentials,t,snapshot,g.fetcher,true,true),'published');
  assert.equal(g.writes,1);
  const next=target({mode:'refresh',previousMarker:t.marker,publishedAt:'2027-01-05T07:00:00.000Z'});
  assert.equal(await publishSeasonalSnapshot(credentials,next,snapshot,g.fetcher,false,true),'published');
  assert.equal(g.sheets.some(s=>s.properties.sheetId===plan.reportId),true);
  assert.equal(g.writes,2);
});

test('report creation is collision-safe and handles a lost response without repeating the batch',async()=>{
  const t=target(),plan=sampleReportPlan(t,snapshot);
  for(const title of [plan.reportTitle,plan.indexTitle]){
    const conflict=google({sheets:[{...other,properties:{...other.properties,title}}]});
    assert.equal(await publishSeasonalSnapshot(credentials,t,snapshot,conflict.fetcher,false,true),'target_conflict');
    assert.equal(conflict.writes,0);
  }
  const g=google({failure:'lost-after'});
  assert.equal(await publishSeasonalSnapshot(credentials,t,snapshot,g.fetcher,false,true),'published');
  assert.equal(g.writes,1);
  assert.equal(await publishSeasonalSnapshot(credentials,t,snapshot,g.fetcher,true,true),'published');
  g.sheets.find(s=>s.properties.sheetId===plan.indexId).protectedRanges=[];
  assert.equal(await publishSeasonalSnapshot(credentials,t,snapshot,g.fetcher,true,true),'write_unconfirmed_protection');
  assert.equal(g.writes,1);
});

test('starter formulas are reusable for several seasons and never interpolate user text into formulas',()=>{
  const t=target({seasonLabel:"2027 School's = example"}),plan=sampleReportPlan(t,snapshot);
  const otherSeason={...plan.seasons[0],label:'2026',from:'2026-01-01',to:'2026-06-01',rosterTitle:'2026 Roster',dailyTitle:'2026 Daily hours',state:'Archived'};
  plan.seasons.unshift(otherSeason);
  const requests=starterReportRequests(plan,email);
  const report=requests.find(r=>r.updateCells?.start.sheetId===plan.reportId).updateCells.rows;
  const index=requests.find(r=>r.updateCells?.start.sheetId===plan.indexId).updateCells.rows;
  assert.equal(index.length,3);
  assert.equal(index[2].values[0].userEnteredValue.stringValue,t.seasonLabel);
  assert.equal(report[1].values[1].userEnteredValue.stringValue,t.seasonLabel);
  const f=report[8].values[0].userEnteredValue.formulaValue;
  assert.ok(f.includes("School''s"));
  assert.ok(f.includes("VLOOKUP($B$2"));
  assert.ok(!f.includes('2026 Roster'));
});

test('stable sample tabs use readable names and top instructions, refresh dates without rewriting the report',async()=>{
  const g=google(),t=target({layout:'stable-sample'}),plan=sampleReportPlan(t,snapshot);
  assert.equal(await publishSeasonalSnapshot(credentials,t,snapshot,g.fetcher,false,true),'published');
  const titles=g.sheets.slice(1).map(s=>s.properties.title);
  assert.deepEqual(titles,['Read only - Sample roster','Read only - Sample daily hours','Read only - Sample seasons','Sample Hours report']);
  for(const id of [t.rosterTabId,t.dailyHoursTabId,plan.indexId]){
    assert.match(g.cellWrites.get(id)[0].values[0].userEnteredValue.stringValue,/^Read only:/);
  }
  const rows=g.cellWrites.get(plan.reportId);
  assert.match(rows[0].values[1].userEnteredValue.stringValue,/B3 and B4/);
  const f=rows[8].values[0].userEnteredValue.formulaValue;
  assert.match(f,/A6:F/);assert.match(f,/A6:C/);assert.match(f,/\$A\$3:\$F\$3/);
  rows[2].values[1].userEnteredValue={numberValue:46389};
  const saved=structuredClone(rows);
  const changed={...snapshot,to:'2027-07-01'};
  const next=target({layout:'stable-sample',mode:'refresh',previousMarker:t.marker,publishedAt:'2027-01-05T07:00:00.000Z'},changed);
  assert.equal(await publishSeasonalSnapshot(credentials,next,changed,g.fetcher,false,true),'published');
  assert.deepEqual(g.sheets.slice(1).map(s=>s.properties.title),titles);
  assert.equal(g.lastBatch.filter(r=>r.addSheet).length,0);
  assert.deepEqual(g.cellWrites.get(plan.reportId),saved);
  assert.equal(g.cellWrites.get(plan.indexId)[2].values[2].userEnteredValue.numberValue,46569);
  assert.equal(await publishSeasonalSnapshot(credentials,next,changed,g.fetcher,true,true),'published');
  assert.equal(g.writes,2);
});

test('real publication requires verified school owner and exact approved individual permissions',async()=>{
  const {publishApprovedSeasonalSnapshot,publishSampleSnapshot}=await import('../apps/server/dist/sheets-publisher.js');
  const approval={workbookId,ownerEmail,members:[{email:'school.reader@example.test',role:'reader'}]};
  const permissions=[{type:'user',role:'owner',emailAddress:ownerEmail},{type:'user',role:'writer',emailAddress:email},
    {type:'user',role:'reader',emailAddress:'school.reader@example.test'}];
  const t=target();
  assert.equal(await publishApprovedSeasonalSnapshot(credentials,t,snapshot,undefined,never),'audience_not_approved');
  assert.equal(await publishApprovedSeasonalSnapshot(credentials,t,snapshot,{...approval,workbookId:'other'},never),'audience_not_approved');
  assert.equal(await publishSampleSnapshot(credentials,t,snapshot,false,never),'invalid_snapshot');
  function audienceFetch(g,entries=permissions,owner=ownerEmail,opts={}){
    return async(url,options)=>{
      const u=new URL(url);
      if(u.origin==='https://www.googleapis.com'&&u.pathname==='/drive/v3/files/'+workbookId&&u.searchParams.get('fields')?.includes('capabilities')){
        assert.equal(options.method,'GET');
        assert.equal(options.headers.Authorization,'Bearer owner-fixture');
        return Response.json({id:workbookId,mimeType:'application/vnd.google-apps.spreadsheet',owners:[{emailAddress:owner}],capabilities:{canShare:opts.canShare??true},...(opts.sharedDrive?{driveId:'other'}:{})});
      }
      if(u.origin==='https://www.googleapis.com'&&u.pathname==='/drive/v3/files/'+workbookId+'/permissions'){
        assert.equal(options.method,'GET');assert.equal(options.headers.Authorization,'Bearer owner-fixture');
        assert.equal(u.searchParams.get('includePermissionsForView'),'published');
        return Response.json({permissions:entries,...(opts.nextPageToken?{nextPageToken:opts.nextPageToken}:{})});
      }
      return g.fetcher(url,options);
    };
  }
  const {discoverWorkbookAudience}=await import('../apps/server/dist/sheets-audience.js');
  const discovered=google();
  assert.deepEqual(await discoverWorkbookAudience(credentials,workbookId,audienceFetch(discovered)),{approval});
  assert.deepEqual(await discoverWorkbookAudience(credentials,workbookId,audienceFetch(discovered,[...permissions,permissions[2]])),{error:'audience_mismatch'});
  assert.deepEqual(await discoverWorkbookAudience(credentials,workbookId,audienceFetch(discovered,[...permissions,{type:'anyone',role:'reader'}])),{error:'audience_mismatch'});
  assert.deepEqual(await discoverWorkbookAudience(credentials,workbookId,audienceFetch(discovered,permissions.slice(0,1))),{error:'audience_unverified'});
  assert.equal(discovered.writes,0);
  for(const entry of [{type:'anyone',role:'reader'}, {type:'domain',role:'reader'}, {type:'group',role:'reader'},
      {type:'user',role:'writer',emailAddress:'school.reader@example.test'},{type:'user',role:'reader',emailAddress:'unapproved@example.test'},
      {type:'user',role:'reader',emailAddress:'school.reader@example.test',view:'published'}]){
    const g=google();
    assert.equal(await publishApprovedSeasonalSnapshot(credentials,t,snapshot,approval,audienceFetch(g,[...permissions,entry])),'audience_mismatch');
    assert.equal(g.writes,0);
  }
  for(const opts of [{canShare:false},{sharedDrive:true},{nextPageToken:'repeat'}]){
    const g=google();
    assert.equal(await publishApprovedSeasonalSnapshot(credentials,t,snapshot,approval,audienceFetch(g,permissions,ownerEmail,opts)),'audience_unverified');
    assert.equal(g.writes,0);
  }
  const removed=google();
  assert.equal(await publishApprovedSeasonalSnapshot(credentials,t,snapshot,approval,audienceFetch(removed,permissions.slice(0,2))),'audience_mismatch');
  assert.equal(removed.writes,0);
  const wrong=google();
  assert.equal(await publishApprovedSeasonalSnapshot(credentials,t,snapshot,approval,audienceFetch(wrong,permissions,'other@example.test')),'audience_mismatch');
  assert.equal(wrong.writes,0);
  const g=google();
  assert.equal(await publishApprovedSeasonalSnapshot(credentials,t,snapshot,approval,audienceFetch(g)),'published');
  assert.equal(g.writes,1);
  const live=target({layout:'live'}),plan=liveReportPlan('266cd78b-12de-4cbb-9b84-6ca04052e494',[{
    label:'2027',from:snapshot.from,to:snapshot.to,rosterTitle:liveSeasonTitles('2027').roster,dailyTitle:liveSeasonTitles('2027').daily,state:'Active',
  }],'2027');
  const liveGoogle=google();
  assert.equal(await publishApprovedSeasonalSnapshot(credentials,live,liveSnapshot,approval,audienceFetch(liveGoogle),false,{plan}),'published');
  assert.equal(await publishApprovedSeasonalSnapshot(credentials,live,null,approval,audienceFetch(liveGoogle),true,{plan}),'published');
  assert.equal(await publishApprovedSeasonalSnapshot(credentials,live,null,undefined,never,true,{plan}),'audience_not_approved');
  assert.equal(liveGoogle.writes,1);
});

test('live report remains one editable tab across seasons, alongside a protected multi-season lookup',async()=>{
  const connection='266cd78b-12de-4cbb-9b84-6ca04052e494',g=google();
  const season=(label,from,to,state)=>({label,from,to,rosterTitle:liveSeasonTitles(label).roster,dailyTitle:liveSeasonTitles(label).daily,state});
  const first=season('2027',snapshot.from,snapshot.to,'Active');
  const plan=liveReportPlan(connection,[first],first.label);
  const t=target({layout:'live'});
  assert.equal(await publishSeasonalSnapshot(credentials,t,liveSnapshot,g.fetcher,false,false,{plan}),'published');
  assert.deepEqual(g.sheets.slice(1).map(s=>s.properties.title),['Read only - 2027 Roster','Read only - 2027 Daily hours','Read only - Seasons','Hours report']);
  const rows=g.cellWrites.get(plan.reportId);
  assert.match(rows[8].values[0].userEnteredValue.formulaValue,/\$A\$3:\$F,/);
  rows[2].values[1].userEnteredValue={numberValue:46389};
  const saved=structuredClone(rows);
  const refreshedData={...liveSnapshot,daily:liveSnapshot.daily.map(row=>({...row,totalMs:row.totalMs+1000}))};
  const refresh=target({layout:'live',mode:'refresh',previousMarker:t.marker,publishedAt:'2027-01-05T07:00:00.000Z'},refreshedData);
  assert.equal(await publishSeasonalSnapshot(credentials,refresh,refreshedData,g.fetcher,false,false,{plan,previousIndexMarker:reportIndex(plan).marker}),'published');
  assert.equal(g.writes,2);assert.deepEqual(g.cellWrites.get(plan.reportId),saved);
  const archived=structuredClone(g.sheets.slice(1,3));
  const nextSnapshot={...liveSnapshot,from:'2028-01-01',to:'2028-06-01',daily:[]};
  const next=season('2028',nextSnapshot.from,nextSnapshot.to,'Active');
  const nextPlan=liveReportPlan(connection,[{...first,state:'Archived'},next],next.label);
  assert.equal(nextPlan.reportId,plan.reportId);assert.equal(nextPlan.indexId,plan.indexId);
  const updated=target({layout:'live',seasonId:'3b3d1c2a-9f75-4f67-aeaa-dbe8dc7b9c27',seasonLabel:'2028',rosterTabId:30,dailyHoursTabId:40},nextSnapshot);
  const context={plan:nextPlan,previousIndexMarker:reportIndex(plan).marker};
  assert.equal(await publishSeasonalSnapshot(credentials,updated,nextSnapshot,g.fetcher,false,false,context),'published');
  assert.equal(g.writes,3);assert.equal(g.lastBatch.filter(r=>r.addSheet).length,2);
  assert.deepEqual(g.sheets.slice(1,3),archived);
  assert.deepEqual(g.cellWrites.get(plan.reportId),saved);
  assert.deepEqual(g.cellWrites.get(plan.indexId).slice(2).map(r=>[r.values[0].userEnteredValue.stringValue,r.values[5].userEnteredValue.stringValue]),[['2027','Archived'],['2028','Active']]);
  // A later retry reconciles the persisted marker, without rebuilding changed
  // real attendance or writing a second copy.
  assert.equal(await publishSeasonalSnapshot(credentials,updated,null,g.fetcher,true,false,context),'published');
  assert.equal(g.writes,3);
  assert.equal(await publishSeasonalSnapshot(credentials,updated,null,g.fetcher,false,false,context),'invalid_snapshot');
  assert.equal(g.writes,3);
  assert.equal(await publishSeasonalSnapshot(credentials,t,null,g.fetcher,true,false,{plan}),'write_unconfirmed_marker');
  assert.equal(g.writes,3);
  // Repeating the verified publication is a readback only.
  assert.equal(await publishSeasonalSnapshot(credentials,updated,nextSnapshot,g.fetcher,false,false,context),'published');
  assert.equal(g.writes,3);
  // Never silently recreate a missing previously-owned live report.
  g.sheets.splice(g.sheets.findIndex(s=>s.properties.sheetId===plan.reportId),1);
  assert.equal(await publishSeasonalSnapshot(credentials,updated,null,g.fetcher,true,false,context),'write_unconfirmed_report');
  assert.equal(await publishSeasonalSnapshot(credentials,updated,nextSnapshot,g.fetcher,false,false,context),'target_conflict');
  assert.equal(g.writes,3);
});

test('live transport refuses unverified previous lookup and cannot write without an active-season plan',async()=>{
  const first={label:'2027',from:snapshot.from,to:snapshot.to,rosterTitle:liveSeasonTitles('2027').roster,dailyTitle:liveSeasonTitles('2027').daily,state:'Active'};
  const plan=liveReportPlan('266cd78b-12de-4cbb-9b84-6ca04052e494',[first],first.label),t=target({layout:'live'});
  assert.equal(await publishSeasonalSnapshot(credentials,t,liveSnapshot,never),'invalid_target');
  const conflict=google({sheets:[{...other,properties:{...other.properties,title:'Hours report'}}]});
  assert.equal(await publishSeasonalSnapshot(credentials,t,liveSnapshot,conflict.fetcher,false,false,{plan}),'target_conflict');
  assert.equal(conflict.writes,0);
  const g=google({failure:'lost-after'});
  assert.equal(await publishSeasonalSnapshot(credentials,t,liveSnapshot,g.fetcher,false,false,{plan}),'published');
  assert.equal(await publishSeasonalSnapshot(credentials,t,null,g.fetcher,true,false,{plan}),'published');
  const index=g.sheets.find(s=>s.properties.sheetId===plan.indexId);
  index.developerMetadata.find(m=>m.metadataKey==='stark.snapshot').metadataValue='f'.repeat(64);
  assert.equal(await publishSeasonalSnapshot(credentials,t,null,g.fetcher,true,false,{plan}),'write_unconfirmed_marker');
  assert.equal(await publishSeasonalSnapshot(credentials,t,liveSnapshot,g.fetcher,false,false,{plan}),'target_conflict');
  assert.equal(g.writes,1);
});

test('live publisher separates reused IDs with a season record key',async()=>{
  const data={...liveSnapshot,roster:liveSnapshot.roster.map(r=>({...r,studentId:'00001234'})),
    daily:liveSnapshot.daily.map(r=>({...r,studentId:'00001234',day:'2027-01-02'}))};
  const plan=liveReportPlan('266cd78b-12de-4cbb-9b84-6ca04052e494',[{
    label:'2027',from:data.from,to:data.to,rosterTitle:liveSeasonTitles('2027').roster,dailyTitle:liveSeasonTitles('2027').daily,state:'Active',
  }],'2027');
  const g=google(),t=target({layout:'live'},data);
  assert.equal(await publishSeasonalSnapshot(credentials,t,data,g.fetcher,false,false,{plan}),'published');
  const roster=g.cellWrites.get(t.rosterTabId),daily=g.cellWrites.get(t.dailyHoursTabId),report=g.cellWrites.get(plan.reportId);
  assert.deepEqual(roster.slice(5).map(r=>r.values[6].userEnteredValue.stringValue),keys);
  assert.deepEqual(daily.slice(5).map(r=>r.values[3].userEnteredValue.stringValue),keys);
  assert.match(report[8].values[0].userEnteredValue.formulaValue,/studentIDs,INDEX\(selectedRoster,0,7\),dailyIDs,INDEX\(dailyRows,0,4\)/);
  const invalid={...data,daily:data.daily.map(r=>({...r,recordKey:keys[0]}))};
  assert.equal(await publishSeasonalSnapshot(credentials,target({layout:'live'},invalid),invalid,never,false,false,{plan}),'invalid_snapshot');
});
