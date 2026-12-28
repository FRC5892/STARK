import {createHash} from 'node:crypto';
import type {createDatabase} from './database.js';
import {rosterLock,type Transaction} from './transaction-locks.js';
import {publishSeasonalSnapshot,snapshotMarker,type PublishTarget,type PublishResult} from './sheets-publisher.js';
import {sampleTabTitles} from './sheets-report.js';
import type {SeasonalSnapshot} from './sheets-snapshot.js';

type Database=ReturnType<typeof createDatabase>;
type Draft={id:string;connectionId:string;revision:number;label:string;fromDay:string;toDay:string};
type Connection={id:string;revision:number;workbookId:string};
type Run={id:string;attempt:number;state:string;startedAt:Date|null;finishedAt:Date|null;leaseUntil:Date|null;snapshotMarker:string|null;
  rosterTabId:number|null;dailyHoursTabId:number|null;errorCode:string|null};
export type SampleTransport=(credentials:string|undefined,target:PublishTarget,snapshot:SeasonalSnapshot,verifyOnly:boolean)=>Promise<PublishResult>;
export const sampleTransport:SampleTransport=(credentials,target,snapshot,verifyOnly)=>publishSeasonalSnapshot(credentials,target,snapshot,fetch,verifyOnly,true);
// Allow two bounded owner-metadata lookups plus Sheets requests.
const leaseMs=120_000;

export async function syncLock(tx:Transaction){
  await tx.query(tx.raw.sql`SELECT pg_advisory_xact_lock(5892, 6246)::text AS locked`.returnsRow({locked:'pg/text@1'}).build());
}
const unconfirmed=(code:string|null|undefined)=>code==='write_unconfirmed'||code?.startsWith('write_unconfirmed_')===true;
const runningOrUncertain=(run:Run|null|undefined)=>!!run&&(run.state==='running'||unconfirmed(run.errorCode));
export async function draftHasUnresolvedSample(tx:Transaction,draft:Draft){
  const latest=await tx.orm.public.SheetSyncRun.where({mode:'sample',seasonId:draft.id,seasonRevision:draft.revision})
    .orderBy(r=>r.queuedAt.desc()).first();
  return runningOrUncertain(latest);
}
function plan(draft:Draft,connection:Connection,legacy=false){
  const digest=createHash('sha256').update(legacy?'stark-sample-v1:'+draft.id+':'+draft.revision:'stark-stable-sample-v2:'+connection.id).digest();
  const rosterTabId=(digest.readUInt32BE(0)&0x7fffffff)||1;
  let dailyHoursTabId=(digest.readUInt32BE(4)&0x7fffffff)||2;
  if(dailyHoursTabId===rosterTabId)dailyHoursTabId=rosterTabId===2147483647?1:rosterTabId+1;
  const hex=digest.toString('hex');
  // Separate ownership namespace from the real season, even on the same workbook.
  const seasonId=hex.slice(0,8)+'-'+hex.slice(8,12)+'-4'+hex.slice(13,16)+'-a'+hex.slice(17,20)+'-'+hex.slice(20,32);
  const seasonLabel=legacy?'STARK Sample '+draft.label.slice(0,24).trim()+' '+draft.id.slice(0,8)+'-r'+draft.revision:'STARK Sample';
  return {seasonId,seasonLabel,rosterTabId,dailyHoursTabId,...(legacy?{}:{layout:'stable-sample' as const})};
}
function sampleSnapshot(draft:Draft):SeasonalSnapshot{
  const next=new Date(draft.fromDay+'T00:00:00Z');next.setUTCDate(next.getUTCDate()+1);
  const nextDay=next.toISOString().slice(0,10);
  const day=next.getUTCFullYear()<=9999&&nextDay<=draft.toDay?nextDay:draft.fromDay;
  return {from:draft.fromDay,to:draft.toDay,roster:[
    {studentId:'00000000001234',firstName:'Casey',lastName:'Sample',preferredName:'',graduationYear:null,active:true},
    {studentId:'00000000001235',firstName:'Jordan',lastName:'Sample',preferredName:'Jay',graduationYear:null,active:false},
    {studentId:'00000000001236',firstName:'Avery',lastName:'Sample',preferredName:'',graduationYear:null,active:true},
  ],daily:[
    {studentId:'00000000001234',day:draft.fromDay,totalMs:9_012_345},
    {studentId:'00000000001235',day,totalMs:0},
  ]};
}
const scope=(draft:Draft,connection:Connection)=>({mode:'sample',connectionId:connection.id,seasonId:draft.id,
  seasonRevision:draft.revision,connectionRevision:connection.revision});
export async function sampleStatus(db:Database,draft:Draft,connection:Connection,clock=()=>new Date()){
  const runs=db.orm.public.SheetSyncRun.where(scope(draft,connection));
  const stable=plan(draft,connection);
  const current=await runs.orderBy(r=>r.queuedAt.desc()).first();
  const legacy=runningOrUncertain(current)&&current?.rosterTabId!==stable.rosterTabId;
  const target=legacy?plan(draft,connection,true):stable;
  const selected=runs.where({rosterTabId:target.rosterTabId,dailyHoursTabId:target.dailyHoursTabId});
  const [last,success]=await Promise.all([selected.orderBy(r=>r.queuedAt.desc()).first(),
    selected.where({state:'succeeded'}).orderBy(r=>r.queuedAt.desc()).first()]);
  const recovering=runningOrUncertain(last)&&!(last?.state==='running'&&last.leaseUntil&&last.leaseUntil>clock());
  return {rosterTitle:legacy?target.seasonLabel+' Roster':sampleTabTitles.roster,dailyTitle:legacy?target.seasonLabel+' Daily hours':sampleTabTitles.daily,
    state:recovering?'unconfirmed':last?.state==='running'?'running':last?.state==='succeeded'?'succeeded':last?.state==='failed'?'failed':'idle',
    lastSuccessfulAt:success?.startedAt?.toISOString()??null,error:recovering?(unconfirmed(last?.errorCode)?last!.errorCode:'write_unconfirmed'):last?.errorCode??null};
}
type JobResult={status:number;error?:string;result?:PublishResult};

// Persist the exact target and marker before any network I/O. The only
// snapshot source here is synthetic constants; no attendance/student query.
export async function runSampleSync(db:Database,actorId:string,expectedRevision:number,credentials:string|undefined,
  transport:SampleTransport=sampleTransport,clock=()=>new Date(),checkOnly=false):Promise<JobResult>{
  const claim=await db.transaction(async tx=>{
    await rosterLock(tx);await syncLock(tx);
    const actor=await tx.orm.public.User.where({id:actorId}).first();
    if(!actor?.active||!actor.googleSubject||actor.role!=='SYSTEM_ADMIN')return {error:'forbidden',status:403} as const;
    const draft=await tx.orm.public.SheetSyncSeason.where({slot:'draft'}).first();
    if(!draft||draft.revision!==expectedRevision||draft.state!=='draft')return {error:'stale_configuration',status:409} as const;
    const connection=await tx.orm.public.SheetSyncConnection.where({id:draft.connectionId}).first();
    if(!connection)return {error:'stale_configuration',status:409} as const;
    // Future live publisher shares this lock/claim lane. A draft rehearsal must
    // not run while ANY other job on this workbook may still be writing.
    const scoped=tx.orm.public.SheetSyncRun.where(scope(draft,connection));
    const last=await scoped.orderBy(r=>r.queuedAt.desc()).first();
    const now=clock();
    if(last?.state==='running'&&last.leaseUntil&&last.leaseUntil>now)return {error:'sync_in_progress',status:409} as const;
    const other=await tx.query(tx.raw.sql`
      SELECT count(*)::text AS count FROM sheet_sync_runs
      WHERE connection_id=${connection.id}::uuid AND (state='running' OR error_code='write_unconfirmed' OR starts_with(error_code,'write_unconfirmed_'))
        AND id::text <> ${last?.id??''}
    `.returnsRow({count:'pg/text@1'}).build());
    if(Number(other[0]?.count??0)>0)return {error:'sync_in_progress',status:409} as const;
    const recovering=runningOrUncertain(last);
    const stable=plan(draft,connection);
    // Reconcile any v1 in-flight revision with precisely its old IDs/marker.
    // New publications use one v2 sample set per workbook connection.
    const legacy=recovering&&last?.rosterTabId!==stable.rosterTabId;
    const proposed=legacy?plan(draft,connection,true):stable;
    const history=legacy?scoped:tx.orm.public.SheetSyncRun.where({mode:'sample',connectionId:connection.id});
    const prior=await history.where({state:'succeeded',rosterTabId:proposed.rosterTabId,dailyHoursTabId:proposed.dailyHoursTabId})
      .orderBy(r=>r.queuedAt.desc()).first();
    if(checkOnly&&!recovering)return last?.state==='succeeded'?{verified:true,status:200} as const:{error:'stale_configuration',status:409} as const;
    const startedAt=recovering?last!.startedAt:now;
    if(!startedAt)throw new Error('Missing sample start time');
    const targetBase:Omit<PublishTarget,'marker'>={...proposed,workbookId:connection.workbookId,
      mode:prior?'refresh':'create',...(prior?.snapshotMarker?{previousMarker:prior.snapshotMarker}:{}),publishedAt:startedAt.toISOString()};
    const snapshot=sampleSnapshot(draft);
    const target:PublishTarget={...targetBase,marker:snapshotMarker(targetBase,snapshot)};
    const leaseUntil=new Date(now.getTime()+leaseMs);
    let run;
    if(recovering){
      if(last!.snapshotMarker!==target.marker||last!.rosterTabId!==target.rosterTabId||last!.dailyHoursTabId!==target.dailyHoursTabId)
        return {error:'sample_recovery_required',status:409} as const;
      run=await scoped.where({id:last!.id}).updateFirst({state:'running',attempt:last!.attempt+1,leaseUntil,finishedAt:null,errorCode:null});
    }else{
      run=await tx.orm.public.SheetSyncRun.create({...scope(draft,connection),trigger:'manual',actorId,state:'running',queuedAt:now,startedAt,
        attempt:1,leaseUntil,snapshotMarker:target.marker,rosterTabId:target.rosterTabId,dailyHoursTabId:target.dailyHoursTabId,
        rosterCount:snapshot.roster.length,dailyHoursCount:snapshot.daily.length});
    }
    if(!run)throw new Error('Missing sample run');
    return {status:200 as const,run,target,snapshot,recovering};
  });
  if('error' in claim)return {status:claim.status,error:claim.error};
  if('verified' in claim)return {status:200,result:'published'};
  let result:PublishResult;
  try{result=await transport(credentials,claim.target,claim.snapshot,claim.recovering);}
  catch{result='write_unconfirmed';}
  // A recovery check is read-only, and never turns uncertainty into permission
  // for a new write unless the exact marker is verified.
  if(claim.recovering&&result!=='published'&&!unconfirmed(result))result='write_unconfirmed';
  const finalized=await db.transaction(async tx=>{
    await syncLock(tx);
    const current=await tx.orm.public.SheetSyncRun.where({id:claim.run.id}).first();
    if(!current||current.state!=='running'||current.attempt!==claim.run.attempt)return false;
    await tx.orm.public.SheetSyncRun.where({id:current.id}).updateFirst({state:result==='published'?'succeeded':'failed',
      finishedAt:clock(),leaseUntil:null,errorCode:result==='published'?null:result});
    return true;
  });
  if(!finalized)return {status:409,error:'sync_in_progress'};
  return {status:200,result};
}
