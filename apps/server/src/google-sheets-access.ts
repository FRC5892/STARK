import { createPrivateKey, sign, randomInt, randomUUID } from 'node:crypto';
import { z } from 'zod';

const accountSchema = z.object({
  type: z.literal('service_account'),
  client_email: z.email().refine(value => value.endsWith('.iam.gserviceaccount.com')),
  private_key: z.string().min(1).max(16384),
});
const tokenSchema = z.object({ access_token: z.string().min(1).max(8192) });
const tokenEndpoint = 'https://oauth2.googleapis.com/token';
const readScope = 'https://www.googleapis.com/auth/spreadsheets.readonly';
export const writeScope = 'https://www.googleapis.com/auth/spreadsheets';
export type SheetsAccess = 'read_access_verified' | 'write_access_verified' | 'credentials_missing' | 'credentials_invalid' | 'access_denied' | 'write_access_denied' | 'google_unavailable' | 'write_test_incomplete';
type TokenFailure = 'credentials_missing' | 'credentials_invalid' | 'google_unavailable';

// Expose only the identity a System Admin must share a workbook with.
export function sheetsServiceAccountEmail(credentials:string|undefined):string|null {
  if(!credentials||credentials==='disabled')return null;
  try{
    const parsed=accountSchema.safeParse(JSON.parse(credentials));
    return parsed.success?parsed.data.client_email:null;
  }catch{return null;}
}

// Fixed Google endpoints and short-lived scoped tokens minimize exposure.
// Never expose provider response bodies, assertions, tokens or credentials to logs or clients.
export async function getSheetsToken(credentials: string | undefined, scope: string, signal: AbortSignal, fetcher: typeof fetch): Promise<{token:string}|{error:TokenFailure}> {
  if (!credentials || credentials === 'disabled') return {error:'credentials_missing'};
  let assertion: string;
  try {
    const account = accountSchema.parse(JSON.parse(credentials));
    const key = createPrivateKey(account.private_key);
    if (key.asymmetricKeyType !== 'rsa' || (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048) return {error:'credentials_invalid'};
    const now = Math.floor(Date.now() / 1000);
    const encoded = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const message = encoded({alg: 'RS256', typ: 'JWT'}) + '.' + encoded({iss: account.client_email, scope, aud: tokenEndpoint, iat: now, exp: now + 300});
    assertion = message + '.' + sign('RSA-SHA256', Buffer.from(message), key).toString('base64url');
  } catch { return {error:'credentials_invalid'}; }
  try {
    const tokenResponse = await fetcher(tokenEndpoint, {
      method: 'POST', redirect: 'error', cache: 'no-store', signal,
      headers: {'Content-Type': 'application/x-www-form-urlencoded'},
      body: new URLSearchParams({grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion}),
    });
    if (!tokenResponse.ok) {
      await tokenResponse.body?.cancel();
      return {error:[400,401,403].includes(tokenResponse.status) ? 'credentials_invalid' : 'google_unavailable'};
    }
    const token = tokenSchema.safeParse(await tokenResponse.json());
    if (!token.success) return {error:'google_unavailable'};
    return {token:token.data.access_token};
  } catch { return {error:'google_unavailable'}; }
}

// Read-only probe: do not fetch grid data, tab titles, users or permissions.
export async function checkSheetsReadAccess(credentials: string | undefined, workbookId: string, fetcher: typeof fetch = fetch): Promise<SheetsAccess> {
  if (!/^[A-Za-z0-9_-]{1,200}$/.test(workbookId)) return 'access_denied';
  const signal = AbortSignal.timeout(10000);
  const token = await getSheetsToken(credentials,readScope,signal,fetcher);
  if ('error' in token) return token.error;
  try {
    const url = new URL('https://sheets.googleapis.com/v4/spreadsheets/' + workbookId);
    url.searchParams.set('fields', 'spreadsheetId');
    url.searchParams.set('includeGridData', 'false');
    const response = await fetcher(url, {method:'GET', redirect:'error', cache:'no-store', signal, headers:{Authorization:'Bearer ' + token.token}});
    if (!response.ok) {
      await response.body?.cancel();
      return [401, 403, 404].includes(response.status) ? 'access_denied' : 'google_unavailable';
    }
    const result = z.object({spreadsheetId:z.literal(workbookId)}).safeParse(await response.json());
    return result.success ? 'read_access_verified' : 'google_unavailable';
  } catch { return 'google_unavailable'; }
}

// Explicit synthetic write probe, never a roster export. An atomic batch creates
// a new, randomly named 1x1 hidden tab and writes a literal unique marker.
// Never overwrite an existing tab; delete only after verifying its identity and
// marker. A failed/ambiguous network response may leave a harmless test tab.
export async function checkSheetsWriteAccess(credentials:string|undefined,workbookId:string,fetcher:typeof fetch=fetch):Promise<SheetsAccess>{
  if(!/^[A-Za-z0-9_-]{1,200}$/.test(workbookId))return 'access_denied';
  const token=await getSheetsToken(credentials,writeScope,AbortSignal.timeout(6000),fetcher);
  if('error' in token)return token.error;
  const nonce=randomUUID(), title='STARK connection test '+nonce, marker='STARK synthetic test '+nonce;
  const sheetId=randomInt(1,2147483647);
  const base='https://sheets.googleapis.com/v4/spreadsheets/'+workbookId;
  const call=async(path:string,body?:unknown)=>{
    const res=await fetcher(base+path,{method:body?'POST':'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(6000),
      headers:{Authorization:'Bearer '+token.token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
    return res;
  };
  const batch=(requests:unknown[])=>call(':batchUpdate',{requests,includeSpreadsheetInResponse:false});
  // Never retry the create operation. A definite client-side rejection is
  // atomic; a lost response is ambiguous and must be read back safely.
  try{
    const added=await batch([
      {addSheet:{properties:{sheetId,title,hidden:true,gridProperties:{rowCount:1,columnCount:1}}}},
      {updateCells:{start:{sheetId,rowIndex:0,columnIndex:0},rows:[{values:[{userEnteredValue:{stringValue:marker}}]}],fields:'userEnteredValue'}}
    ]);
    const status=added.status;
    await added.body?.cancel();
    if(!added.ok&&status>=400&&status<500&&status!==408&&status!==429)return [401,403,404].includes(status)?'write_access_denied':'google_unavailable';
  }catch{/* Reconcile only our unique cell before attempting cleanup. */}
  const query=new URLSearchParams({ranges:"'"+title+"'!A1",fields:'spreadsheetId,sheets(properties(sheetId,title),data(rowData(values(userEnteredValue))))'});
  try{
    const read=await call('?'+query.toString());
    if(!read.ok){await read.body?.cancel();return 'write_test_incomplete';}
    const result=z.object({spreadsheetId:z.literal(workbookId),sheets:z.tuple([z.object({
      properties:z.object({sheetId:z.literal(sheetId),title:z.literal(title)}),
      data:z.tuple([z.object({rowData:z.tuple([z.object({values:z.tuple([z.object({userEnteredValue:z.object({stringValue:z.literal(marker)})})])})])})])
    })])}).safeParse(await read.json());
    if(!result.success)return 'write_test_incomplete';
  }catch{return 'write_test_incomplete';}
  try{
    const removed=await batch([{deleteSheet:{sheetId}}]);
    await removed.body?.cancel();
    return removed.ok?'write_access_verified':'write_test_incomplete';
  }catch{return 'write_test_incomplete';}
}
