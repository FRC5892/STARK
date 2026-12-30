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
  audience_unverified:'Could not check spreadsheet access. See the setup guide and check sharing settings.',
  audience_mismatch:'Spreadsheet access has changed or includes unsupported sharing. Share directly with approved people, not groups.',
  audience_not_approved:'Review and approve spreadsheet access first',
  stale_configuration:'Settings changed. Reload and try again.',
  sync_in_progress:'Sync is running or needs to be checked',
  confirm_final_season:'Sync the previous season and confirm its final totals. The next season must start after it ends.',
  workbook_change_requires_archive:'Use the same spreadsheet for the next season',
  forbidden:'You no longer have access to Sync',
  test_rate_limited:'Too many attempts. Try again in a minute.',
  google_unavailable:'Could not reach Google Sheets. Try again.',
  owner_verification_unavailable:'Could not check who owns the spreadsheet',
  access_denied:'Check the spreadsheet sharing settings',
  credentials_missing:'STARK’s Google connection is not set up',
  credentials_invalid:'STARK could not sign in to Google. See the setup guide.',
  target_conflict:'Existing tabs or their edit permissions prevent sync',
  snapshot_too_large:'Too much season data to sync',
  invalid_snapshot:'Could not prepare the roster and hours',
  invalid_target:'Could not prepare the spreadsheet tabs',
  recovery_required:'Could not confirm the previous sync. Check the spreadsheet before retrying.',
};
const liveError=(cause:unknown)=>adminFailure(cause,errors,'Could not complete the request. Reload to check its status.');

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
      <Text size="2">STARK syncs to this spreadsheet each day after 1:15 AM Central. Activation does not send data immediately. Select Sync after activating to send it now.</Text>
      <Text size="2">Shares student IDs, names, preferred names, graduation years, active status and daily hours for this season. Includes active students and inactive students who attended. No individual check-in or checkout times or detailed logs are shared.</Text>
      <Text size="2">STARK updates the read-only roster, daily hours and season tabs. Use Hours report to choose dates. Edits in Sheets never change STARK records. Sync leaves other staff tabs and formulas unchanged.</Text>
      <Text size="2">Pause stops updates but keeps existing spreadsheet data. Review access before resuming.</Text>
    </Flex>}
    {kind==='active'&&<Text size="2">This spreadsheet will receive student IDs, roster and daily hours</Text>}
    <Text size="2">Use only a school-approved spreadsheet, never a personal or test sheet. Everyone with access can see current and archived student records. STARK checks access each time and stops sync if it changes.</Text>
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
      {rollover&&<Text size="2">Previous season tabs stay in this spreadsheet but stop updating. Sync and confirm the final totals first.</Text>}
      <AdminCheckbox label="The school has approved this spreadsheet and everyone listed may see current and archived student records" checked={approved} disabled={saving} onCheckedChange={setApproved}/>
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
    description={live.enabled?"Sync student roster and daily hours automatically each day":"Updates are paused. Resume to start syncing again."}>
    <AdminDetails size="2" orientation={{initial:'vertical',sm:'horizontal'}} fields={[
      ['Spreadsheet',<SpreadsheetLink url={live.workbookUrl}/>],
      ['Season',live.seasonLabel],
      ['Dates',displayDayRange(live.from,live.to)],
      ['Last sync',live.lastSuccessfulAt?<AdminTimestamp value={live.lastSuccessfulAt}/>:'Never'],
    ]}/>
    {uncertain&&!running&&<AdminStatusText color="orange">Could not confirm the previous sync. Select Sync to check its result without writing again.</AdminStatusText>}
    {failed&&!running&&!uncertain&&<AdminStatusText color="red">{errors[live.error??'']??'Sync failed. Check the spreadsheet and try again'}</AdminStatusText>}
    {overdue&&!running&&!uncertain&&!failed&&<AdminStatusText color="orange">Daily sync is overdue. Select Sync and see the setup guide.</AdminStatusText>}
    {live.state==='succeeded'&&live.enabled&&!running&&!overdue&&<AdminStatusText color="green">Student data synced</AdminStatusText>}
    {error&&<AdminError>{error}</AdminError>}
    <AdminCardActions>
      <AdminButton size="3" ref={reviewTrigger} disabled={!serviceAccountEmail||running||uncertain} onClick={()=>{if(canLeaveDraft())setReview({kind:'active',season:live});}}>{live.enabled?'Review access':'Resume'}</AdminButton>
      {live.enabled&&<AdminButton size="3" disabled={running||uncertain} onClick={()=>requestConfirmation({title:'Pause Google Sheets sync',description:'Stop future updates. Existing data stays in the spreadsheet.',action:'Pause',onConfirm:()=>void action('pause')})}>Pause</AdminButton>}
      <AdminPrimaryButton size="3" disabled={!live.enabled||!serviceAccountEmail||running} onClick={()=>requestConfirmation({title:uncertain?'Check sync':'Sync student data',description:uncertain?'Check the previous result without writing again':'STARK syncs automatically each day after 1:15 AM Central. Select Sync to update the read-only roster and daily hours now.',action:'Sync',onConfirm:()=>void action('sync')})}>{running?'Syncing…':'Sync'}</AdminPrimaryButton>
    </AdminCardActions>
    {confirmation&&<AdminConfirmationDialog id="live-sync-confirmation" confirmation={confirmation} onDismiss={clearConfirmation}/>}
    {review&&<AudienceReview selection={review} serviceAccountEmail={serviceAccountEmail} onDismiss={()=>setReview(null)} onChanged={onChanged} restoreFocus={()=>reviewTrigger.current}/>}
  </AdminSectionCard>;
}
