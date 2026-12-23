import { appFetch } from '../../../packages/shared/src/browser-update.js';

// Invalidate responses from a previous identity or permission scope.
export const adminAccessEndedEvent='stark-admin-access-ended';
export const adminAccessClearedEvent='stark-admin-access-cleared';
let generation=0;
export function currentAdminAccess(){ return generation; }
export function invalidateAdminAccess(){
  generation++;
  window.dispatchEvent(new Event(adminAccessClearedEvent));
}

export async function adminFetch(url:string,init?:RequestInit):Promise<Response>{
  const started=generation;
  const response=await appFetch(url,{cache:'no-store',credentials:'same-origin',redirect:'error',...init});
  if(started!==generation)throw new DOMException('Access changed','AbortError');
  if(response.status===401||response.status===403){
    const body=await response.clone().json().catch(()=>null);
    if(started!==generation)throw new DOMException('Access changed','AbortError');
    // A proxy, captive portal, or invalid-origin response does not establish
    // that the signed-in account has lost permission.
    if((response.status===401&&body?.error==='not_authenticated')||
       (response.status===403&&body?.error==='forbidden')){
      window.dispatchEvent(new CustomEvent(adminAccessEndedEvent,{detail:response.status}));
    }
  }
  return response;
}
