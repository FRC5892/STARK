import {publishSeasonalSnapshot,snapshotMarker,type PublishTarget,type PublishResult,type LiveReportContext} from './sheets-publisher-transport.js';
import {verifyWorkbookAudience,type WorkbookAudienceApproval} from './sheets-audience.js';
import type {SeasonalSnapshot} from './sheets-snapshot.js';
export {snapshotMarker};
export type {PublishTarget,PublishResult,LiveReportContext};

// The sole synthetic fixture. Never read the real roster or attendance here.
export function makeSampleSnapshot(from:string,to:string):SeasonalSnapshot{
  const next=new Date(from+'T00:00:00Z');next.setUTCDate(next.getUTCDate()+1);
  const nextDay=next.toISOString().slice(0,10);
  const day=next.getUTCFullYear()<=9999&&nextDay<=to?nextDay:from;
  return {from,to,roster:[
    {studentId:'00000000001234',firstName:'Casey',lastName:'Sample',preferredName:'',graduationYear:null,active:true},
    {studentId:'00000000001235',firstName:'Jordan',lastName:'Sample',preferredName:'Jay',graduationYear:null,active:false},
    {studentId:'00000000001236',firstName:'Avery',lastName:'Sample',preferredName:'',graduationYear:null,active:true},
  ],daily:[
    {studentId:'00000000001234',day:from,totalMs:9_012_345},
    {studentId:'00000000001235',day,totalMs:0},
  ]};
}

// Validate the complete fixture before contacting Google; a real snapshot
// cannot accidentally use the sample path and bypass the audience gate.
export function publishSampleSnapshot(credentials:string|undefined,target:PublishTarget,snapshot:SeasonalSnapshot,
  verifyOnly=false,fetcher:typeof fetch=fetch):Promise<PublishResult>{
  try{
    if(!target.seasonLabel.startsWith('STARK Sample')||JSON.stringify(snapshot)!==JSON.stringify(makeSampleSnapshot(snapshot.from,snapshot.to)))return Promise.resolve('invalid_snapshot');
  }catch{return Promise.resolve('invalid_snapshot');}
  return publishSeasonalSnapshot(credentials,target,snapshot,fetcher,verifyOnly,true);
}

// This is the real-data release gate. Future live jobs must load a separately
// approved workbook owner/member allowlist from server-side configuration and
// call this entry point for every publication, not the synthetic transport.
// No live route or automatic job is enabled yet. Sharing can still change
// after verification; the school must control workbook access continuously.
export async function publishApprovedSeasonalSnapshot(credentials:string|undefined,target:PublishTarget,snapshot:SeasonalSnapshot|null,
  approval:WorkbookAudienceApproval|undefined,fetcher:typeof fetch=fetch,verifyOnly=false,report?:LiveReportContext):Promise<PublishResult>{
  if(target.layout==='stable-sample')return 'invalid_target';
  const audience=await verifyWorkbookAudience(credentials,target.workbookId,approval,fetcher);
  if(audience!=='audience_verified')return audience;
  return publishSeasonalSnapshot(credentials,target,snapshot,fetcher,verifyOnly,false,report);
}
