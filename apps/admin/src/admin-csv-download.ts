import { adminFetch, currentAdminAccess } from './admin-access.js';

export async function downloadAdminCsv(url:string,filename:string):Promise<void> {
  const access=currentAdminAccess();
  const response=await adminFetch(url,{cache:'no-store',credentials:'same-origin'});
  if(!response.ok||!response.headers.get('content-type')?.toLowerCase().startsWith('text/csv')) {
    throw new Error('CSV download failed');
  }
  const link=document.createElement('a');
  const body=await response.blob();
  if(access!==currentAdminAccess())throw new Error('Access changed');
  const objectUrl=URL.createObjectURL(body);
  try {
    link.href=objectUrl;
    link.download=filename;
    document.body.append(link);
    link.click();
  }finally {
    link.remove();
    // Keep the blob alive while iOS and other browsers start the download.
    window.setTimeout(()=>URL.revokeObjectURL(objectUrl),30_000);
  }
}
