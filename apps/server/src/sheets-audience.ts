import {z} from 'zod';
import {getSheetsToken,sheetsServiceAccountEmail} from './google-sheets-access.js';

const driveScope='https://www.googleapis.com/auth/drive.metadata.readonly';
const email=z.email().transform(value=>value.toLowerCase());
const member=z.strictObject({email,role:z.enum(['reader','commenter','writer'])});
export const approvalSchema=z.strictObject({
  workbookId:z.string().regex(/^[A-Za-z0-9_-]{1,200}$/),
  ownerEmail:email,
  members:z.array(member).max(100),
}).refine(a=>new Set(a.members.map(m=>m.email)).size===a.members.length&&!a.members.some(m=>m.email===a.ownerEmail));
export type WorkbookAudienceApproval=z.input<typeof approvalSchema>;
export type AudienceResult='audience_verified'|'audience_not_approved'|'audience_unverified'|'audience_mismatch';
const fileSchema=z.object({id:z.string(),mimeType:z.literal('application/vnd.google-apps.spreadsheet'),
  driveId:z.string().optional(),owners:z.array(z.object({emailAddress:email})).min(1).max(1),
  capabilities:z.object({canShare:z.literal(true)})});
const permissionSchema=z.object({type:z.string(),role:z.string(),emailAddress:email.optional(),deleted:z.boolean().optional(),
  pendingOwner:z.boolean().optional(),view:z.string().optional()});
const pageSchema=z.object({permissions:z.array(permissionSchema).max(100),nextPageToken:z.string().min(1).max(4096).optional()});

export type AudienceDiscovery={approval:WorkbookAudienceApproval}|{error:'audience_unverified'|'audience_mismatch'};

// Only inspect the configured workbook's metadata. The resulting exact
// individual allowlist is shown solely in the System Admin approval dialog.
// Never include this information in logs, sync history or public responses.
export async function discoverWorkbookAudience(credentials:string|undefined,workbookId:string,
  fetcher:typeof fetch=fetch):Promise<AudienceDiscovery>{
  const service=sheetsServiceAccountEmail(credentials)?.toLowerCase();
  if(!service||!/^[A-Za-z0-9_-]{1,200}$/.test(workbookId))return {error:'audience_unverified'};
  const token=await getSheetsToken(credentials,driveScope,AbortSignal.timeout(6000),fetcher);
  if('error' in token)return {error:'audience_unverified'};
  const accessToken=token.token;
  const base='https://www.googleapis.com/drive/v3/files/'+workbookId;
  async function read(path:string,query:URLSearchParams){
    const response=await fetcher(base+path+'?'+query.toString(),{method:'GET',cache:'no-store',redirect:'error',
      signal:AbortSignal.timeout(6000),headers:{Authorization:'Bearer '+accessToken}});
    if(!response.ok){await response.body?.cancel();throw new Error('metadata_unavailable');}
    return response.json();
  }
  try{
    const file=fileSchema.safeParse(await read('',new URLSearchParams({fields:'id,mimeType,driveId,owners(emailAddress),capabilities(canShare)',supportsAllDrives:'true'})));
    if(!file.success||file.data.id!==workbookId||file.data.driveId)return {error:'audience_unverified'};
    const ownerEmail=file.data.owners[0]!.emailAddress;
    if(ownerEmail===service)return {error:'audience_unverified'};
    const members:WorkbookAudienceApproval['members']=[];
    const seen=new Set<string>(),tokens=new Set<string>();
    let next:string|undefined;
    for(let page=0;page<4;page++){
      const query=new URLSearchParams({fields:'nextPageToken,permissions(type,role,emailAddress,deleted,pendingOwner,view)',
        pageSize:'100',supportsAllDrives:'true',includePermissionsForView:'published'});
      if(next)query.set('pageToken',next);
      const result=pageSchema.safeParse(await read('/permissions',query));
      if(!result.success||result.data.nextPageToken&&tokens.has(result.data.nextPageToken))return {error:'audience_unverified'};
      for(const p of result.data.permissions){
        if(p.deleted===true)continue;
        if(p.type!=='user'||!p.emailAddress||p.pendingOwner||p.view||seen.has(p.emailAddress))return {error:'audience_mismatch'};
        seen.add(p.emailAddress);
        if(p.emailAddress===ownerEmail){if(p.role!=='owner')return {error:'audience_mismatch'};continue;}
        if(p.emailAddress===service){if(p.role!=='writer')return {error:'audience_mismatch'};continue;}
        const parsed=member.safeParse({email:p.emailAddress,role:p.role});
        if(!parsed.success)return {error:'audience_mismatch'};
        members.push(parsed.data);
        if(members.length>100)return {error:'audience_unverified'};
      }
      next=result.data.nextPageToken;
      if(!next){
        if(!seen.has(service)||!seen.has(ownerEmail))return {error:'audience_unverified'};
        return {approval:{workbookId,ownerEmail,members:members.sort((a,b)=>a.email.localeCompare(b.email))}};
      }
      tokens.add(next);
    }
    return {error:'audience_unverified'};
  }catch{return {error:'audience_unverified'};}
}

export async function verifyWorkbookAudience(credentials:string|undefined,workbookId:string,approval:unknown,
  fetcher:typeof fetch=fetch):Promise<AudienceResult>{
  const parsed=approvalSchema.safeParse(approval);
  if(!parsed.success||parsed.data.workbookId!==workbookId)return 'audience_not_approved';
  const service=sheetsServiceAccountEmail(credentials)?.toLowerCase();
  if(!service||service===parsed.data.ownerEmail||parsed.data.members.some(m=>m.email===service))return 'audience_unverified';
  const observed=await discoverWorkbookAudience(credentials,workbookId,fetcher);
  if('error' in observed)return observed.error;
  const expected=new Map(parsed.data.members.map(m=>[m.email,m.role]));
  const actual=observed.approval;
  return actual.ownerEmail===parsed.data.ownerEmail&&actual.members.length===expected.size&&
    actual.members.every(m=>expected.get(m.email)===m.role)?'audience_verified':'audience_mismatch';
}
