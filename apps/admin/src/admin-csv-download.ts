import { readAdminResponse } from './admin-api.js';
import { currentAdminAccess } from './admin-access.js';

export async function downloadAdminCsv(url:string,filename:string):Promise<void> {
  const access=currentAdminAccess();
  const body=await readAdminResponse(url,undefined,async response=>{
    if(!response.ok||!response.headers.get('content-type')?.toLowerCase().startsWith('text/csv')) {
      throw new Error('CSV download failed');
    }
    return response.blob();
  });
  if(access!==currentAdminAccess())throw new Error('Access changed');
  const link=document.createElement('a');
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
