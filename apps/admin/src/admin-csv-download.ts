import { appFetch } from '../../../packages/shared/src/browser-update.js';

export async function downloadAdminCsv(url:string,filename:string):Promise<void> {
  const response=await appFetch(url,{cache:'no-store',credentials:'same-origin'});
  if(!response.ok||!response.headers.get('content-type')?.toLowerCase().startsWith('text/csv')) {
    throw new Error('CSV download failed');
  }
  const link=document.createElement('a');
  const objectUrl=URL.createObjectURL(await response.blob());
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
