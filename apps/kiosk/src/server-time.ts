import { appFetch } from '../../../packages/shared/src/browser-update.js';
import { createServerClock,serverTimeHeader } from '../../../packages/shared/src/server-clock.js';

// One estimate per page. Status loads before scanning is enabled and every
// kiosk response refreshes it, so the offset is current before the first scan.
const clock=createServerClock();

/** Server-equivalent epoch milliseconds for scan timestamps and server-issued expiries. */
export function serverNow(){return clock.now();}

/** appFetch for kiosk API calls that also records the server clock from the response. */
export async function kioskFetch(input:string,init?:RequestInit){
  const sentAt=Date.now();
  const response=await appFetch(input,init);
  clock.observe(sentAt,Date.now(),response.headers.get(serverTimeHeader));
  return response;
}
