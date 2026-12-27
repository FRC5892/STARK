import { createPrivateKey, sign } from 'node:crypto';
import { z } from 'zod';

const accountSchema = z.object({
  type: z.literal('service_account'),
  client_email: z.email().refine(value => value.endsWith('.iam.gserviceaccount.com')),
  private_key: z.string().min(1).max(16384),
});
const tokenSchema = z.object({ access_token: z.string().min(1).max(8192) });
const tokenEndpoint = 'https://oauth2.googleapis.com/token';
const scope = 'https://www.googleapis.com/auth/spreadsheets.readonly';
export type SheetsAccess = 'read_access_verified' | 'credentials_missing' | 'credentials_invalid' | 'access_denied' | 'google_unavailable';

// A read-only probe: do not fetch grid data, tab titles, users or permissions.
// Fixed Google endpoints and a short-lived, read-only token minimize exposure.
// Never expose provider response bodies, assertions, tokens or credentials to logs or clients.
export async function checkSheetsReadAccess(credentials: string | undefined, workbookId: string, fetcher: typeof fetch = fetch): Promise<SheetsAccess> {
  if (!credentials || credentials === 'disabled') return 'credentials_missing';
  if (!/^[A-Za-z0-9_-]{1,200}$/.test(workbookId)) return 'access_denied';
  let assertion: string;
  try {
    const account = accountSchema.parse(JSON.parse(credentials));
    const key = createPrivateKey(account.private_key);
    if (key.asymmetricKeyType !== 'rsa' || (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048) return 'credentials_invalid';
    const now = Math.floor(Date.now() / 1000);
    const encoded = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const message = encoded({alg: 'RS256', typ: 'JWT'}) + '.' + encoded({iss: account.client_email, scope, aud: tokenEndpoint, iat: now, exp: now + 300});
    assertion = message + '.' + sign('RSA-SHA256', Buffer.from(message), key).toString('base64url');
  } catch { return 'credentials_invalid'; }
  // No redirect following or user-controlled endpoints. One deadline covers both calls.
  const signal = AbortSignal.timeout(10000);
  try {
    const tokenResponse = await fetcher(tokenEndpoint, {
      method: 'POST', redirect: 'error', cache: 'no-store', signal,
      headers: {'Content-Type': 'application/x-www-form-urlencoded'},
      body: new URLSearchParams({grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion}),
    });
    if (!tokenResponse.ok) {
      await tokenResponse.body?.cancel();
      return tokenResponse.status === 400 || tokenResponse.status === 401 || tokenResponse.status === 403 ? 'credentials_invalid' : 'google_unavailable';
    }
    const token = tokenSchema.safeParse(await tokenResponse.json());
    if (!token.success) return 'google_unavailable';
    const url = new URL('https://sheets.googleapis.com/v4/spreadsheets/' + workbookId);
    url.searchParams.set('fields', 'spreadsheetId');
    url.searchParams.set('includeGridData', 'false');
    const response = await fetcher(url, {method:'GET', redirect:'error', cache:'no-store', signal, headers:{Authorization:'Bearer ' + token.data.access_token}});
    if (!response.ok) {
      await response.body?.cancel();
      return [401, 403, 404].includes(response.status) ? 'access_denied' : 'google_unavailable';
    }
    const result = z.object({spreadsheetId:z.literal(workbookId)}).safeParse(await response.json());
    return result.success ? 'read_access_verified' : 'google_unavailable';
  } catch { return 'google_unavailable'; }
}
