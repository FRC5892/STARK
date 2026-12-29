import {Badge,Card,DataList,Flex,Heading,Link,Text} from '@radix-ui/themes';
import {useEffect,useRef,useState} from 'react';
import {AdminButton,AdminCheckbox,AdminError,AdminFormActions,AdminLoading,AdminPrimaryButton,AdminTimestamp} from './admin-controls.js';
import {AdminConfirmationDialog,AdminDialog,useAdminConfirmation} from './admin-dialog.js';
import {adminFailure,adminJson} from './admin-api.js';
import {canLeaveDraft} from '../../../packages/shared/src/browser-update.js';

export type SyncSeason={workbookUrl:string;seasonLabel:string;from:string;to:string;revision:number;seasonId?:string};
export type LiveSyncStatus=SyncSeason&{seasonId:string;enabled:boolean;state:'idle'|'running'|'succeeded'|'failed'|'unconfirmed';lastSuccessfulAt:string|null;error:string|null};
type Audience={workbookId:string;ownerEmail:string;members:{email:string;role:'reader'|'commenter'|'writer'}[]};
type AudienceSelection={kind:'draft'|'active';season:SyncSeason&{seasonId:string};previous?:LiveSyncStatus|null};
const base='/api/v1/admin/sync/live';
export const syncDay=(day:string)=>new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'short',day:'numeric',year:'numeric'}).format(new Date(day+'T00:00:00Z'));
const errors:Record<string,string>={
  audience_unverified:'Could not verify who can access the spreadsheet. Check the service account, Google Drive API and sharing settings',
  audience_mismatch:'Spreadsheet access has changed or includes unsupported sharing. Share only with approved individual accounts',
  audience_not_approved:'Review and approve spreadsheet access first',
  stale_configuration:'The configuration changed. Reload and try again',
  sync_in_progress:'A sync is already running or its result needs to be checked',
  confirm_final_season:'Sync the previous season and confirm its final totals. The next season must start after it ends',
  workbook_change_requires_archive:'Use the same workbook for the next season',
  forbidden:'You no longer have access to Sync',
  test_rate_limited:'Too many attempts. Try again in a minute',
  google_unavailable:'Could not reach Google Sheets. Try again',
  owner_verification_unavailable:'Could not verify the workbook owner',
  access_denied:'Check the spreadsheet sharing settings',
  credentials_missing:'The Google service account is not set up',
  credentials_invalid:'Google could not authenticate the service account',
  target_conflict:'The destination tabs conflict with existing content or protection',
  snapshot_too_large:'The season has too much data to sync',
  invalid_snapshot:'Could not prepare the roster and hours',
  invalid_target:'Could not prepare the spreadsheet tabs',
  recovery_required:'Could not match the previous sync. Review the spreadsheet before retrying',
};
const liveError=(cause:unknown)=>adminFailure(cause,errors,'Could not complete the request. Reload to check its status');

export function AudienceReview({selection,serviceAccountEmail,onDismiss,onChanged,restoreFocus}:{selection:AudienceSelection;serviceAccountEmail:string|null;onDismiss:()=>void;onChanged:()=>Promise<void>;restoreFocus:()=>HTMLElement|null}){
  const [audience,setAudience]=useState<Audience|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const [approved,setApproved]=useState(false);
  const [final,setFinal]=useState(false);
  const [saving,setSaving]=useState(false);
  const [attempt,setAttempt]=useState(0);
  const {kind,season,previous}=selection;
  const rollover=kind==='draft'&&!!previous;
  useEffect(()=>{
    const controller=new AbortController();
    setLoading(true);setError('');setAudience(null);setApproved(false);setFinal(false);
    void adminJson<{approval:Audience}>(base+'/audience',{method:'POST',body:{kind,seasonId:season.seasonId,expectedRevision:season.revision},signal:controller.signal})
      .then(result=>{if(!controller.signal.aborted)setAudience(result.approval);})
      .catch(cause=>{if(!controller.signal.aborted)setError(liveError(cause));})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return()=>controller.abort();
  },[kind,season.seasonId,season.revision,attempt]);
  async function confirm(){
    if(!audience||!approved||saving||rollover&&!final)return;
    setSaving(true);setError('');
    try{
      const body={expectedRevision:season.revision,approval:audience,confirmSchoolApproval:true,...(kind==='draft'?{seasonId:season.seasonId,confirmFinal:final}:{})};
      await adminJson(base+(kind==='draft'?'/activate':'/resume'),{method:'POST',body});
      await onChanged();onDismiss();
    }catch(cause){setError(liveError(cause));setApproved(false);setFinal(false);}
    finally{setSaving(false);}
  }
  const label=kind==='draft'?'Activate sync':'Approve access';
  return <AdminDialog id="sheet-audience-review" title={kind==='draft'?'Activate Google Sheets sync':'Review spreadsheet access'}
    fixedHeader closeButtonLabel="Close" onDismiss={()=>{if(!saving)onDismiss();}} restoreFocus={restoreFocus}>
    <Text size="2">Real student IDs, roster and daily hours will be published to this spreadsheet. Do not use a personal or test workbook</Text>
    <DataList.Root size="2" orientation="vertical">
      <DataList.Item><DataList.Label>Spreadsheet</DataList.Label><DataList.Value><Text style={{overflowWrap:'anywhere'}}><Link href={season.workbookUrl} target="_blank" rel="noopener noreferrer">{season.workbookUrl}</Link></Text></DataList.Value></DataList.Item>
      <DataList.Item><DataList.Label>Season</DataList.Label><DataList.Value>{season.seasonLabel} · {syncDay(season.from)} – {syncDay(season.to)}</DataList.Value></DataList.Item>
    </DataList.Root>
    {loading?<AdminLoading>Checking spreadsheet access…</AdminLoading>:audience?<Flex direction="column" gap="3">
      <Heading as="h3" size="3">People with access</Heading>
      <DataList.Root size="2" orientation="vertical">
        <DataList.Item><DataList.Label>Owner</DataList.Label><DataList.Value><Text style={{overflowWrap:'anywhere'}}>{audience.ownerEmail}</Text></DataList.Value></DataList.Item>
        {serviceAccountEmail&&<DataList.Item><DataList.Label>STARK · Editor</DataList.Label><DataList.Value><Text style={{overflowWrap:'anywhere'}}>{serviceAccountEmail}</Text></DataList.Value></DataList.Item>}
        {audience.members.map(member=><DataList.Item key={member.email}><DataList.Label>{member.role==='writer'?'Editor':member.role==='commenter'?'Commenter':'Viewer'}</DataList.Label><DataList.Value><Text style={{overflowWrap:'anywhere'}}>{member.email}</Text></DataList.Value></DataList.Item>)}
      </DataList.Root>
      {rollover&&<Text size="2">The previous season’s tabs stay in this workbook. Sync and confirm its final totals before starting the next season</Text>}
      <AdminCheckbox label="The school has approved this workbook and everyone listed may access current and archived student records" checked={approved} disabled={saving} onCheckedChange={setApproved}/>
      {rollover&&<AdminCheckbox label="I have verified the previous season’s final totals" checked={final} disabled={saving} onCheckedChange={setFinal}/>}
      {error&&<AdminError>{error}</AdminError>}
      <AdminFormActions><AdminPrimaryButton disabled={saving||!approved||rollover&&!final} onClick={()=>void confirm()}>{saving?'Saving…':label}</AdminPrimaryButton></AdminFormActions>
    </Flex>:<><AdminError>{error}</AdminError><AdminFormActions><AdminButton onClick={()=>setAttempt(n=>n+1)}>Check access again</AdminButton></AdminFormActions></>}
  </AdminDialog>;
}

export function LiveSyncCard({live,serviceAccountEmail,onChanged}:{live:LiveSyncStatus;serviceAccountEmail:string|null;onChanged:()=>Promise<void>}){
  const [review,setReview]=useState<AudienceSelection|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const reviewTrigger=useRef<HTMLButtonElement>(null);
  const {confirmation,requestConfirmation,clearConfirmation}=useAdminConfirmation();
  const running=busy||live.state==='running';
  const uncertain=live.state==='unconfirmed';
  const failed=live.state==='failed';
  const overdue=live.enabled&&!!live.lastSuccessfulAt&&Date.now()-Date.parse(live.lastSuccessfulAt)>36*60*60_000;
  async function action(name:'sync'|'pause'){
    setBusy(true);setError('');
    try{await adminJson(base+'/'+name,{method:'POST',body:{expectedRevision:live.revision}});}
    catch(cause){setError(liveError(cause));}
    finally{await onChanged();setBusy(false);}
  }
  return <Card size="2" variant="surface" role="region" aria-label="Live Google Sheets sync"><Flex direction="column" gap="3">
    <Flex align="center" justify="between" gap="2" wrap="wrap">
      <Heading as="h3" size="3">Google Sheets</Heading>
      <Badge radius="full" color={!live.enabled?'gray':running?'gray':uncertain||overdue?'orange':failed?'red':'green'}>{!live.enabled?'Paused':running?'Syncing':uncertain?'Check sync':failed?'Sync failed':overdue?'Sync overdue':live.state==='succeeded'?'Synced':'Active'}</Badge>
    </Flex>
    <Text size="2">Publish the real roster and daily hours to your approved spreadsheet once per day, or select Sync at any time</Text>
    <DataList.Root size="2" orientation={{initial:'vertical',sm:'horizontal'}}>
      <DataList.Item><DataList.Label>Spreadsheet</DataList.Label><DataList.Value><Text style={{overflowWrap:'anywhere'}}><Link href={live.workbookUrl} target="_blank" rel="noopener noreferrer">{live.workbookUrl}</Link></Text></DataList.Value></DataList.Item>
      <DataList.Item><DataList.Label>Season</DataList.Label><DataList.Value>{live.seasonLabel}</DataList.Value></DataList.Item>
      <DataList.Item><DataList.Label>Dates</DataList.Label><DataList.Value>{syncDay(live.from)} – {syncDay(live.to)}</DataList.Value></DataList.Item>
      <DataList.Item><DataList.Label>Last sync</DataList.Label><DataList.Value>{live.lastSuccessfulAt?<AdminTimestamp value={live.lastSuccessfulAt}/>: 'Never'}</DataList.Value></DataList.Item>
    </DataList.Root>
    {uncertain&&!running&&<Text size="2" role="status" color="orange">Could not confirm the previous sync. Select Sync to check its result without writing again</Text>}
    {failed&&!running&&!uncertain&&<Text size="2" role="status" color="red">{errors[live.error??'']??'Sync failed. Check the spreadsheet and try again'}</Text>}
    {overdue&&!running&&!uncertain&&!failed&&<Text size="2" color="orange" role="status">Daily sync is overdue. Select Sync and check the scheduled workflow</Text>}
    {live.state==='succeeded'&&live.enabled&&!running&&!overdue&&<Text size="2" color="green" role="status">Student data synced</Text>}
    {error&&<AdminError>{error}</AdminError>}
    <Flex justify="end" gap="2" wrap="wrap">
      <AdminButton size="3" ref={reviewTrigger} disabled={!serviceAccountEmail||running||uncertain} onClick={()=>{if(canLeaveDraft())setReview({kind:'active',season:live});}}>{live.enabled?'Review access':'Resume'}</AdminButton>
      {live.enabled&&<AdminButton size="3" disabled={running||uncertain} onClick={()=>requestConfirmation({title:'Pause Google Sheets sync',description:'Stop further syncs. Existing spreadsheet data will remain available',action:'Pause',onConfirm:()=>void action('pause')})}>Pause</AdminButton>}
      <AdminPrimaryButton size="3" disabled={!live.enabled||!serviceAccountEmail||running} onClick={()=>requestConfirmation({title:uncertain?'Check sync':'Sync student data',description:uncertain?'Check the previous result without writing again':'Update the protected roster and daily hours tabs in your approved spreadsheet',action:'Sync',onConfirm:()=>void action('sync')})}>{running?'Syncing…':'Sync'}</AdminPrimaryButton>
    </Flex>
    {confirmation&&<AdminConfirmationDialog id="live-sync-confirmation" confirmation={confirmation} onDismiss={clearConfirmation}/>}
    {review&&<AudienceReview selection={review} serviceAccountEmail={serviceAccountEmail} onDismiss={()=>setReview(null)} onChanged={onChanged} restoreFocus={()=>reviewTrigger.current}/>}
  </Flex></Card>;
}
