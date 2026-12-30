import { historyPage, historyPageSize, pageResult } from './history-pagination.js';
import express from 'express';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { isPilotId, isStudentId } from '@stark/shared';
import { readKioskRoster } from './kiosk-roster.js';
import { recordBarcode } from './attendance.js';
import { pruneTestReceipts } from './kiosk-test-retention.js';
import { currentKioskTest, recordKioskTest, testDurationMs } from './kiosk-test.js';
import { previewKioskManual, recordKioskManual } from './kiosk-manual.js';
import type { createDatabase } from './database.js';
import { activationLock, rosterLock, type Transaction as Tx } from './transaction-locks.js';
import { hasPermission, type HumanPrincipal } from './human-identity.js';

type DB = ReturnType<typeof createDatabase>;
const pairingLifetime = 10 * 60_000;
const cookieLifetime = 365 * 24 * 60 * 60_000;
const hash = (value:string) => createHash('sha256').update(value).digest('hex');
const codeFor = (secret:string) => hash('pair-code:'+secret).slice(0,10).toUpperCase();
const credentialHash = (secret:string) => hash('kiosk:'+secret);
const secretFormat = /^[A-Za-z0-9_-]{43}$/;
const label = z.string().trim().min(1).max(80);
const registration = z.strictObject({code:z.string().trim().toUpperCase().regex(/^[0-9A-F]{10}$/),label});
const expected = z.strictObject({expectedActivationId:z.uuid().nullable()});
const testCommand = z.strictObject({enabled:z.boolean(),expectedTestId:z.uuid().nullable()});

async function authorizedAdmin(tx:Tx, actorId:string) {
  // Order matters: staff identity lock first, then activation lock.
  await rosterLock(tx);
  const user = await tx.orm.public.User.where({id:actorId}).first();
  if (!user?.active || !user.googleSubject || user.role !== 'SYSTEM_ADMIN') return false;
  await activationLock(tx);
  return true;
}
function cookieValue(req:express.Request, name:string) {
  // Reject duplicates (e.g. conflicting path cookies); accept only the token alphabet.
  const values=(req.headers.cookie ?? '').split(';').map(s=>s.trim()).filter(s=>s.startsWith(name+'=')).map(s=>s.slice(name.length+1));
  return values.length===1 && secretFormat.test(values[0]!) ? values[0]! : null;
}
type Device = {id:string;label:string;registeredAt:Date;revokedAt:Date|null;lastSeenAt:Date|null;testId:string|null;testExpiresAt:Date|null};
type Activation = {id:string;deviceId:string;openedAt:Date};
function view(device:Device, active:Activation|null) {
  return {id:device.id,label:device.label,registeredAt:device.registeredAt,revokedAt:device.revokedAt,lastSeenAt:device.lastSeenAt,
    test:currentKioskTest(device),
    status:device.revokedAt?'revoked':active?.deviceId===device.id?'active':'standby',
    activation:active?.deviceId===device.id?{id:active.id,openedAt:active.openedAt}:null};
}
async function closeActivation(tx:Tx, active:Activation, actorId:string, reason:string) {
  await tx.orm.public.KioskActivation.where({id:active.id}).updateFirst({openSlot:null,closedAt:new Date(),closedById:actorId,closeReason:reason});
  await tx.orm.public.KioskAudit.create({deviceId:active.deviceId,actorId,action:'KIOSK_ACTIVATION_CLOSED',detail:reason+': '+active.id});
}
// A kiosk must not learn that an ID belongs to an inactive student, so that
// scan gets the same response as one held for review. The stored request
// keeps its real outcome for mentors.
const kioskOutcome=(outcome:string)=>outcome==='inactive_student'?'review_required':outcome;
function limiter(key:string, limit:number,scope:'public'|'device'|'pair'|'admin'='public') {
  return rateLimit({windowMs:60_000,limit,keyGenerator:(req,res)=>key+':'+(scope==='device'?res.locals.kioskRateId:scope==='pair'?res.locals.pairRateId:scope==='admin'?(req.user as HumanPrincipal).id:'public'),standardHeaders:'draft-8',legacyHeaders:false,message:{error:'rate_limited'}});
}

export function createKioskAdmin(db:DB, origin:string) {
  const router=express.Router();
  router.use((req,res,next)=>{
    if(!req.user){res.status(401).json({error:'not_authenticated'});return;}
    if(!hasPermission(req.user as HumanPrincipal,'kiosks.manage')){res.status(403).json({error:'forbidden'});return;}
    if(req.method!=='GET' && req.get('origin')!==origin){res.status(403).json({error:'invalid_origin'});return;}
    next();
  });
  router.use(express.json({limit:'4kb'}));
  router.get('/',async(_req,res)=>{
    const data=await db.transaction(async tx=>{
      await activationLock(tx);
      const active=await tx.orm.public.KioskActivation.where({openSlot:'active'}).all();
      const activeByDevice=new Map(active.map(activation=>[activation.deviceId,activation]));
      const devices=await tx.orm.public.KioskDevice.select('id','label','registeredAt','revokedAt','lastSeenAt','testId','testExpiresAt').orderBy(d=>d.registeredAt.desc()).all();
      return {devices:devices.map(d=>view(d,activeByDevice.get(d.id)??null))};
    });
    res.json(data);
  });
  router.get('/audit',async(req,res)=>{
    const page=historyPage.optional().safeParse(req.query.page);
    if(!page.success){res.status(400).json({error:'invalid_input'});return;}
    const size=page.data===undefined?100:historyPageSize;
    const rows=await db.query(db.raw.sql`
      SELECT jsonb_build_object('id',a.id,'deviceId',a.device_id,'actorId',a.actor_id,'actor',coalesce(u.display_name,u.email,a.actor_id::text),'action',a.action,'detail',a.detail,
        'occurredAt',to_char(a.occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))::text AS entry
      FROM kiosk_audit a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.occurred_at DESC,a.id
      LIMIT ${size+1} OFFSET ${((page.data??1)-1)*size}
    `.returnsRow({entry:'pg/text@1'}).build());
    res.json(pageResult(rows.map(row=>JSON.parse(row.entry)),size));
  });
  router.post('/pair',limiter('kiosk-approve',20,'admin'),async(req,res)=>{
    const parsed=registration.safeParse(req.body);
    if(!parsed.success){res.status(400).json({error:'invalid_input'});return;}
    const actorId=(req.user as HumanPrincipal).id;
    const result=await db.transaction(async tx=>{
      if(!await authorizedAdmin(tx,actorId))return {status:403,error:'forbidden'};
      const pair=await tx.orm.public.KioskPairing.where({codeHash:hash(parsed.data.code)}).first();
      if(!pair || pair.deviceId || pair.expiresAt<=new Date())return {status:409,error:'pairing_invalid'};
      const device=await tx.orm.public.KioskDevice.create({label:parsed.data.label,credentialHash:pair.browserHash,registeredById:actorId});
      await tx.orm.public.KioskPairing.where({id:pair.id}).updateFirst({deviceId:device.id});
      await tx.orm.public.KioskAudit.create({deviceId:device.id,actorId,action:'KIOSK_REGISTERED',detail:device.label});
      return {status:201,device:view(device,null)};
    });
    res.status(result.status).json(result.device?{device:result.device}:{error:result.error});
  });
  router.patch('/:id',async(req,res)=>{
    const id=z.uuid().safeParse(req.params.id), parsed=z.strictObject({label}).safeParse(req.body);
    if(!id.success||!parsed.success){res.status(400).json({error:'invalid_input'});return;}
    const actorId=(req.user as HumanPrincipal).id;
    const result=await db.transaction(async tx=>{
      if(!await authorizedAdmin(tx,actorId))return {status:403,error:'forbidden'};
      const device=await tx.orm.public.KioskDevice.where({id:id.data}).first();
      if(!device||device.revokedAt)return {status:404,error:'not_found'};
      if(device.label!==parsed.data.label){
        await tx.orm.public.KioskDevice.where({id:id.data}).updateFirst({label:parsed.data.label});
        await tx.orm.public.KioskAudit.create({deviceId:id.data,actorId,action:'KIOSK_RENAMED',detail:JSON.stringify({from:device.label,to:parsed.data.label})});
      }
      return {status:200};
    });
    res.status(result.status).json(result.error?{error:result.error}:{ok:true});
  });
  router.post('/:id/test',limiter('kiosk-test-control',40,'admin'),async(req,res)=>{
    const id=z.uuid().safeParse(req.params.id), parsed=testCommand.safeParse(req.body);
    if(!id.success||!parsed.success){res.status(400).json({error:'invalid_input'});return;}
    const actorId=(req.user as HumanPrincipal).id;
    const result=await db.transaction(async tx=>{
      if(!await authorizedAdmin(tx,actorId))return {status:403,error:'forbidden'};
      const {KioskDevice,KioskAudit}=tx.orm.public;
      const device=await KioskDevice.where({id:id.data}).first();
      if(!device||device.revokedAt)return {status:404,error:'not_found'};
      const now=new Date(), prior=currentKioskTest(device,now);
      if((prior?.id??null)!==parsed.data.expectedTestId)return {status:409,error:'test_changed'};
      if(!!prior===parsed.data.enabled)return {status:200,test:prior};
      const test=parsed.data.enabled?{id:randomUUID(),expiresAt:new Date(now.getTime()+testDurationMs)}:null;
      await KioskDevice.where({id:device.id}).updateFirst({testId:test?.id??null,testExpiresAt:test?.expiresAt??null});
      if(test)await pruneTestReceipts(tx,now);
      await KioskAudit.create({deviceId:device.id,actorId,action:test?'KIOSK_TEST_STARTED':'KIOSK_TEST_ENDED',
        detail:test?'Expires '+test.expiresAt.toISOString():null});
      return {status:200,test};
    });
    res.status(result.status).json(result.error?{error:result.error}:{test:result.test});
  });
  router.post('/:id/:command',async(req,res)=>{
    const id=z.uuid().safeParse(req.params.id);
    const command=z.enum(['activate','deactivate','revoke']).safeParse(req.params.command);
    const parsed=expected.safeParse(req.body);
    if(!id.success||!command.success||!parsed.success){res.status(400).json({error:'invalid_input'});return;}
    const actorId=(req.user as HumanPrincipal).id;
    const result=await db.transaction(async tx=>{
      if(!await authorizedAdmin(tx,actorId))return {status:403,error:'forbidden'};
      const device=await tx.orm.public.KioskDevice.where({id:id.data}).first();
      if(!device||device.revokedAt)return {status:404,error:'not_found'};
      const active=await tx.orm.public.KioskActivation.where({deviceId:device.id,openSlot:'active'}).first();
      if((active?.id??null)!==parsed.data.expectedActivationId)return {status:409,error:'activation_changed'};
      if(command.data==='activate'){
        if(active)return {status:200};
        const next=await tx.orm.public.KioskActivation.create({deviceId:device.id,openSlot:'active',openedById:actorId});
        await tx.orm.public.KioskAudit.create({deviceId:device.id,actorId,action:'KIOSK_ACTIVATED',detail:next.id});
      }else if(command.data==='deactivate'){
        if(!active)return {status:409,error:'activation_changed'};
        await closeActivation(tx,active,actorId,'maintenance');
      }else{
        if(active)await closeActivation(tx,active,actorId,'revoked');
        await tx.orm.public.KioskDevice.where({id:device.id}).updateFirst({revokedAt:new Date(),revokedById:actorId,testId:null,testExpiresAt:null});
        await tx.orm.public.KioskAudit.create({deviceId:device.id,actorId,action:'KIOSK_REVOKED'});
      }
      return {status:200};
    });
    res.status(result.status).json(result.error?{error:result.error}:{ok:true});
  });
  return router;
}

export function createKioskAuth(db:DB, origin:string, barcodePilot=false, liveRoster=false, manualSigningKey?:string, liveAttendance=false) {
  const router=express.Router(), secure=origin.startsWith('https:');
  const deviceName=secure?'__Host-stark-kiosk':'stark-kiosk-local';
  const pairName=secure?'__Host-stark-pair':'stark-pair-local';
  const showLiveRoster=liveAttendance||liveRoster;
  const cookie={httpOnly:true,secure,sameSite:'strict' as const,path:'/'};
  router.use((req,res,next)=>{
    res.set('Cache-Control','no-store');
    if(req.get('host')!==new URL(origin).host){res.status(421).json({error:'wrong_origin'});return;}
    if(req.method!=='GET' && req.get('origin')!==origin){res.status(403).json({error:'invalid_origin'});return;}
    next();
  });
  // Unpaired and invalid credentials never consume a registered kiosk's
  // quota. Only a verified internal device identity keys its limiter.
  const authenticateDevice=(statusOnly=false):express.RequestHandler=>async(req,res,next)=>{
    const secret=cookieValue(req,deviceName);
    const device=secret?await db.orm.public.KioskDevice.where({credentialHash:credentialHash(secret)}).select('id','revokedAt').first():null;
    if(!device||device.revokedAt){
      if(statusOnly){if(secret)res.clearCookie(deviceName,cookie);res.json({status:'unpaired'});}
      else res.status(401).json({error:'not_authenticated'});
      return;
    }
    res.locals.kioskRateId=device.id;
    next();
  };
  router.get('/status',authenticateDevice(true),limiter('kiosk-status',300,'device'),async(req,res)=>{
    const secret=cookieValue(req,deviceName);
    if(!secret){res.json({status:'unpaired'});return;}
    const data=await db.transaction(async tx=>{
      await activationLock(tx);
      const device=await tx.orm.public.KioskDevice.where({credentialHash:credentialHash(secret)}).first();
      if(!device||device.revokedAt)return null;
      const now=new Date();
      if(!device.lastSeenAt||now.getTime()-device.lastSeenAt.getTime()>=60_000){
        await tx.orm.public.KioskDevice.where({id:device.id}).updateFirst({lastSeenAt:now});
        device.lastSeenAt=now;
      }
      const active=await tx.orm.public.KioskActivation.where({deviceId:device.id,openSlot:'active'}).first();
      return view(device,active);
    });
    if(!data){res.clearCookie(deviceName,cookie);res.json({status:'unpaired'});return;}
    res.cookie(deviceName,secret,{...cookie,maxAge:cookieLifetime});
    res.json({status:data.status,device:data,...(liveAttendance?{attendanceAvailable:true}:barcodePilot?{barcodePilot:true}:{}),
      ...(data.test||showLiveRoster&&data.status==='active'?{rosterAvailable:true}:{})});
  });
  const requireDeviceCookie=authenticateDevice();
  router.get('/attendance/roster',requireDeviceCookie,limiter('kiosk-roster',300,'device'),async(req,res)=>{
    const result=await readKioskRoster(db,credentialHash(cookieValue(req,deviceName)!),showLiveRoster);
    if('status' in result){
      res.status(result.status).json({error:result.status===401?'not_authenticated':'forbidden'});
      return;
    }
    res.json(result);
  });
  router.post('/attendance/test',requireDeviceCookie,limiter('kiosk-test-barcode',300,'device'),express.json({limit:'1kb'}),async(req,res)=>{
    const result=await recordKioskTest(db,credentialHash(cookieValue(req,deviceName)!),req.body);
    if('error' in result){
      res.status(result.error==='not_authenticated'?401:result.error==='request_mismatch'?409:400).json(result);
      return;
    }
    res.json(result);
  });
  // Legacy Test URLs remain aliases during client updates and saved-request replay.
  router.post(['/attendance/manual/preview','/attendance/test/manual/preview'],requireDeviceCookie,
    limiter('kiosk-manual-preview',120,'device'),express.json({limit:'1kb'}),async(req,res)=>{
      const result=await previewKioskManual(db,credentialHash(cookieValue(req,deviceName)!),req.body,liveAttendance,
        undefined,manualSigningKey,req.path.includes('/test/'));
      if('error' in result){
        res.status(result.error==='not_authenticated'?401:result.error==='forbidden'?403:result.error==='invalid_input'?400:409).json(result);
        return;
      }
      res.json(result);
    });
  router.post(['/attendance/manual/confirm','/attendance/test/manual/confirm'],requireDeviceCookie,
    limiter('kiosk-manual-confirm',120,'device'),express.json({limit:'2kb'}),async(req,res)=>{
      const legacy=req.path.includes('/test/');
      const result=await recordKioskManual(db,credentialHash(cookieValue(req,deviceName)!),req.body,liveAttendance,
        undefined,manualSigningKey,legacy);
      if('error' in result){
        res.status(result.error==='not_authenticated'?401:result.error==='forbidden'?403:result.error==='invalid_input'?400:409).json(result);
        return;
      }
      if(result.outcome==='checked_in'||result.outcome==='checked_out'){
        if('detailsPending' in result)res.json({outcome:result.outcome,detailsPending:result.detailsPending,
          ...('studentName' in result&&typeof result.studentName==='string'?{studentName:result.studentName}:{}),
          ...(result.creditedTodayMs===undefined?{}:{creditedTodayMs:result.creditedTodayMs}),
          ...('missedCheckoutDay' in result&&typeof result.missedCheckoutDay==='string'?{missedCheckoutDay:result.missedCheckoutDay}:{})});
        else res.json(result);
      }else if(legacy&&(result.outcome==='manual_expired'||result.outcome==='manual_changed')){
        res.json({outcome:'test_'+result.outcome});
      }else res.json({outcome:kioskOutcome(result.outcome)});
    });
  if(liveAttendance||barcodePilot) router.post('/attendance/barcode',
    requireDeviceCookie,
    limiter('barcode-pilot',300,'device'),
    express.json({limit:'1kb'}),
    async(req,res)=>{
      // Official attendance takes seven-digit student IDs only; the legacy pilot
      // takes only the sample badges.
      if(liveAttendance?!isStudentId(req.body?.externalId):!isPilotId(req.body?.externalId)){
        res.status(400).json({error:liveAttendance?'invalid_input':'not_pilot_id'});return;
      }
      const result=await recordBarcode(db,credentialHash(cookieValue(req,deviceName)!),req.body);
      switch(result.outcome){
        case 'not_authenticated': res.status(401).json({error:result.outcome});return;
        case 'invalid_input': res.status(400).json({error:result.outcome});return;
        case 'activation_mismatch':
        case 'test_mode_active':
        case 'request_mismatch': res.status(409).json({error:result.outcome});return;
        case 'checked_in':
        case 'checked_out': res.json({outcome:result.outcome,detailsPending:result.detailsPending,
          ...(liveAttendance&&result.studentName?{studentName:result.studentName}:{}),
          ...(result.creditedTodayMs===undefined?{}:{creditedTodayMs:result.creditedTodayMs}),
          ...(result.missedCheckoutDay===undefined?{}:{missedCheckoutDay:result.missedCheckoutDay})});return;
        default: res.json({outcome:kioskOutcome(result.outcome)});
      }
    },
  );
  // Pairing start takes the activation lock that attendance also uses, so its
  // shared public budget also bounds how often it can contend with check-ins.
  router.post('/pair/start',limiter('kiosk-start',30),async(req,res)=>{
    const current=cookieValue(req,deviceName);
    const data=await db.transaction(async tx=>{
      await activationLock(tx);
      // A valid registration cannot accidentally be replaced from setup.
      if(current){
        const device=await tx.orm.public.KioskDevice.where({credentialHash:credentialHash(current)}).first();
        if(device&&!device.revokedAt)return null;
      }
      const old=cookieValue(req,pairName), now=new Date();
      if(old){
        const existing=await tx.orm.public.KioskPairing.where({browserHash:credentialHash(old)}).first();
        if(existing&&existing.expiresAt>now)return {secret:old,expiresAt:existing.expiresAt};
      }
      // Expired challenges are not audit records; permanent device/audit rows survive.
      await tx.execute(tx.raw.sql`DELETE FROM kiosk_pairings WHERE expires_at <= ${now.toISOString()}::timestamptz`.affectedCount().build());
      const secret=randomBytes(32).toString('base64url');
      const expiresAt=new Date(now.getTime()+pairingLifetime);
      await tx.orm.public.KioskPairing.create({browserHash:credentialHash(secret),codeHash:hash(codeFor(secret)),expiresAt});
      return {secret,expiresAt};
    });
    if(!data){res.status(409).json({error:'already_paired'});return;}
    res.cookie(pairName,data.secret,{...cookie,maxAge:Math.max(1,data.expiresAt.getTime()-Date.now())});
    res.json({code:codeFor(data.secret),expiresAt:data.expiresAt});
  });
  const authenticatePair:express.RequestHandler=async(req,res,next)=>{
    const secret=cookieValue(req,pairName);
    const pair=secret?await db.orm.public.KioskPairing.where({browserHash:credentialHash(secret)}).select('id','expiresAt').first():null;
    if(!pair||pair.expiresAt<=new Date()){res.status(409).json({error:'pairing_invalid'});return;}
    res.locals.pairRateId=pair.id;
    next();
  };
  router.post('/pair/claim',authenticatePair,limiter('kiosk-claim',100,'pair'),async(req,res)=>{
    const secret=cookieValue(req,pairName);
    if(!secret){res.status(409).json({error:'pairing_invalid'});return;}
    const result=await db.transaction(async tx=>{
      await activationLock(tx);
      const current=cookieValue(req,deviceName);
      if(current&&current!==secret){
        const existing=await tx.orm.public.KioskDevice.where({credentialHash:credentialHash(current)}).first();
        if(existing&&!existing.revokedAt)return {status:409,error:'already_paired'};
      }
      const pair=await tx.orm.public.KioskPairing.where({browserHash:credentialHash(secret)}).first();
      if(!pair||pair.expiresAt<=new Date())return {status:409,error:'pairing_invalid'};
      if(!pair.deviceId)return {status:202,pending:true};
      const device=await tx.orm.public.KioskDevice.where({id:pair.deviceId}).first();
      if(!device||device.revokedAt||device.credentialHash!==credentialHash(secret))return {status:409,error:'pairing_invalid'};
      return {status:200};
    });
    if(result.status===200){
      // The browser-bound random secret, never the short human code, becomes
      // the credential. Reclaim after a lost response until challenge expiry.
      res.cookie(deviceName,secret,{...cookie,maxAge:cookieLifetime});
      res.clearCookie(pairName,cookie);
    }
    res.status(result.status).json(result.error?{error:result.error}:{pending:result.pending??false});
  });
  return router;
}
