import express from 'express';
import {z} from 'zod';
import {googleSheetWorkbookId as workbookId} from '@stark/shared';
import type {createDatabase} from './database.js';
import {hasPermission,type HumanPrincipal} from './human-identity.js';
import {historyPage,historyPageSize,pageResult} from './history-pagination.js';
import {rosterLock} from './transaction-locks.js';
import {checkSheetsReadAccess,checkSheetsWriteAccess,sheetsServiceAccountEmail} from './google-sheets-access.js';
import {rateLimit} from 'express-rate-limit';
import {createLiveAdmin,liveStatus,type LiveAdminOptions} from './sheets-live-admin.js';
import {sampleStatus,runSampleSync,syncLock,draftHasUnresolvedSample,sampleTransport,type SampleTransport} from './sheets-sample-job.js';

type Database=ReturnType<typeof createDatabase>;
const draftBody=z.strictObject({
  workbookUrl:z.string().trim().max(2048).refine(value=>workbookId(value)!==null),
  seasonLabel:z.string().trim().min(1).max(60).refine(value=>!/[\x00-\x1f:\\\/?*\[\]]/.test(value)),
  from:z.iso.date(),to:z.iso.date(),
  expectedRevision:z.number().int().positive().nullable(),
}).refine(value=>value.from!=='0000-01-01'&&!value.from.startsWith('0000-')&&!value.to.startsWith('0000-')&&value.from<=value.to);

export function createSyncAdmin(db:Database,origin:string,credentials?:string,checkAccess=checkSheetsReadAccess,checkWrite=checkSheetsWriteAccess,publishSample:SampleTransport=sampleTransport,clock=()=>new Date(),liveOptions?:LiveAdminOptions){
  const router=express.Router();
  const serviceAccountEmail=sheetsServiceAccountEmail(credentials);
  router.use((req,res,next)=>{
    res.set('Cache-Control','no-store');
    if(!req.user){res.status(401).json({error:'not_authenticated'});return;}
    if(!hasPermission(req.user as HumanPrincipal,'settings.manage')){res.status(403).json({error:'forbidden'});return;}
    if(!['GET','HEAD'].includes(req.method)&&req.get('origin')!==origin){res.status(403).json({error:'invalid_origin'});return;}
    next();
  });
  router.use(express.json({limit:liveOptions?'40kb':'8kb'}));
  if(liveOptions)router.use('/live',createLiveAdmin(db,credentials,liveOptions,clock));
  const availability=async()=>liveOptions?{publicationAvailable:true,live:await liveStatus(db,clock)}:{publicationAvailable:false};
  router.get('/configuration',async(_req,res)=>{
    const draft=await db.orm.public.SheetSyncSeason.where({slot:'draft'}).first();
    if(!draft){res.json({draft:null,...await availability(),serviceAccountEmail,sample:null});return;}
    const connection=await db.orm.public.SheetSyncConnection.where({id:draft.connectionId}).first();
    if(!connection)throw new Error('Missing sync connection');
    res.json({draft:{workbookUrl:'https://docs.google.com/spreadsheets/d/'+connection.workbookId+'/edit',seasonLabel:draft.label,
      from:draft.fromDay,to:draft.toDay,revision:draft.revision,...(liveOptions?{seasonId:draft.id}:{})},...await availability(),serviceAccountEmail,sample:await sampleStatus(db,draft,connection,clock)});
  });
  router.put('/configuration',async(req,res)=>{
    const parsed=draftBody.safeParse(req.body);
    if(!parsed.success){res.status(400).json({error:'invalid_input'});return;}
    const {workbookUrl,seasonLabel,from,to,expectedRevision}=parsed.data;
    const id=workbookId(workbookUrl)!;
    const actorId=(req.user as HumanPrincipal).id;
    const result=await db.transaction(async tx=>{
      await rosterLock(tx);
      await syncLock(tx);
      const actor=await tx.orm.public.User.where({id:actorId}).first();
      if(!actor?.active||!actor.googleSubject||actor.role!=='SYSTEM_ADMIN')return {status:403,error:'forbidden'};
      const seasons=tx.orm.public.SheetSyncSeason,connections=tx.orm.public.SheetSyncConnection;
      const draft=await seasons.where({slot:'draft'}).first();
      if((draft?.revision??null)!==expectedRevision)return {status:409,error:'stale_configuration'};
      if(draft&&await draftHasUnresolvedSample(tx,draft))return {status:409,error:'sample_recovery_required'};
      const oldConnection=await connections.where({workbookId:id}).first();
      if(oldConnection){
        const existing=await seasons.where({connectionId:oldConnection.id,label:seasonLabel}).first();
        if(existing&&existing.id!==draft?.id)return {status:409,error:'season_exists'};
      }
      const connection=oldConnection??await connections.create({workbookId:id,createdById:actorId,updatedById:actorId});
      // A draft is intentionally not a connected/active season. Never queue
      // a run, write to Google, alter credentials or enable publication here.
      const fields={connectionId:connection.id,label:seasonLabel,fromDay:from,toDay:to};
      const saved=draft?await seasons.where({id:draft.id}).updateFirst({...fields,revision:draft.revision+1}):
        await seasons.create({...fields,state:'draft',slot:'draft'});
      if(!saved)throw new Error('Missing saved draft');
      await tx.orm.public.DataTransferAudit.create({actorId,action:'SHEETS_DRAFT_SAVED',fromDay:from,toDay:to});
      return {status:200,saved,connection,draft:{workbookUrl:'https://docs.google.com/spreadsheets/d/'+id+'/edit',seasonLabel,from,to,revision:saved.revision,...(liveOptions?{seasonId:saved.id}:{})}};
    });
    if(result.status!==200){res.status(result.status).json({error:result.error});return;}
    res.json({draft:result.draft,...await availability(),serviceAccountEmail,sample:await sampleStatus(db,result.saved!,result.connection!,clock)});
  });
  // Test a proposed workbook link without saving. Accept only a validated Google Sheets ID and the
  // current draft revision (or null for first setup). Older clients can still test their saved draft.
  // The write probe is synthetic only; never accept credentials, publish student data or activate a season.
  router.post('/test-connection',rateLimit({windowMs:60_000,limit:6,keyGenerator:req=>String((req.user as HumanPrincipal).id),standardHeaders:'draft-8',legacyHeaders:false,message:{error:'test_rate_limited'}}),async(req,res)=>{
    const body=z.union([
      z.strictObject({workbookUrl:z.string().trim().max(2048).refine(value=>workbookId(value)!==null),expectedRevision:z.number().int().positive().nullable(),testWrite:z.literal(true)}),
      z.strictObject({expectedRevision:z.number().int().positive(),testWrite:z.literal(true).optional()}),
    ]).safeParse(req.body);
    if(!body.success){res.status(400).json({error:'invalid_input'});return;}
    const actorId=(req.user as HumanPrincipal).id;
    const actor=await db.orm.public.User.where({id:actorId}).first();
    if(!actor?.active||!actor.googleSubject||actor.role!=='SYSTEM_ADMIN'){res.status(403).json({error:'forbidden'});return;}
    const draft=await db.orm.public.SheetSyncSeason.where({slot:'draft'}).first();
    if((draft?.revision??null)!==body.data.expectedRevision){res.status(409).json({error:'stale_configuration'});return;}
    const id='workbookUrl' in body.data?workbookId(body.data.workbookUrl):
      draft?(await db.orm.public.SheetSyncConnection.where({id:draft.connectionId}).first())?.workbookId:null;
    if(!id){res.status(409).json({error:'stale_configuration'});return;}
    const result=await (body.data.testWrite?checkWrite:checkAccess)(credentials,id);
    // Ignore a result if another administrator created, changed or activated the draft.
    const current=await db.orm.public.SheetSyncSeason.where({slot:'draft'}).first();
    const latestActor=await db.orm.public.User.where({id:actorId}).first();
    if(!latestActor?.active||!latestActor.googleSubject||latestActor.role!=='SYSTEM_ADMIN'){res.status(403).json({error:'forbidden'});return;}
    if(current?.id!==draft?.id||current?.revision!==draft?.revision){res.status(409).json({error:'stale_configuration'});return;}
    res.json({result,revision:draft?.revision??null});
  });
  // A separately authorized sample run writes ONLY synthetic constants to
  // clearly labeled tabs. Real publication stays unavailable.
  router.post('/sample-sync',rateLimit({windowMs:60_000,limit:12,keyGenerator:req=>String((req.user as HumanPrincipal).id),standardHeaders:'draft-8',legacyHeaders:false,message:{error:'test_rate_limited'}}),async(req,res)=>{
    const body=z.strictObject({expectedRevision:z.number().int().positive(),confirmSample:z.literal(true),checkOnly:z.boolean().optional()}).safeParse(req.body);
    if(!body.success){res.status(400).json({error:'invalid_input'});return;}
    const actorId=(req.user as HumanPrincipal).id;
    const outcome=await runSampleSync(db,actorId,body.data.expectedRevision,credentials,publishSample,clock,body.data.checkOnly===true);
    const actor=await db.orm.public.User.where({id:actorId}).first();
    if(!actor?.active||!actor.googleSubject||actor.role!=='SYSTEM_ADMIN'){res.status(403).json({error:'forbidden'});return;}
    if(outcome.status!==200){res.status(outcome.status).json({error:outcome.error});return;}
    const draft=await db.orm.public.SheetSyncSeason.where({slot:'draft'}).first();
    if(!draft||draft.revision!==body.data.expectedRevision){res.status(409).json({error:'stale_configuration'});return;}
    const connection=await db.orm.public.SheetSyncConnection.where({id:draft.connectionId}).first();
    if(!connection){res.status(409).json({error:'stale_configuration'});return;}
    res.json({result:outcome.result,revision:draft.revision,sample:await sampleStatus(db,draft,connection,clock)});
  });
  router.get('/history',async(req,res)=>{
    const page=historyPage.optional().safeParse(req.query.page);
    if(!page.success){res.status(400).json({error:'invalid_input'});return;}
    const size=historyPageSize;
    const rows=await db.query(db.raw.sql`
      WITH transfers AS (
        SELECT a.id,a.actor_id,a.action,a.row_count,a.from_day,a.to_day,a.occurred_at
        FROM data_transfer_audit a
        UNION ALL
        SELECT r.id,r.actor_id,CASE WHEN r.state='succeeded' THEN 'SHEETS_SAMPLE_SUCCEEDED'
          WHEN r.state='failed' THEN 'SHEETS_SAMPLE_FAILED' ELSE 'SHEETS_SAMPLE_STARTED' END,
          CASE WHEN r.state='succeeded' THEN r.roster_count+r.daily_hours_count ELSE NULL END,
          NULL::text,NULL::text,coalesce(r.finished_at,r.started_at,r.queued_at)
        FROM sheet_sync_runs r WHERE r.mode='sample'
        UNION ALL
        SELECT r.id,r.actor_id,CASE WHEN r.state='succeeded' THEN 'SHEETS_LIVE_SUCCEEDED'
          WHEN r.state='failed' THEN 'SHEETS_LIVE_FAILED' ELSE 'SHEETS_LIVE_STARTED' END,
          CASE WHEN r.state='succeeded' THEN r.roster_count+r.daily_hours_count ELSE NULL END,
          NULL::text,NULL::text,coalesce(r.finished_at,r.started_at,r.queued_at)
        FROM sheet_sync_runs r WHERE r.mode='live'
      )
      SELECT jsonb_build_object('id',a.id,'actor',coalesce(u.display_name,u.email,'Automatic sync'),'action',a.action,
        'rowCount',a.row_count,'from',a.from_day,'to',a.to_day,
        'occurredAt',to_char(a.occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))::text AS entry
      FROM transfers a LEFT JOIN users u ON u.id=a.actor_id
      ORDER BY a.occurred_at DESC,a.id LIMIT ${size+1} OFFSET ${((page.data??1)-1)*size}
    `.returnsRow({entry:'pg/text@1'}).build());
    res.json(pageResult(rows.map(row=>JSON.parse(row.entry)),size));
  });
  return router;
}
