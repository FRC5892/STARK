import { appFetch } from '../../../packages/shared/src/browser-update.js';
import { createServerClock,serverTimeHeader } from '../../../packages/shared/src/server-clock.js';

const clock=createServerClock();
export function serverClockSynced(){return clock.synced();}
export function serverNow(){
  const now=clock.now();
  if(now===null)throw new Error('Server time is not available');
  return now;
}

/** appFetch for kiosk API calls that also records a monotonic server clock. */
export async function kioskFetch(input:string,init?:RequestInit){
  const sentAt=performance.now();
  const response=await appFetch(input,init);
  clock.observe(sentAt,performance.now(),response.headers.get(serverTimeHeader));
  return response;
}

/** A slow status request is not a reliable first sample. Try the existing
 * lightweight version probe (no DB) before enabling scans or queue cleanup. */
export async function ensureServerClock(signal:AbortSignal){
  if(clock.synced())return;
  const response=await kioskFetch('/api/v1/version?clock=1',{cache:'no-store',credentials:'same-origin',redirect:'error',signal});
  void response.body?.cancel().catch(()=>{});
  if(!response.ok||!clock.synced())throw new Error('Server time is not available');
}
