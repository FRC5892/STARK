import { appFetch } from '../../../packages/shared/src/browser-update.js';
import { createServerClock,serverTimeHeader } from '../../../packages/shared/src/server-clock.js';

const clock=createServerClock();
// performance.now() may stop ticking during OS sleep. Wall time is only
// a change detector, never a source of official timestamps.
const maximumClockGapMs=3_000;
let generation=0, trusted=false;
let sampledWall=0,sampledMono=0;
export function invalidateServerClock(){trusted=false;generation++;}
export function serverClockSynced(){
  if(trusted&&Math.abs((Date.now()-sampledWall)-(performance.now()-sampledMono))>maximumClockGapMs)invalidateServerClock();
  return trusted;
}
export function serverNow(){
  const now=clock.now();
  if(now===null)throw new Error('Server time is not available');
  return now;
}

/** appFetch for kiosk API calls that also records a monotonic server clock. */
export async function kioskFetch(input:string,init?:RequestInit){
  serverClockSynced();
  const epoch=generation,sentAt=performance.now(),wallAt=Date.now();
  const response=await appFetch(input,init);
  const receivedAt=performance.now(),receivedWall=Date.now();
  // Ignore requests spanning resume, including ones whose monotonic RTT
  // looked short because the OS slept between sending and receiving.
  if(epoch===generation&&Math.abs((receivedWall-wallAt)-(receivedAt-sentAt))<=maximumClockGapMs&&
    clock.observe(sentAt,receivedAt,response.headers.get(serverTimeHeader))){
    sampledWall=receivedWall;sampledMono=receivedAt;trusted=true;
  }
  return response;
}

/** A slow status request is not a reliable first sample. Try the existing
 * lightweight version probe (no DB) before enabling scans or queue cleanup. */
export async function ensureServerClock(signal:AbortSignal){
  if(serverClockSynced())return;
  const response=await kioskFetch('/api/v1/version?clock=1',{cache:'no-store',credentials:'same-origin',redirect:'error',signal});
  void response.body?.cancel().catch(()=>{});
  if(!response.ok||!serverClockSynced())throw new Error('Server time is not available');
}
