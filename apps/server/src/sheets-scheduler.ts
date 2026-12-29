import {createPublicKey,verify,type JsonWebKey} from 'node:crypto';
import {Router} from 'express';
import {z} from 'zod';
import type {createDatabase} from './database.js';
import {runLiveSync} from './sheets-live-job.js';

export const schedulerPath='/internal/sheets-sync';
const host='app.energy-stark.com';
export const schedulerAudience='https://'+host+'/api/v1'+schedulerPath;
const issuer='https://token.actions.githubusercontent.com';
const jwksUrl=issuer+'/.well-known/jwks';
const repositoryId='1498642045',ownerId='33107967';
const workflowRef='frc5892/stark/.github/workflows/sheets-sync.yml@refs/heads/main';
const headerSchema=z.object({alg:z.literal('RS256'),kid:z.string().min(1).max(256),typ:z.literal('JWT').optional()});
const claimsSchema=z.object({iss:z.literal(issuer),aud:z.literal(schedulerAudience),exp:z.number().int(),nbf:z.number().int(),iat:z.number().int(),
  repository_id:z.literal(repositoryId),repository_owner_id:z.literal(ownerId),repository:z.string(),workflow_ref:z.string(),
  ref:z.literal('refs/heads/main'),event_name:z.literal('schedule'),runner_environment:z.literal('github-hosted')});
const keySchema=z.object({kid:z.string(),kty:z.literal('RSA'),n:z.string(),e:z.string(),alg:z.literal('RS256').optional(),use:z.literal('sig').optional()});
const keysSchema=z.object({keys:z.array(keySchema).max(20)});
const decode=(part:string)=>JSON.parse(Buffer.from(part,'base64url').toString('utf8')) as unknown;

export function githubSchedulerVerifier(fetcher:typeof fetch=fetch,clock=()=>Date.now()){
  let cache:{expires:number;keys:z.infer<typeof keySchema>[]} | undefined;
  let pending:Promise<typeof cache>|undefined;
  async function readKeys(){
    const now=clock();
    if(cache&&cache.expires>now)return cache;
    if(!pending)pending=(async()=>{
      const response=await fetcher(jwksUrl,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)});
      if(!response.ok){await response.body?.cancel();return undefined;}
      const parsed=keysSchema.safeParse(await response.json());
      return parsed.success?{expires:clock()+5*60_000,keys:parsed.data.keys}:undefined;
    })().finally(()=>{pending=undefined;});
    cache=await pending;return cache;
  }
  return async function verifyToken(authorization:string|undefined){
    try{
      const match=/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(authorization??'');
      if(!match||match[1]!.length>12_000)return false;
      const [h,p,s]=match[1]!.split('.') as [string,string,string];
      const header=headerSchema.safeParse(decode(h)),claims=claimsSchema.safeParse(decode(p));
      if(!header.success||!claims.success)return false;
      const c=claims.data,now=Math.floor(clock()/1000);
      if(c.repository.toLowerCase()!=='frc5892/stark'||c.workflow_ref.toLowerCase()!==workflowRef||
        c.exp<=now||c.nbf>now+30||c.iat>now+30||c.exp-c.iat>600||c.iat<now-600)return false;
      const keys=await readKeys(),matching=keys?.keys.filter(k=>k.kid===header.data.kid);
      if(matching?.length!==1)return false;
      const {kty,n,e}=matching[0]!;
      const key=createPublicKey({key:{kty,n,e} as JsonWebKey,format:'jwk'});
      return verify('RSA-SHA256',Buffer.from(h+'.'+p),key,Buffer.from(s,'base64url'));
    }catch{return false;}
  };
}

type Database=ReturnType<typeof createDatabase>;
// No human cookie, client-supplied workbook, dates, credentials or row
// data. A signed scheduled workflow can only ask the durable job to check
// whether the already approved active season is due. Return no job details.
export function createSheetsScheduler(db:Database,credentials:string|undefined,
  authorize=githubSchedulerVerifier(),run=runLiveSync){
  const router=Router();
  router.post(schedulerPath,async(req,res)=>{
    res.set('Cache-Control','no-store');
    if(req.get('host')!==host||!await authorize(req.get('authorization'))){res.status(401).end();return;}
    await run(db,{kind:'scheduled'},credentials);
    res.status(204).end();
  });
  return router;
}
