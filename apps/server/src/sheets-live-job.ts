import {createHash} from 'node:crypto';
import type {createDatabase} from './database.js';
import {meetingDay} from './attendance.js';
import {rosterLock,type Transaction} from './transaction-locks.js';
import {syncLock} from './sheets-sample-job.js';
import {approvalSchema,verifyWorkbookAudience,type WorkbookAudienceApproval} from './sheets-audience.js';
import {loadSeasonalSnapshot,type SeasonalSnapshot} from './sheets-snapshot.js';
import {liveReportPlan,liveSeasonTitles,reportIndex,type ReportSeason} from './sheets-report.js';
import {publishApprovedSeasonalSnapshot,snapshotMarker,type PublishTarget,type PublishResult,type LiveReportContext} from './sheets-publisher.js';

type Database=ReturnType<typeof createDatabase>;
type Trigger={kind:'manual';actorId:string;expectedRevision:number}|{kind:'scheduled'};
type JobResult={status:number;error?:string;result?:PublishResult|'not_due'|'paused'};
type Connection={id:string;workbookId:string;enabled:boolean;revision:number;audienceApproval:unknown;reportIndexMarker:string|null};
type Season={id:string;connectionId:string;label:string;fromDay:string;toDay:string;revision:number;rosterTabId:number|null;dailyHoursTabId:number|null;
  state:string;lastPublishedAt:Date|null;snapshotMarker:string|null};
type Run={id:string;state:string;attempt:number;leaseUntil:Date|null;startedAt:Date|null;queuedAt:Date;finishedAt:Date|null;snapshotMarker:string|null;errorCode:string|null};
export type LiveTransport=(credentials:string|undefined,target:PublishTarget,snapshot:SeasonalSnapshot|null,
  approval:WorkbookAudienceApproval,verifyOnly:boolean,report:LiveReportContext)=>Promise<PublishResult>;
const transport:LiveTransport=(credentials,target,snapshot,approval,verifyOnly,report)=>{
  // Bound the whole provider phase, not each request independently. A lost
  // mutation response remains unconfirmed and the durable job recovers by
  // readback. Leave time for finalization within the hosting request window.
  const deadline=AbortSignal.timeout(40_000);
  const bounded:typeof fetch=(input,init)=>fetch(input,{...init,signal:init?.signal?AbortSignal.any([deadline,init.signal]):deadline});
  return publishApprovedSeasonalSnapshot(credentials,target,snapshot,approval,bounded,verifyOnly,report);
};
const leaseMs=180_000;
const maxAttempts=4;
const unconfirmed=(value:string|null|undefined)=>value==='write_unconfirmed'||value?.startsWith('write_unconfirmed_')===true;
const unresolved=(run:Run|null|undefined)=>!!run&&(run.state==='running'||unconfirmed(run.errorCode));
const retryable=(value:string|null)=>value==='google_unavailable'||value==='owner_verification_unavailable'||value==='audience_unverified';
const centralTime=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',hourCycle:'h23',hour:'2-digit',minute:'2-digit'});

// No perpetual timer. The scheduler can wake this function at any time;
// eligibility and bounded backoff are always decided against durable records.
export function scheduledSyncDue(now:Date,last:Pick<Run,'state'|'attempt'|'finishedAt'|'queuedAt'|'errorCode'>|null,success:Date|null){
  const parts=centralTime.formatToParts(now);
  const hour=Number(parts.find(p=>p.type==='hour')?.value),minute=Number(parts.find(p=>p.type==='minute')?.value);
  if(hour*60+minute<75)return false;
  if(last?.state==='running')return true; // the claim will check its lease
  if(last?.state==='failed'&&(unconfirmed(last.errorCode)||retryable(last.errorCode))){
    const sameDay=meetingDay(last.queuedAt)===meetingDay(now);
    if((sameDay||unconfirmed(last.errorCode))&&last.attempt>=maxAttempts)return false;
    const delay=[60_000,300_000,900_000][Math.min(2,Math.max(0,last.attempt-1))]!;
    return !last.finishedAt||now.getTime()-last.finishedAt.getTime()>=delay;
  }
  // An authorization/protection conflict requires operator action rather
  // than repeating every day. A manual attempt can retry after repair.
  if(last?.state==='failed')return false;
  return !success||meetingDay(success)!==meetingDay(now);
}
function seasonTabIds(id:string){
  const hash=createHash('sha256').update('stark-live-season-v1:'+id).digest();
  const rosterTabId=(hash.readUInt32BE(0)&0x7fffffff)||1;
  let dailyHoursTabId=(hash.readUInt32BE(4)&0x7fffffff)||2;
  if(dailyHoursTabId===rosterTabId)dailyHoursTabId=rosterTabId===2147483647?1:rosterTabId+1;
  return {rosterTabId,dailyHoursTabId};
}
const scope=(season:Season,connection:Connection)=>({mode:'live',seasonId:season.id,connectionId:connection.id,
  seasonRevision:season.revision,connectionRevision:connection.revision});
async function unresolvedCount(tx:Transaction,connectionId:string,except?:string){
  const [row]=await tx.query(tx.raw.sql`
    SELECT count(*)::text AS count FROM sheet_sync_runs
    WHERE (state='running' OR error_code='write_unconfirmed' OR starts_with(error_code,'write_unconfirmed_'))
      AND connection_id=${connectionId}::uuid AND id::text <> ${except??''}
  `.returnsRow({count:'pg/text@1'}).build());
  return Number(row?.count??0);
}
async function reportContext(tx:Transaction,season:Season,connection:Connection):Promise<LiveReportContext>{
  const archived=await tx.orm.public.SheetSyncSeason.where({connectionId:connection.id,state:'frozen'}).all();
  const items:ReportSeason[]=[...archived.filter(s=>s.lastPublishedAt).map(s=>({
    label:s.label,from:s.fromDay,to:s.toDay,rosterTitle:liveSeasonTitles(s.label).roster,dailyTitle:liveSeasonTitles(s.label).daily,state:'Archived' as const,
  })),{label:season.label,from:season.fromDay,to:season.toDay,rosterTitle:liveSeasonTitles(season.label).roster,
    dailyTitle:liveSeasonTitles(season.label).daily,state:'Active'}];
  return {plan:liveReportPlan(connection.id,items,season.label),...(connection.reportIndexMarker?{previousIndexMarker:connection.reportIndexMarker}:{})};
}

// Activation is an explicit, verified System Admin decision, not a write.
// Keeping this separate from the job allows safe configuration with zero
// publication. Recheck revisions and authorization under the shared locks.
export async function activateLiveSeason(db:Database,actorId:string,expectedRevision:number,approval:unknown,
  confirmFinal:boolean,credentials:string|undefined,verify=verifyWorkbookAudience,expectedSeasonId?:string){
  const parsed=approvalSchema.safeParse(approval);
  if(!parsed.success)return {status:400,error:'audience_not_approved'};
  const actor=await db.orm.public.User.where({id:actorId}).first();
  if(!actor?.active||!actor.googleSubject||actor.role!=='SYSTEM_ADMIN')return {status:403,error:'forbidden'};
  const initial=await db.orm.public.SheetSyncSeason.where({slot:'draft'}).first();
  if(!initial||initial.revision!==expectedRevision||expectedSeasonId&&initial.id!==expectedSeasonId)return {status:409,error:'stale_configuration'};
  const initialConnection=await db.orm.public.SheetSyncConnection.where({id:initial.connectionId}).first();
  if(!initialConnection||parsed.data.workbookId!==initialConnection.workbookId)return {status:400,error:'audience_not_approved'};
  const verified=await verify(credentials,initialConnection.workbookId,parsed.data);
  if(verified!=='audience_verified')return {status:409,error:verified};
  return db.transaction(async tx=>{
    await rosterLock(tx);await syncLock(tx);
    const {User,SheetSyncSeason:seasons,SheetSyncConnection:connections,DataTransferAudit}=tx.orm.public;
    const currentActor=await User.where({id:actorId}).first();
    if(!currentActor?.active||!currentActor.googleSubject||currentActor.role!=='SYSTEM_ADMIN')return {status:403,error:'forbidden'};
    const draft=await seasons.where({slot:'draft'}).first();
    const connection=await connections.where({id:initialConnection.id}).first();
    if(!draft||draft.id!==initial.id||draft.revision!==expectedRevision||draft.connectionId!==initialConnection.id||
      !connection||connection.revision!==initialConnection.revision)return {status:409,error:'stale_configuration'};
    if(await unresolvedCount(tx,connection.id))return {status:409,error:'sync_in_progress'};
    const active=await seasons.where({slot:'active'}).first();
    if(active){
      // Rollover keeps the same workbook and verifies the prior final export.
      // A move to a second workbook needs an explicit archive/disconnect flow.
      if(active.connectionId!==connection.id)return {status:409,error:'workbook_change_requires_archive'};
      if(!confirmFinal||!active.lastPublishedAt||!active.snapshotMarker||draft.fromDay<=active.toDay)return {status:409,error:'confirm_final_season'};
      await seasons.where({id:active.id}).updateFirst({state:'frozen',slot:null});
    }
    const ids=seasonTabIds(draft.id);
    await seasons.where({id:draft.id}).updateFirst({...ids,state:'active',slot:'active',revision:draft.revision+1});
    await connections.where({id:connection.id}).updateFirst({enabled:true,credentialRef:'GOOGLE_SHEETS_SERVICE_ACCOUNT_JSON',
      audienceApproval:parsed.data,updatedById:actorId,revision:connection.revision+1});
    await DataTransferAudit.create({actorId,action:'SHEETS_ACTIVATED',fromDay:draft.fromDay,toDay:draft.toDay});
    return {status:200};
  });
}

export async function pauseLiveSync(db:Database,actorId:string,expectedRevision:number){
  return db.transaction(async tx=>{
    await rosterLock(tx);await syncLock(tx);
    const actor=await tx.orm.public.User.where({id:actorId}).first();
    if(!actor?.active||!actor.googleSubject||actor.role!=='SYSTEM_ADMIN')return {status:403,error:'forbidden'};
    const season=await tx.orm.public.SheetSyncSeason.where({slot:'active'}).first();
    const connection=season?await tx.orm.public.SheetSyncConnection.where({id:season.connectionId}).first():null;
    if(!season||!connection||connection.revision!==expectedRevision)return {status:409,error:'stale_configuration'};
    if(await unresolvedCount(tx,connection.id))return {status:409,error:'sync_in_progress'};
    await tx.orm.public.SheetSyncConnection.where({id:connection.id}).updateFirst({enabled:false,revision:connection.revision+1,updatedById:actorId});
    await tx.orm.public.DataTransferAudit.create({actorId,action:'SHEETS_PAUSED',fromDay:season.fromDay,toDay:season.toDay});
    return {status:200};
  });
}

// Reconfirm the actual workbook audience when resuming or changing access
// approval. Do not replace an approval while a write is unresolved.
export async function resumeLiveSync(db:Database,actorId:string,expectedRevision:number,approval:unknown,
  credentials:string|undefined,verify=verifyWorkbookAudience){
  const parsed=approvalSchema.safeParse(approval);
  if(!parsed.success)return {status:400,error:'audience_not_approved'};
  const actor=await db.orm.public.User.where({id:actorId}).first();
  if(!actor?.active||!actor.googleSubject||actor.role!=='SYSTEM_ADMIN')return {status:403,error:'forbidden'};
  const initial=await db.orm.public.SheetSyncSeason.where({slot:'active'}).first();
  const candidate=initial?await db.orm.public.SheetSyncConnection.where({id:initial.connectionId}).first():null;
  if(!initial||!candidate||candidate.revision!==expectedRevision)return {status:409,error:'stale_configuration'};
  if(candidate.workbookId!==parsed.data.workbookId)return {status:400,error:'audience_not_approved'};
  const verified=await verify(credentials,candidate.workbookId,parsed.data);
  if(verified!=='audience_verified')return {status:409,error:verified};
  return db.transaction(async tx=>{
    await rosterLock(tx);await syncLock(tx);
    const user=await tx.orm.public.User.where({id:actorId}).first();
    if(!user?.active||!user.googleSubject||user.role!=='SYSTEM_ADMIN')return {status:403,error:'forbidden'};
    const active=await tx.orm.public.SheetSyncSeason.where({slot:'active'}).first();
    const connection=await tx.orm.public.SheetSyncConnection.where({id:candidate.id}).first();
    if(!active||active.id!==initial.id||!connection||connection.revision!==expectedRevision)return {status:409,error:'stale_configuration'};
    if(await unresolvedCount(tx,connection.id))return {status:409,error:'sync_in_progress'};
    await tx.orm.public.SheetSyncConnection.where({id:connection.id}).updateFirst({enabled:true,audienceApproval:parsed.data,
      credentialRef:'GOOGLE_SHEETS_SERVICE_ACCOUNT_JSON',revision:connection.revision+1,updatedById:actorId});
    await tx.orm.public.DataTransferAudit.create({actorId,action:'SHEETS_RESUMED',fromDay:active.fromDay,toDay:active.toDay});
    return {status:200};
  });
}

// The job owns the exact target, timestamps and marker before any Google
// requests. No actual student rows or credentials are stored in the run.
export async function runLiveSync(db:Database,trigger:Trigger,credentials:string|undefined,
  publish:LiveTransport=transport,clock=()=>new Date()):Promise<JobResult>{
  const claim=await db.transaction(async tx=>{
    await rosterLock(tx);await syncLock(tx);
    if(trigger.kind==='manual'){
      const actor=await tx.orm.public.User.where({id:trigger.actorId}).first();
      if(!actor?.active||!actor.googleSubject||actor.role!=='SYSTEM_ADMIN')return {status:403,error:'forbidden'} as const;
    }
    const season=await tx.orm.public.SheetSyncSeason.where({slot:'active'}).first();
    const connection=season?await tx.orm.public.SheetSyncConnection.where({id:season.connectionId}).first():null;
    if(!season||!connection?.enabled||!season.rosterTabId||!season.dailyHoursTabId)return {status:200,result:'paused'} as const;
    if(trigger.kind==='manual'&&connection.revision!==trigger.expectedRevision)return {status:409,error:'stale_configuration'} as const;
    const approval=approvalSchema.safeParse(connection.audienceApproval);
    if(!approval.success||approval.data.workbookId!==connection.workbookId)return {status:409,error:'audience_not_approved'} as const;
    const scoped=tx.orm.public.SheetSyncRun.where(scope(season,connection));
    const last=await scoped.orderBy(r=>r.queuedAt.desc()).first();
    const now=clock();
    if(trigger.kind==='scheduled'&&last?.state==='running'&&last.attempt>=maxAttempts&&last.leaseUntil&&last.leaseUntil<=now){
      await scoped.where({id:last.id}).updateFirst({state:'failed',leaseUntil:null,finishedAt:now,errorCode:'write_unconfirmed'});
      return {status:200,result:'not_due'} as const;
    }
    if(trigger.kind==='scheduled'&&!scheduledSyncDue(now,last,season.lastPublishedAt))return {status:200,result:'not_due'} as const;
    if(last?.state==='running'&&last.leaseUntil&&last.leaseUntil>now)return {status:409,error:'sync_in_progress'} as const;
    if(await unresolvedCount(tx,connection.id,last?.id))return {status:409,error:'sync_in_progress'} as const;
    const recovering=unresolved(last),startedAt=recovering?last!.startedAt:now;
    if(!startedAt)return {status:409,error:'recovery_required'} as const;
    const report=await reportContext(tx,season,connection);
    const targetBase:Omit<PublishTarget,'marker'>={workbookId:connection.workbookId,seasonId:season.id,seasonLabel:season.label,
      rosterTabId:season.rosterTabId,dailyHoursTabId:season.dailyHoursTabId,layout:'live',mode:season.snapshotMarker?'refresh':'create',
      ...(season.snapshotMarker?{previousMarker:season.snapshotMarker}:{}),publishedAt:startedAt.toISOString()};
    const snapshot=recovering?null:await loadSeasonalSnapshot(tx,season.fromDay,season.toDay);
    const marker=recovering?last!.snapshotMarker:snapshotMarker(targetBase,snapshot!);
    if(!marker||recovering&&(last!.rosterTabId!==targetBase.rosterTabId||last!.dailyHoursTabId!==targetBase.dailyHoursTabId))
      return {status:409,error:'recovery_required'} as const;
    const target:PublishTarget={...targetBase,marker};
    let run;
    const leaseUntil=new Date(now.getTime()+leaseMs);
    if(recovering){
      run=await scoped.where({id:last!.id}).updateFirst({state:'running',attempt:last!.attempt+1,leaseUntil,finishedAt:null,errorCode:null});
    }else{
      const attempt=trigger.kind==='scheduled'&&last?.state==='failed'&&meetingDay(last.queuedAt)===meetingDay(now)?last.attempt+1:1;
      run=await tx.orm.public.SheetSyncRun.create({...scope(season,connection),trigger:trigger.kind,
        actorId:trigger.kind==='manual'?trigger.actorId:null,state:'running',queuedAt:now,startedAt,
        attempt,leaseUntil,snapshotMarker:marker,rosterTabId:target.rosterTabId,dailyHoursTabId:target.dailyHoursTabId,
        rosterCount:snapshot!.roster.length,dailyHoursCount:snapshot!.daily.length});
    }
    if(!run)throw new Error('Missing live sync claim');
    return {status:200 as const,run,target,snapshot,recovering,report,approval:approval.data,season,connection};
  });
  if('error' in claim)return {status:claim.status,error:claim.error};
  if('result' in claim)return {status:200,result:claim.result};
  let result:PublishResult;
  try{result=await publish(credentials,claim.target,claim.snapshot,claim.approval,claim.recovering,claim.report);}
  catch{result='write_unconfirmed';}
  if(claim.recovering&&result!=='published'&&!unconfirmed(result))result='write_unconfirmed';
  const finalized=await db.transaction(async tx=>{
    await syncLock(tx);
    const current=await tx.orm.public.SheetSyncRun.where({id:claim.run.id}).first();
    if(!current||current.state!=='running'||current.attempt!==claim.run.attempt)return false;
    const now=clock();
    if(result==='published'){
      const season=await tx.orm.public.SheetSyncSeason.where({id:claim.season.id}).first();
      const connection=await tx.orm.public.SheetSyncConnection.where({id:claim.connection.id}).first();
      if(!season||season.revision!==claim.season.revision||!connection||connection.revision!==claim.connection.revision||!connection.enabled)
        return false;
      await tx.orm.public.SheetSyncSeason.where({id:season.id}).updateFirst({snapshotMarker:claim.target.marker,lastPublishedAt:now});
      await tx.orm.public.SheetSyncConnection.where({id:connection.id}).updateFirst({reportIndexMarker:reportIndex(claim.report.plan).marker});
    }
    await tx.orm.public.SheetSyncRun.where({id:current.id}).updateFirst({state:result==='published'?'succeeded':'failed',
      finishedAt:now,leaseUntil:null,errorCode:result==='published'?null:result});
    return true;
  });
  return finalized?{status:200,result}:{status:409,error:'sync_in_progress'};
}
