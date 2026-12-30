import {Flex,Heading,Link,Text} from '@radix-ui/themes';
import {useEffect,useRef,useState} from 'react';
import {AdminBadge,AdminButton,AdminCardActions,AdminCheckbox,AdminDetails,AdminError,AdminFormActions,AdminLoading,AdminPrimaryButton,AdminSectionCard,AdminStatusText,AdminTimestamp} from './admin-controls.js';
import {displayDayRange} from './admin-format.js';
import {AdminConfirmationDialog,AdminDialog,useAdminConfirmation} from './admin-dialog.js';
import {adminFailure,adminJson} from './admin-api.js';
import {canLeaveDraft} from '../../../packages/shared/src/browser-update.js';

export type SyncSeason={workbookUrl:string;seasonLabel:string;from:string;to:string;revision:number;seasonId?:string};
export type LiveSyncStatus=SyncSeason&{seasonId:string;enabled:boolean;state:'idle'|'running'|'succeeded'|'failed'|'unconfirmed';lastSuccessfulAt:string|null;error:string|null};
type Audience={workbookId:string;ownerEmail:string;members:{email:string;role:'reader'|'commenter'|'writer'}[]};
type AudienceSelection={kind:'draft'|'active';season:SyncSeason&{seasonId:string};previous?:LiveSyncStatus|null};
const base='/api/v1/admin/sync/live';
const memberRoles={writer:'Editor',commenter:'Commenter',reader:'Viewer'} as const;
export function SpreadsheetLink({url}:{url:string}){
  return <Link href={url} target="_blank" rel="noopener noreferrer">{url}</Link>;
}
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
    {kind==='draft'&&<Flex direction="column" gap="2">
      <Heading as="h3" size="3">What activation does</Heading>
      <Text size="2">Enables one-way sync from STARK to this spreadsheet. Activation does not publish immediately. Select Sync for the first export, or wait for the daily sync after 1:15 AM Central</Text>
      <Text size="2">Publishes student IDs, names and preferred names, graduation years, active status and credited hours by day for this season. Includes active students and inactive students who attended this season. No individual check-in or checkout times or detailed logs are shared</Text>
      <Text size="2">STARK maintains protected roster, daily hours and season tabs. Staff can use the editable Hours report to choose date ranges. Spreadsheet edits never change STARK records, and other staff tabs and formulas are preserved</Text>
      <Text size="2">Pause stops future updates, but data already shared stays in the spreadsheet. Review access before resuming</Text>
    </Flex>}
    {kind==='active'&&<Text size="2">Real student IDs, roster and daily hours will be published to this spreadsheet</Text>}
    <Text size="2">Use only a school-approved workbook, never a personal or test workbook. Everyone with access can see current and archived student records. STARK rechecks access before every sync and blocks publishing if it no longer matches the approved audience</Text>
    <AdminDetails size="2" orientation="vertical" fields={[
      ['Spreadsheet',<SpreadsheetLink url={season.workbookUrl}/>],
      ['Season',season.seasonLabel+' · '+displayDayRange(season.from,season.to)],
    ]}/>
    {loading?<AdminLoading>Checking spreadsheet access…</AdminLoading>:audience?<Flex direction="column" gap="3">
      <Heading as="h3" size="3">People with access</Heading>
      <AdminDetails size="2" orientation="vertical" fields={[
        ['Owner',audience.ownerEmail],
        !!serviceAccountEmail&&['STARK · Editor',serviceAccountEmail],
        ...audience.members.map(member=>[memberRoles[member.role],member.email,member.email] as const),
      ]}/>
      {rollover&&<Text size="2">The previous season’s tabs stay in this workbook and stop receiving updates. Sync and confirm its final totals before starting the next season</Text>}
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
  return <AdminSectionCard label="Live Google Sheets sync" title="Google Sheets"
    status={<AdminBadge color={!live.enabled?'gray':running?'gray':uncertain||overdue?'orange':failed?'red':'green'}>{!live.enabled?'Paused':running?'Syncing':uncertain?'Check sync':failed?'Sync failed':overdue?'Sync overdue':live.state==='succeeded'?'Synced':'Active'}</AdminBadge>}
    description="Publish the real roster and daily hours to your approved spreadsheet once per day, or select Sync at any time">
    <AdminDetails size="2" orientation={{initial:'vertical',sm:'horizontal'}} fields={[
      ['Spreadsheet',<SpreadsheetLink url={live.workbookUrl}/>],
      ['Season',live.seasonLabel],
      ['Dates',displayDayRange(live.from,live.to)],
      ['Last sync',live.lastSuccessfulAt?<AdminTimestamp value={live.lastSuccessfulAt}/>:'Never'],
    ]}/>
    {uncertain&&!running&&<AdminStatusText color="orange">Could not confirm the previous sync. Select Sync to check its result without writing again</AdminStatusText>}
    {failed&&!running&&!uncertain&&<AdminStatusText color="red">{errors[live.error??'']??'Sync failed. Check the spreadsheet and try again'}</AdminStatusText>}
    {overdue&&!running&&!uncertain&&!failed&&<AdminStatusText color="orange">Daily sync is overdue. Select Sync and check the scheduled workflow</AdminStatusText>}
    {live.state==='succeeded'&&live.enabled&&!running&&!overdue&&<AdminStatusText color="green">Student data synced</AdminStatusText>}
    {error&&<AdminError>{error}</AdminError>}
    <AdminCardActions>
      <AdminButton size="3" ref={reviewTrigger} disabled={!serviceAccountEmail||running||uncertain} onClick={()=>{if(canLeaveDraft())setReview({kind:'active',season:live});}}>{live.enabled?'Review access':'Resume'}</AdminButton>
      {live.enabled&&<AdminButton size="3" disabled={running||uncertain} onClick={()=>requestConfirmation({title:'Pause Google Sheets sync',description:'Stop further syncs. Existing spreadsheet data will remain available',action:'Pause',onConfirm:()=>void action('pause')})}>Pause</AdminButton>}
      <AdminPrimaryButton size="3" disabled={!live.enabled||!serviceAccountEmail||running} onClick={()=>requestConfirmation({title:uncertain?'Check sync':'Sync student data',description:uncertain?'Check the previous result without writing again':'STARK syncs automatically each day after 1:15 AM Central. Use this manual sync only when you need an immediate update to the protected roster and daily hours in your approved spreadsheet',action:'Sync',onConfirm:()=>void action('sync')})}>{running?'Syncing…':'Sync'}</AdminPrimaryButton>
    </AdminCardActions>
    {confirmation&&<AdminConfirmationDialog id="live-sync-confirmation" confirmation={confirmation} onDismiss={clearConfirmation}/>}
    {review&&<AudienceReview selection={review} serviceAccountEmail={serviceAccountEmail} onDismiss={()=>setReview(null)} onChanged={onChanged} restoreFocus={()=>reviewTrigger.current}/>}
  </AdminSectionCard>;
}
