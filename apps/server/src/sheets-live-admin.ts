import {Router} from 'express';
import {rateLimit} from 'express-rate-limit';
import {z} from 'zod';
import type {createDatabase} from './database.js';
import type {HumanPrincipal} from './human-identity.js';
import {approvalSchema,discoverWorkbookAudience,verifyWorkbookAudience} from './sheets-audience.js';
import {activateLiveSeason,pauseLiveSync,resumeLiveSync,runLiveSync,type LiveTransport} from './sheets-live-job.js';

type Database=ReturnType<typeof createDatabase>;
const revision=z.number().int().positive();
const scope=z.strictObject({kind:z.enum(['draft','active']),seasonId:z.uuid(),expectedRevision:revision});
const activation=z.strictObject({seasonId:z.uuid(),expectedRevision:revision,approval:approvalSchema,confirmSchoolApproval:z.literal(true),confirmFinal:z.boolean()});
const resume=z.strictObject({expectedRevision:revision,approval:approvalSchema,confirmSchoolApproval:z.literal(true)});
const action=z.strictObject({expectedRevision:revision});
export type LiveAdminOptions={discover?:typeof discoverWorkbookAudience;verify?:typeof verifyWorkbookAudience;publish?:LiveTransport};

async function authorized(db:Database,id:string){
  const actor=await db.orm.public.User.where({id}).first();
  return !!(actor?.active&&actor.googleSubject&&actor.role==='SYSTEM_ADMIN');
}
async function selection(db:Database,kind:'draft'|'active'){
  const season=await db.orm.public.SheetSyncSeason.where({slot:kind}).first();
  const connection=season?await db.orm.public.SheetSyncConnection.where({id:season.connectionId}).first():null;
  return season&&connection?{season,connection,revision:kind==='draft'?season.revision:connection.revision}:null;
}
export async function liveStatus(db:Database,clock=()=>new Date()){
  const active=await selection(db,'active');
  if(!active)return null;
  const {season,connection}=active;
  const last=await db.orm.public.SheetSyncRun.where({mode:'live',seasonId:season.id,connectionRevision:connection.revision,seasonRevision:season.revision})
    .orderBy(r=>r.queuedAt.desc()).first();
  const uncertain=last?.errorCode?.startsWith('write_unconfirmed')||
    last?.state==='running'&&(!last.leaseUntil||last.leaseUntil<=clock());
  return {seasonId:season.id,workbookUrl:'https://docs.google.com/spreadsheets/d/'+connection.workbookId+'/edit',seasonLabel:season.label,
    from:season.fromDay,to:season.toDay,revision:connection.revision,enabled:connection.enabled,
    state:uncertain?'unconfirmed':last?.state==='running'?'running':last?.state==='failed'?'failed':last?.state==='succeeded'?'succeeded':'idle',
    lastSuccessfulAt:season.lastPublishedAt?.toISOString()??null,error:uncertain?last?.errorCode??'write_unconfirmed':last?.errorCode??null};
}

// Mounted only under the authenticated, origin-checked System Admin Sync
// router. Real activation needs explicit school approval and an exact fresh
// audience; discovery is read-only and is revision fenced.
export function createLiveAdmin(db:Database,credentials:string|undefined,options:LiveAdminOptions={},clock=()=>new Date()){
  const router=Router();
  const discover=options.discover??discoverWorkbookAudience,verify=options.verify??verifyWorkbookAudience;
  router.use(rateLimit({windowMs:60_000,limit:12,keyGenerator:req=>String((req.user as HumanPrincipal).id),standardHeaders:'draft-8',legacyHeaders:false,message:{error:'test_rate_limited'}}));
  router.post('/audience',async(req,res)=>{
    const body=scope.safeParse(req.body),actorId=(req.user as HumanPrincipal).id;
    if(!body.success){res.status(400).json({error:'invalid_input'});return;}
    if(!await authorized(db,actorId)){res.status(403).json({error:'forbidden'});return;}
    const selected=await selection(db,body.data.kind);
    if(!selected||selected.season.id!==body.data.seasonId||selected.revision!==body.data.expectedRevision){res.status(409).json({error:'stale_configuration'});return;}
    const result=await discover(credentials,selected.connection.workbookId);
    const current=await selection(db,body.data.kind);
    if(!await authorized(db,actorId)){res.status(403).json({error:'forbidden'});return;}
    if(!current||current.season.id!==selected.season.id||current.revision!==selected.revision||
      current.connection.revision!==selected.connection.revision||current.connection.id!==selected.connection.id){res.status(409).json({error:'stale_configuration'});return;}
    if('error' in result){res.status(409).json({error:result.error});return;}
    res.json(result);
  });
  router.post('/activate',async(req,res)=>{
    const body=activation.safeParse(req.body),actorId=(req.user as HumanPrincipal).id;
    if(!body.success){res.status(400).json({error:'invalid_input'});return;}
    const {seasonId,expectedRevision,approval,confirmFinal}=body.data;
    const outcome=await activateLiveSeason(db,actorId,expectedRevision,approval,confirmFinal,credentials,verify,seasonId);
    if(outcome.status!==200){res.status(outcome.status).json({error:outcome.error});return;}
    if(!await authorized(db,actorId)){res.status(403).json({error:'forbidden'});return;}
    res.json({live:await liveStatus(db,clock)});
  });
  router.post('/resume',async(req,res)=>{
    const body=resume.safeParse(req.body),actorId=(req.user as HumanPrincipal).id;
    if(!body.success){res.status(400).json({error:'invalid_input'});return;}
    const outcome=await resumeLiveSync(db,actorId,body.data.expectedRevision,body.data.approval,credentials,verify);
    if(outcome.status!==200){res.status(outcome.status).json({error:outcome.error});return;}
    if(!await authorized(db,actorId)){res.status(403).json({error:'forbidden'});return;}
    res.json({live:await liveStatus(db,clock)});
  });
  router.post('/pause',async(req,res)=>{
    const body=action.safeParse(req.body),actorId=(req.user as HumanPrincipal).id;
    if(!body.success){res.status(400).json({error:'invalid_input'});return;}
    const outcome=await pauseLiveSync(db,actorId,body.data.expectedRevision);
    if(outcome.status!==200){res.status(outcome.status).json({error:outcome.error});return;}
    if(!await authorized(db,actorId)){res.status(403).json({error:'forbidden'});return;}
    res.json({live:await liveStatus(db,clock)});
  });
  router.post('/sync',async(req,res)=>{
    const body=action.safeParse(req.body),actorId=(req.user as HumanPrincipal).id;
    if(!body.success){res.status(400).json({error:'invalid_input'});return;}
    const outcome=await runLiveSync(db,{kind:'manual',actorId,expectedRevision:body.data.expectedRevision},credentials,options.publish,clock);
    if(outcome.status!==200){res.status(outcome.status).json({error:outcome.error});return;}
    if(!await authorized(db,actorId)){res.status(403).json({error:'forbidden'});return;}
    res.json({result:outcome.result,live:await liveStatus(db,clock)});
  });
  return router;
}
