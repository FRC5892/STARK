import {z} from 'zod';
import {createHash} from 'node:crypto';
import {getSheetsToken,sheetsServiceAccountEmail,writeScope} from './google-sheets-access.js';
import type {AudienceResult} from './sheets-audience.js';
import {reportIndex,sampleReportPlan,starterReportRequests,sampleTabTitles,refreshSampleIndexRequests,refreshLiveIndexRequests,liveSeasonTitles,type ReportPlan} from './sheets-report.js';
import type {SeasonalSnapshot} from './sheets-snapshot.js';

// Only an authorized, serialized job may call this transport. The current
// Admin caller supplies fixed synthetic records, never a live database snapshot.
export type PublishTarget={
  workbookId:string; seasonId:string; seasonLabel:string;
  rosterTabId:number; dailyHoursTabId:number;
  // The durable job owns these IDs and coordinates first publish/refresh.
  // A retry of a first publish may reconcile its own exact snapshot only.
  mode:'create'|'refresh'; previousMarker?:string; marker:string;
  publishedAt:string;
  layout?:'stable-sample'|'live';
};
export type UnconfirmedResult='write_unconfirmed'|
  'write_unconfirmed_response'|'write_unconfirmed_tabs'|'write_unconfirmed_metadata'|
  'write_unconfirmed_marker'|'write_unconfirmed_protection'|'write_unconfirmed_editors'|'write_unconfirmed_owner'|'write_unconfirmed_report';
export type PublishResult=Exclude<AudienceResult,'audience_verified'>|UnconfirmedResult|'published'|'invalid_target'|'invalid_snapshot'|'credentials_missing'|
  'credentials_invalid'|'google_unavailable'|'access_denied'|'target_conflict'|'snapshot_too_large'|'owner_verification_unavailable';

const metadataKey='stark.season.dataset';
const markerKey='stark.snapshot';
const maxRequestBytes=2_000_000;
const maxGridRows=50_000;
const id=z.number().int().min(1).max(2147483647);
const marker=z.string().regex(/^[0-9a-f]{64}$/);
const day=z.iso.date().refine(v=>!v.startsWith('0000-'));
const targetSchema=z.strictObject({
  workbookId:z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),seasonId:z.uuid(),
  seasonLabel:z.string().trim().min(1).max(60).refine(v=>!/[\x00-\x1f:\\\/?*\[\]]/.test(v)),
  rosterTabId:id,dailyHoursTabId:id,mode:z.enum(['create','refresh']),
  previousMarker:marker.optional(),marker,publishedAt:z.iso.datetime(),layout:z.enum(['stable-sample','live']).optional(),
}).refine(v=>v.rosterTabId!==v.dailyHoursTabId&&
  (v.mode==='refresh' ? v.previousMarker!==undefined : v.previousMarker===undefined));
const recordKey=z.string().regex(/^[0-9a-f]{32}$/);
const snapshotSchema=z.strictObject({
  from:day,to:day,
  roster:z.array(z.strictObject({studentId:z.string().regex(/^\d+$/),recordKey:recordKey.optional(),firstName:z.string(),lastName:z.string(),
    preferredName:z.string(),graduationYear:z.number().int().nullable(),active:z.boolean()})),
  daily:z.array(z.strictObject({studentId:z.string().regex(/^\d+$/),recordKey:recordKey.optional(),day,totalMs:z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)})),
}).refine(v=>v.from<=v.to);

type Cell=string|number|null;
type Dataset={
  id:number; title:string; ownership:string; columns:number; rows:Cell[][];
};
function datasets(t:Omit<PublishTarget,'marker'>,s:SeasonalSnapshot):Dataset[]{
  const stable=t.layout!==undefined,live=t.layout==='live';
  const titles=t.layout==='live'?liveSeasonTitles(t.seasonLabel):stable?sampleTabTitles:{roster:t.seasonLabel+' Roster',daily:t.seasonLabel+' Daily hours'};
  const prefix=(headers:Cell[],description:string):Cell[][]=>[
    ...(stable?[[description]]:[]),
    ['Season',t.seasonLabel],['Season dates (from / to)',s.from,s.to],
    ['Last synced (Central)',new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeStyle:'long',timeZone:'America/Chicago'}).format(new Date(t.publishedAt))],
    headers,
  ];
  // Daily dates are real serial-number dates and hours retain raw numeric precision.
  const dateSerial=(date:string)=>Date.parse(date+'T00:00:00Z')/86_400_000+25569;
  return [
    {id:t.rosterTabId,title:titles.roster,ownership:t.seasonId+':roster',columns:live?7:6,
      rows:[...prefix(['Student ID','First name','Last name','Preferred name','Graduation year','Status',...(live?['STARK record key']:[])],'Read only: STARK updates this roster. Make student changes in STARK Admin.'),
        ...s.roster.map(r=>[r.studentId,r.firstName,r.lastName,r.preferredName,r.graduationYear,r.active?'Active':'Inactive',...(live?[r.recordKey??'']:[])])]},
    {id:t.dailyHoursTabId,title:titles.daily,ownership:t.seasonId+':daily',columns:live?4:3,
      rows:[...prefix(['Student ID','Date','Total hours',...(live?['STARK record key']:[])],'Read only: STARK updates daily totals. Use '+(t.layout==='live'?'Hours report':'Sample Hours report')+' to choose dates.'),
        ...s.daily.map(r=>[r.studentId,dateSerial(r.day),r.totalMs/3_600_000,...(live?[r.recordKey??'']:[])])]},
  ];
}
// Bind the marker to the data, destination and timestamp. A retry cannot
// accidentally acknowledge a different snapshot under an earlier job marker.
export function snapshotMarker(target:Omit<PublishTarget,'marker'>,snapshot:SeasonalSnapshot):string{
  return createHash('sha256').update(JSON.stringify([target.workbookId,target.publishedAt,datasets(target,snapshot)])).digest('hex');
}
const developerMetadata=z.object({
  metadataId:z.number().int().nonnegative(),metadataKey:z.string(),metadataValue:z.string().optional(),
  visibility:z.string(),location:z.object({sheetId:z.number().int().optional()}),
});
const grid=z.object({rowCount:z.number().int().positive(),columnCount:z.number().int().positive()});
const protection=z.object({
  range:z.object({sheetId:z.number().int(),startRowIndex:z.number().optional(),endRowIndex:z.number().optional(),
    startColumnIndex:z.number().optional(),endColumnIndex:z.number().optional()}).optional(),
  warningOnly:z.boolean().optional(),requestingUserCanEdit:z.boolean().optional(),
  unprotectedRanges:z.array(z.unknown()).optional(),
  editors:z.object({users:z.array(z.string()).optional(),groups:z.array(z.string()).optional(),domainUsersCanEdit:z.boolean().optional()}).optional(),
});
const sheetSchema=z.object({
  properties:z.object({sheetId:z.number().int().nonnegative().default(0),title:z.string(),sheetType:z.string().default('GRID'),gridProperties:grid.optional()}),
  developerMetadata:z.array(developerMetadata).optional(),protectedRanges:z.array(protection).optional(),
});
type Sheet=z.infer<typeof sheetSchema>;
const workbookSchema=z.object({spreadsheetId:z.string(),sheets:z.array(sheetSchema).optional()});
const propertyFields='properties(sheetId,title,sheetType,gridProperties(rowCount,columnCount))';
const listFields='spreadsheetId,sheets('+propertyFields+')';
const detailFields='spreadsheetId,sheets('+propertyFields+',developerMetadata(metadataId,metadataKey,metadataValue,visibility,location(sheetId)),protectedRanges(range,warningOnly,requestingUserCanEdit,unprotectedRanges,editors))';

function appMetadata(s:Sheet,key:string){
  return (s.developerMetadata??[]).filter(m=>m.metadataKey===key&&m.visibility==='PROJECT'&&m.location.sheetId===s.properties.sheetId);
}
const find=(sheets:Sheet[],d:Dataset)=>sheets.find(s=>s.properties.sheetId===d.id);
// Only portable reason codes leave this transport. Never reveal provider
// bodies, tab IDs, metadata values or editor addresses.
function markerResult(sheets:Sheet[],ds:Dataset[],email:string,value:string,verifiedOwners?:ReadonlySet<string>):'published'|UnconfirmedResult|'verify_owner' {
  let needsOwner=false;
  for(const d of ds){
    const s=find(sheets,d);
    if(!s||s.properties.title!==d.title||s.properties.sheetType!=='GRID'||
      s.properties.gridProperties?.columnCount!==d.columns)return 'write_unconfirmed_tabs';
    const owner=appMetadata(s,metadataKey),markers=appMetadata(s,markerKey);
    if(owner.length!==1||owner[0]!.metadataValue!==d.ownership||markers.length!==1)return 'write_unconfirmed_metadata';
    if(markers[0]!.metadataValue!==value)return 'write_unconfirmed_marker';
    // Explicit zero start indexes and omitted start indexes both mean the
    // beginning of a sheet. End indexes must stay absent (unbounded).
    const p=(s.protectedRanges??[]).filter(p=>p.range?.sheetId===d.id&&
      (p.range.startRowIndex??0)===0&&p.range.endRowIndex===undefined&&
      (p.range.startColumnIndex??0)===0&&p.range.endColumnIndex===undefined&&
      p.warningOnly!==true&&p.requestingUserCanEdit===true&&!p.unprotectedRanges?.length);
    if(p.length!==1)return 'write_unconfirmed_protection';
    const editors=p[0]!.editors;
    if(!editors?.users?.length||editors.groups?.length||editors.domainUsersCanEdit===true)
      return 'write_unconfirmed_editors';
    const users=editors.users.map(u=>u.toLowerCase());
    // Google always permits the actual workbook owner to edit; the API can
    // list that owner alongside the service account. Never infer ownership
    // from an extra editor or the signed-in STARK administrator.
    if(users.every(u=>u===email.toLowerCase()))continue;
    if(!verifiedOwners){needsOwner=true;continue;}
    if(!users.every(u=>u===email.toLowerCase()||verifiedOwners.has(u)))return 'write_unconfirmed_editors';
    // The enclosing protection also explicitly confirms the requesting
    // service account can edit, even if Google omits it from users.
  }
  return needsOwner?'verify_owner':'published';
}

// Only resolve owner metadata for the already configured workbook, only
// when an otherwise valid protection lists extra individual editors.
const ownerScope='https://www.googleapis.com/auth/drive.metadata.readonly';
const ownerSchema=z.object({id:z.string(),mimeType:z.literal('application/vnd.google-apps.spreadsheet'),
  driveId:z.string().optional(),owners:z.array(z.object({emailAddress:z.email()})).min(1).max(4)});
async function workbookOwners(credentials:string|undefined,workbookId:string,fetcher:typeof fetch):Promise<ReadonlySet<string>|null>{
  const token=await getSheetsToken(credentials,ownerScope,AbortSignal.timeout(6000),fetcher);
  if('error' in token)return null;
  try{
    const url=new URL('https://www.googleapis.com/drive/v3/files/'+workbookId);
    url.searchParams.set('fields','id,mimeType,driveId,owners(emailAddress)');
    url.searchParams.set('supportsAllDrives','true');
    const response=await fetcher(url,{method:'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(6000),
      headers:{Authorization:'Bearer '+token.token}});
    if(!response.ok){await response.body?.cancel();return null;}
    const result=ownerSchema.safeParse(await response.json());
    // Shared-drive files have no individual owner. Never treat drive
    // members or organizers as owners or grant them extra edit authority.
    if(!result.success||result.data.id!==workbookId||result.data.driveId)return null;
    return new Set(result.data.owners.map(o=>o.emailAddress.toLowerCase()));
  }catch{return null;}
}
const sameTitle=(a:string,b:string)=>a.toLowerCase()===b.toLowerCase();
const addMetadata=(sheetId:number,key:string,value:string)=>({createDeveloperMetadata:{developerMetadata:{
  metadataKey:key,metadataValue:value,visibility:'PROJECT',location:{sheetId}
}}});
function requestsFor(d:Dataset,current:Sheet|undefined,t:PublishTarget,email:string){
  const headerRows=t.layout!==undefined?5:4;
  const rowCount=Math.max(d.rows.length,current?.properties.gridProperties?.rowCount??0,headerRows+1);
  const requests:unknown[]=[];
  if(!current){
    requests.push({addSheet:{properties:{sheetId:d.id,title:d.title,gridProperties:{rowCount,columnCount:d.columns,frozenRowCount:headerRows}}}});
    requests.push(addMetadata(d.id,metadataKey,d.ownership),addMetadata(d.id,markerKey,t.marker));
    requests.push({addProtectedRange:{protectedRange:{range:{sheetId:d.id},description:'STARK managed data',warningOnly:false,editors:{users:[email]}}}});
  }else{
    if(rowCount!==current.properties.gridProperties?.rowCount)
      requests.push({updateSheetProperties:{properties:{sheetId:d.id,gridProperties:{rowCount}},fields:'gridProperties.rowCount'}});
    requests.push({updateDeveloperMetadata:{
      dataFilters:[{developerMetadataLookup:{metadataId:appMetadata(current,markerKey)[0]!.metadataId}}],
      developerMetadata:{metadataValue:t.marker},fields:'metadataValue'
    }});
  }
  const range={sheetId:d.id,startRowIndex:0,endRowIndex:rowCount,startColumnIndex:0,endColumnIndex:d.columns};
  // An explicit range clears obsolete values after the new data ends. All
  // strings are literal stringValue, never user-entered formulas.
  requests.push({updateCells:{range,rows:d.rows.map(row=>({values:row.map(value=>
    value===null?{}:{userEnteredValue:typeof value==='number'?{numberValue:value}:{stringValue:value}}
  )})),fields:'userEnteredValue'}});
  const format=(startRowIndex:number,startColumnIndex:number,endColumnIndex:number,userEnteredFormat:unknown)=>({
    repeatCell:{range:{sheetId:d.id,startRowIndex,endRowIndex:rowCount,startColumnIndex,endColumnIndex},
      cell:{userEnteredFormat},fields:'userEnteredFormat.numberFormat'}});
  requests.push(format(headerRows,0,1,{numberFormat:{type:'TEXT',pattern:'@'}}));
  if(d.id===t.dailyHoursTabId){
    requests.push(format(headerRows,1,2,{numberFormat:{type:'DATE',pattern:'yyyy-mm-dd'}}));
    requests.push(format(headerRows,2,3,{numberFormat:{type:'NUMBER',pattern:'0.00'}}));
  }
  requests.push({repeatCell:{range:{sheetId:d.id,startRowIndex:headerRows-1,endRowIndex:headerRows,startColumnIndex:0,endColumnIndex:d.columns},
    cell:{userEnteredFormat:{textFormat:{bold:true}}},fields:'userEnteredFormat.textFormat.bold'}});
  if(t.layout!==undefined){
    // Keep the instructions visible without allowing them to expand column A.
    requests.push({repeatCell:{range:{sheetId:d.id,startRowIndex:0,endRowIndex:1,startColumnIndex:0,endColumnIndex:1},
      cell:{userEnteredFormat:{textFormat:{bold:true},wrapStrategy:'WRAP'}},fields:'userEnteredFormat.textFormat.bold,userEnteredFormat.wrapStrategy'}});
    if(!current)requests.push({updateDimensionProperties:{range:{sheetId:d.id,dimension:'COLUMNS',startIndex:0,endIndex:1},properties:{pixelSize:260},fields:'pixelSize'}},
      {updateDimensionProperties:{range:{sheetId:d.id,dimension:'ROWS',startIndex:0,endIndex:1},properties:{pixelSize:64},fields:'pixelSize'}});
  }else if(!current)requests.push({autoResizeDimensions:{dimensions:{sheetId:d.id,dimension:'COLUMNS',startIndex:0,endIndex:d.columns}}});
  return requests;
}

// Validate the entire snapshot before fetching any token; all writing occurs in
// a single atomic batch. Never adopt a user tab based on its title, delete a
// sheet or try to repair someone else's protection. Known IDs and metadata are
// both required. A lost response is reconciled by the exact marker on both tabs.
export type LiveReportContext={plan:ReportPlan;previousIndexMarker?:string};
const validateLiveReport=(target:PublishTarget,context:LiveReportContext)=>{
  const {plan,previousIndexMarker}=context;
  const active=plan.seasons.filter(s=>s.state==='Active');
  const ids=[target.rosterTabId,target.dailyHoursTabId,plan.reportId,plan.indexId];
  return plan.live===true&&plan.stable===true&&new Set(ids).size===ids.length&&ids.every(v=>id.safeParse(v).success)&&
    plan.reportTitle==='Hours report'&&plan.indexTitle==='Read only - Seasons'&&
    plan.seasons.length>0&&plan.seasons.length<=100&&new Set(plan.seasons.map(s=>s.label)).size===plan.seasons.length&&
    plan.seasons.every(s=>day.safeParse(s.from).success&&day.safeParse(s.to).success&&s.from<=s.to&&
      (s.state==='Active'||s.state==='Archived')&&s.rosterTitle===liveSeasonTitles(s.label).roster&&s.dailyTitle===liveSeasonTitles(s.label).daily)&&
    active.length===1&&active[0]?.label===target.seasonLabel&&plan.defaultSeason===target.seasonLabel&&
    (previousIndexMarker===undefined?target.mode==='create'&&plan.seasons.length===1:marker.safeParse(previousIndexMarker).success);
};
// For real recovery, the job's committed target/marker is the authority. The
// database may have changed since the first attempt. Verify metadata only;
// never reconstruct a changed snapshot or blindly repeat a mutation.
export async function publishSeasonalSnapshot(credentials:string|undefined,target:PublishTarget,snapshot:SeasonalSnapshot|null,fetcher:typeof fetch=fetch,verifyOnly=false,includeSampleReport=false,liveReport?:LiveReportContext):Promise<PublishResult>{
  if(!targetSchema.safeParse(target).success||target.seasonLabel!==target.seasonLabel.trim())return 'invalid_target';
  if((target.layout==='live')!==!!liveReport||liveReport&&(includeSampleReport||!validateLiveReport(target,liveReport)))return 'invalid_target';
  const active=liveReport?.plan.seasons.find(s=>s.state==='Active');
  if(snapshot===null&&(!verifyOnly||!active))return 'invalid_snapshot';
  if(snapshot!==null){
    if(snapshot.roster.length+(target.layout!==undefined?5:4)>maxGridRows||snapshot.daily.length+(target.layout!==undefined?5:4)>maxGridRows)return 'snapshot_too_large';
    if(!snapshotSchema.safeParse(snapshot).success||active&&(snapshot.from!==active.from||snapshot.to!==active.to))return 'invalid_snapshot';
    const live=target.layout==='live';
    const identity=(r:{studentId:string;recordKey?:string})=>live?r.recordKey:r.studentId;
    const roster=new Map(snapshot.roster.map(r=>[identity(r),r.studentId])),seen=new Set<string>();
    if(roster.has(undefined)||roster.size!==snapshot.roster.length)return 'invalid_snapshot';
    for(const r of snapshot.daily){
      const studentKey=identity(r),key=studentKey+':'+r.day;
      if(!studentKey||roster.get(studentKey)!==r.studentId||r.day<snapshot.from||r.day>snapshot.to||seen.has(key))return 'invalid_snapshot';
      seen.add(key);
    }
    if(target.marker!==snapshotMarker(target,snapshot))return 'invalid_snapshot';
  }
  const ds=datasets(target,snapshot??{from:active!.from,to:active!.to,roster:[],daily:[]});
  const report=liveReport?.plan??(includeSampleReport?sampleReportPlan(target,snapshot!):null);
  const index=report?reportIndex(report):null;
  const expected=report&&index?[...ds,index,{id:report.reportId,title:report.reportTitle}]:ds;
  if(ds.some(d=>d.rows.length>maxGridRows))return 'snapshot_too_large';
  const email=sheetsServiceAccountEmail(credentials);
  const token=await getSheetsToken(credentials,writeScope,AbortSignal.timeout(6000),fetcher);
  if('error' in token)return token.error;
  if(!email)return 'credentials_invalid';
  const base='https://sheets.googleapis.com/v4/spreadsheets/'+target.workbookId;
  const call=(path:string,body?:string)=>fetcher(base+path,{method:body?'POST':'GET',redirect:'error',cache:'no-store',
    signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+token.token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body}:{})});
  const get=async(query:URLSearchParams):Promise<Sheet[]|'access_denied'|'google_unavailable'>=>{
    try{
      const res=await call('?'+query.toString());
      if(!res.ok){await res.body?.cancel();return [401,403,404].includes(res.status)?'access_denied':'google_unavailable';}
      const parsed=workbookSchema.safeParse(await res.json());
      return parsed.success&&parsed.data.spreadsheetId===target.workbookId?parsed.data.sheets??[]:'google_unavailable';
    }catch{return 'google_unavailable';}
  };
  const read=async()=>{
    // Discover collisions using only sheet properties. Fetch metadata and
    // protection only for the two known IDs/titles, never unrelated staff
    // tab metadata/editor identities or any cell values.
    const listed=await get(new URLSearchParams({fields:listFields,includeGridData:'false'}));
    if(typeof listed==='string')return listed;
    const present=expected.flatMap(d=>{
      const match=listed.find(s=>s.properties.sheetId===d.id&&(s.properties.title===d.title||d.id===report?.reportId));
      return match?[{id:d.id,title:match.properties.title}]:[];
    });
    if(!present.length)return listed;
    const query=new URLSearchParams({fields:detailFields,includeGridData:'false'});
    for(const d of present)query.append('ranges',"'"+d.title.replaceAll("'","''")+"'");

    const detail=await get(query);
    if(typeof detail==='string')return detail;
    return listed.map(s=>detail.find(v=>v.properties.sheetId===s.properties.sheetId&&present.some(d=>d.id===v.properties.sheetId))??s);
  };
  let ownerLookup:Promise<ReadonlySet<string>|null>|undefined;
  const verify=async(sheets:Sheet[],value:string,targets:Dataset[]=ds):Promise<'published'|UnconfirmedResult>=>{
    const result=markerResult(sheets,targets,email,value);
    if(result!=='verify_owner')return result;
    const owners=await (ownerLookup??=workbookOwners(credentials,target.workbookId,fetcher));
    if(!owners)return 'write_unconfirmed_owner';
    const checked=markerResult(sheets,targets,email,value,owners);
    return checked==='verify_owner'?'write_unconfirmed_owner':checked;
  };
  const reportState=async(sheets:Sheet[],allowPrevious=false):Promise<'missing'|'missing_report'|'ready'|'previous'|UnconfirmedResult>=>{
    if(!report||!index)return 'ready';
    const reportSheet=sheets.find(s=>s.properties.sheetId===report.reportId);
    const indexSheet=find(sheets,index);
    if(!reportSheet&&!indexSheet&&!sheets.some(s=>sameTitle(s.properties.title,report.reportTitle)||sameTitle(s.properties.title,index.title)))return liveReport?.previousIndexMarker?'write_unconfirmed_report':'missing';
    // The staff report is deliberately editable. Do not read/write its cells,
    // but require its original project ownership tag before considering it ours.
    if(reportSheet&&(reportSheet.properties.sheetType!=='GRID'||
      appMetadata(reportSheet,metadataKey).length!==1||
      appMetadata(reportSheet,metadataKey)[0]!.metadataValue!==report.ownership+':report'))return 'write_unconfirmed_report';
    // Sample sync is an explicit rehearsal. If the managed report is gone
    // but the owned, protected index is intact, a new confirmed sample sync
    // can restore just the missing report. Never adopt a colliding staff tab
    // or overwrite a renamed/existing report. This is not a live-report policy.
    const result=await verify(sheets,index.marker,[index]);
    if(result!=='published'){
      if(allowPrevious&&liveReport?.previousIndexMarker&&reportSheet&&await verify(sheets,liveReport.previousIndexMarker,[index])==='published')return 'previous';
      return result;
    }
    if(reportSheet)return 'ready';
    if(liveReport)return 'write_unconfirmed_report';
    return sheets.some(s=>sameTitle(s.properties.title,report.reportTitle))?'write_unconfirmed_report':'missing_report';
  };
  const before=await read();
  if(typeof before==='string')return verifyOnly?'write_unconfirmed_response':before;
  const verification=await verify(before,target.marker);
  if(verifyOnly){
    if(verification!=='published')return verification;
    const state=await reportState(before);
    // An interrupted job created on a prior release could have no report.
    // No write is permitted during recovery. A later refresh installs it.
    return state==='ready'||!liveReport&&(state==='missing'||state==='missing_report')?'published':state==='previous'||state==='missing'||state==='missing_report'?'write_unconfirmed_report':state;
  }
  const state=await reportState(before,true);
  if(state!=='ready'&&state!=='missing'&&state!=='missing_report'&&state!=='previous')return state==='write_unconfirmed_owner'?'owner_verification_unavailable':'target_conflict';
  if(verification==='published'&&state==='ready')return 'published';
  if(verification==='published'&&state==='previous')return 'target_conflict';
  if(target.mode==='create'){
    if(verification!=='published'&&ds.some(d=>before.some(s=>s.properties.sheetId===d.id||sameTitle(s.properties.title,d.title))))return 'target_conflict';
  }else {
    const previous=verification==='published'?verification:await verify(before,target.previousMarker!);
    if(previous!=='published')return previous==='write_unconfirmed_owner'?'owner_verification_unavailable':'target_conflict';
  }
  if(ds.some(d=>(find(before,d)?.properties.gridProperties?.rowCount??0)>maxGridRows))return 'snapshot_too_large';
  const requests=ds.flatMap(d=>requestsFor(d,find(before,d),target,email));
  if(report&&(state==='missing'||state==='missing_report'))requests.push(...starterReportRequests(report,email,state==='missing'));
  // A stable sample index is protected and refreshed together with the raw
  // data, including whenever the configuration dates change.
  if(report?.stable&&!liveReport&&index&&state!=='missing')requests.push(...refreshSampleIndexRequests(report));
  if(liveReport&&index&&state==='previous'){
    const current=find(before,index)!;
    if(current.properties.gridProperties!.rowCount>maxGridRows)return 'snapshot_too_large';
    requests.push(...refreshLiveIndexRequests(liveReport.plan,current.properties.gridProperties!.rowCount,appMetadata(current,markerKey)[0]!.metadataId));
  }
  const body=JSON.stringify({requests,includeSpreadsheetInResponse:false});
  if(Buffer.byteLength(body)>maxRequestBytes)return 'snapshot_too_large';
  try{
    const response=await call(':batchUpdate',body);
    const status=response.status;
    await response.body?.cancel();
    // Definite rejections are atomic; an ambiguous network response requires
    // verification and must not blindly repeat the mutation.
    if(!response.ok&&status>=400&&status<500&&status!==408&&status!==429)
      return [401,403,404].includes(status)?'access_denied':status===409||status===400?'target_conflict':'google_unavailable';
  }catch{/* Read back both markers; no retry of the batch. */}
  const after=await read();ownerLookup=undefined;
  if(typeof after==='string')return 'write_unconfirmed_response';
  const verified=await verify(after,target.marker);
  if(verified!=='published')return verified;
  const finalReport=await reportState(after);
  return finalReport==='ready'?'published':finalReport==='missing'||finalReport==='missing_report'||finalReport==='previous'?'write_unconfirmed_report':finalReport;
}
