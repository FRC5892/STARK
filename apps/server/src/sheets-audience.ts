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

// Never fetch workbook contents, list unrelated files, alter sharing, or
// serialize reader identities to logs or clients. No group/domain/public or
// published-link permission may be accepted implicitly.
export async function verifyWorkbookAudience(credentials:string|undefined,workbookId:string,approval:unknown,
  fetcher:typeof fetch=fetch):Promise<AudienceResult>{
  const parsed=approvalSchema.safeParse(approval);
  if(!parsed.success||parsed.data.workbookId!==workbookId)return 'audience_not_approved';
  const service=sheetsServiceAccountEmail(credentials)?.toLowerCase();
  if(!service||service===parsed.data.ownerEmail||parsed.data.members.some(m=>m.email===service))return 'audience_unverified';
  const token=await getSheetsToken(credentials,driveScope,AbortSignal.timeout(6000),fetcher);
  if('error' in token)return 'audience_unverified';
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
    if(!file.success||file.data.id!==workbookId||file.data.driveId)return 'audience_unverified';
    if(file.data.owners[0]?.emailAddress!==parsed.data.ownerEmail)return 'audience_mismatch';
    const allowed=new Map<string,string>([[parsed.data.ownerEmail,'owner'],[service,'writer'],
      ...parsed.data.members.map(m=>[m.email,m.role] as [string,string])]);
    const seen=new Set<string>(),tokens=new Set<string>();
    let next:string|undefined;
    // Bound response size and latency, fail closed on incomplete pagination.
    for(let page=0;page<4;page++){
      const query=new URLSearchParams({fields:'nextPageToken,permissions(type,role,emailAddress,deleted,pendingOwner,view)',
        pageSize:'100',supportsAllDrives:'true',includePermissionsForView:'published'});
      if(next)query.set('pageToken',next);
      const result=pageSchema.safeParse(await read('/permissions',query));
      if(!result.success)return 'audience_unverified';
      for(const p of result.data.permissions){
        if(p.deleted===true)continue;
        if(p.type!=='user'||!p.emailAddress||p.pendingOwner||p.view||allowed.get(p.emailAddress)!==p.role)return 'audience_mismatch';
        seen.add(p.emailAddress);
      }
      next=result.data.nextPageToken;
      if(!next){
        if(!seen.has(service)||!seen.has(parsed.data.ownerEmail))return 'audience_unverified';
        return seen.size===allowed.size?'audience_verified':'audience_mismatch';
      }
      if(tokens.has(next))return 'audience_unverified';
      tokens.add(next);
    }
    return 'audience_unverified';
  }catch{return 'audience_unverified';}
}
