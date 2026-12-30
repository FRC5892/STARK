import { Flex, Link, Text } from '@radix-ui/themes';
import { googleSheetWorkbookId } from '@stark/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { AdminBadge, AdminButton, AdminCardActions, AdminDetails, AdminError, AdminLoading, AdminPrimaryButton, AdminEvenControlForm, AdminTextField, AdminMenuFlow, AdminPageText, AdminSectionCard, AdminStatusText, AdminTabPage, AdminTimestamp, AdminSubmitActions, AdminWrapText } from './admin-controls.js';
import { AdminDialog, AdminConfirmationDialog, useAdminConfirmation } from './admin-dialog.js';
import { AdminHistoryMenu, HistoryPagination, AdminHistoryContent, AdminHistoryList, useAdminHistoryPage, type HistoryPage } from './admin-audit.js';
import { adminJson, adminFailure } from './admin-api.js';
import { downloadAdminCsv } from './admin-csv-download.js';
import { RosterCsvTransfer } from './student-roster-csv.js';
import { useAdminFilter } from './admin-filters.js';
import { defaultRange, validDate, validStoredRange, ReportDateField, type ReportRange } from './admin-date.js';
import { studentsResource } from './data-provider.js';
import {AudienceReview,LiveSyncCard,SpreadsheetLink,type LiveSyncStatus,type SyncSeason} from './live-sync.js';
import { displayDayRange } from './admin-format.js';
import { canLeaveDraft } from '../../../packages/shared/src/browser-update.js';

type SyncDraft=SyncSeason;
type SampleStatus={rosterTitle:string;dailyTitle:string;state:'idle'|'running'|'succeeded'|'failed'|'unconfirmed';lastSuccessfulAt:string|null;error:string|null};
type Configuration={draft:SyncDraft|null;publicationAvailable:boolean;serviceAccountEmail:string|null;sample?:SampleStatus|null;live?:LiveSyncStatus|null};
type DraftInput=Omit<SyncDraft,'revision'|'seasonId'>;
const base='/api/v1/admin/sync';
const syncKey=['sheetSyncConfiguration'] as const;
const blank:DraftInput={workbookUrl:'',seasonLabel:'',from:'',to:''};
const errorMessages={invalid_input:'Check the Google Sheet link, season name and dates',stale_configuration:'The configuration changed. Close and reload before editing again',season_exists:'This workbook already has that season',forbidden:'You no longer have access to Sync',sample_recovery_required:'Confirm the previous sample sync before editing',sync_in_progress:'A sync is already running',test_rate_limited:'Too many attempts. Try again in a minute'};
const accessMessages:Record<string,string>={write_access_verified:'Read and write access confirmed. Temporary test tab removed',write_access_denied:'Share the spreadsheet with the service account as an Editor',write_test_incomplete:'Could not confirm the test or cleanup. Check for a hidden STARK connection test tab before trying again',read_access_verified:'Workbook access confirmed. No cells were read or changed',credentials_missing:'The Google service account is not set up. Follow the setup instructions in Edit',credentials_invalid:'Google could not authenticate the service account. Check the server credential',access_denied:'Check that the Sheets API is enabled and the workbook is shared with the service account',google_unavailable:'Could not reach Google Sheets. Try again'};
const sampleErrors:Record<string,string>={credentials_missing:accessMessages.credentials_missing!,credentials_invalid:accessMessages.credentials_invalid!,access_denied:accessMessages.access_denied!,google_unavailable:accessMessages.google_unavailable!,target_conflict:'Sample tabs conflict with existing content or protection. Check the spreadsheet before retrying',write_unconfirmed:'Could not confirm the previous sample. Select Sync to check its result without writing again',owner_verification_unavailable:'Could not verify the workbook owner. Check that Google Drive API is enabled',snapshot_too_large:'Sample exceeds the permitted size',invalid_snapshot:'Could not prepare the sample',invalid_target:'Could not prepare the sample tabs'};
const verificationDetails:Record<string,string>={
  write_unconfirmed_response:'Google did not return the expected workbook details',
  write_unconfirmed_tabs:'The two sample tabs could not be matched',
  write_unconfirmed_metadata:'The sample tab ownership details could not be confirmed',
  write_unconfirmed_marker:'The sample sync record could not be matched',
  write_unconfirmed_protection:'The sample tabs’ protection could not be confirmed',
  write_unconfirmed_editors:'The sample tabs have unexpected permitted editors',
  write_unconfirmed_report:'The sample report or season lookup could not be confirmed',
  write_unconfirmed_owner:'Could not verify the workbook owner. Check that Google Drive API is enabled',
};

function GoogleConfiguration(){
  const queryClient=useQueryClient();
  const config=useQuery({queryKey:syncKey,queryFn:({signal})=>adminJson<Configuration>(base+'/configuration',{signal}),retry:false,gcTime:0,refetchInterval:query=>query.state.data?.sample?.state==='running'||query.state.data?.live?.state==='running'?3000:query.state.data?.live?.enabled?15000:false});
  const [editing,setEditing]=useState(false);
  const [review,setReview]=useState<(SyncDraft&{seasonId:string})|null>(null);
  const activateTrigger=useRef<HTMLButtonElement>(null);
  const [copyNotice,setCopyNotice]=useState('');
  const [checking,setChecking]=useState(false);
  const [syncing,setSyncing]=useState(false);
  const [syncError,setSyncError]=useState('');
  const {confirmation,requestConfirmation,clearConfirmation}=useAdminConfirmation();
  const [accessResult,setAccessResult]=useState<{result:string;revision:number}|null>(null);
  const [draftAccess,setDraftAccess]=useState<{result:string;workbookId:string}|null>(null);
  const [draft,setDraft]=useState<DraftInput>(blank);
  const [baseline,setBaseline]=useState<DraftInput>(blank);
  const [revision,setRevision]=useState<number|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const trigger=useRef<HTMLButtonElement>(null);
  const current=config.data?.draft;
  const serviceAccountEmail=config.data?.serviceAccountEmail;
  const live=config.data?.live;
  const liveAvailable=config.data?.publicationAvailable===true;
  async function liveChanged(){await queryClient.invalidateQueries({queryKey:syncKey});await queryClient.invalidateQueries({queryKey:['dataTransferHistory']});}
  const dirty=JSON.stringify(draft)!==JSON.stringify(baseline);
  const sample=config.data?.sample;
  const sampleBusy=syncing||sample?.state==='running';
  const sampleUnconfirmed=sample?.state==='unconfirmed';
  const draftWorkbookId=googleSheetWorkbookId(draft.workbookUrl.trim());
  const canTest=!!draftWorkbookId&&revision===(current?.revision??null)&&!busy&&!checking&&!config.isError&&!sampleBusy&&!sampleUnconfirmed;
  const formBusy=busy||checking;
  const draftResult=draftAccess?.workbookId===draftWorkbookId?draftAccess.result:null;
  async function syncSample(){
    if(!current||!sample||sampleBusy)return;
    setSyncing(true);setSyncError('');setAccessResult(null);
    try{
      const response=await adminJson<{result:string;revision:number;sample:SampleStatus}>(base+'/sample-sync',{method:'POST',body:{expectedRevision:current.revision,confirmSample:true,checkOnly:sampleUnconfirmed}});
      if(response.revision===current.revision)queryClient.setQueryData<Configuration>(syncKey,old=>old?.draft?.revision===response.revision?{...old,sample:response.sample}:old);
    }catch(cause){setSyncError(adminFailure(cause,errorMessages,'Could not confirm the sync. Reload to check its status'));}
    finally{setSyncing(false);await queryClient.invalidateQueries({queryKey:syncKey});await queryClient.invalidateQueries({queryKey:['dataTransferHistory']});}
  }
  async function checkConnection(){
    if(!canTest||!draftWorkbookId)return;
    const workbookId=draftWorkbookId;
    // The test never saves a configuration. Keep its feedback bound to the
    // exact workbook, not to the season details or any previously saved link.
    const finish=(result:string)=>{
      setDraftAccess({workbookId,result});
      if(current&&googleSheetWorkbookId(current.workbookUrl)===workbookId)
        setAccessResult({revision:current.revision,result});
    };
    setChecking(true);setDraftAccess(null);
    try{
      const result=await adminJson<{result:string;revision:number|null}>(base+'/test-connection',{method:'POST',body:{workbookUrl:draft.workbookUrl.trim(),expectedRevision:revision,testWrite:true}});
      finish(result.revision===revision&&Object.hasOwn(accessMessages,result.result)?result.result:'Could not confirm the connection. Try again');
    }catch(cause){
      finish(adminFailure(cause,{invalid_input:'Check the Google Sheet link',stale_configuration:'The configuration changed. Close and reload before trying again',test_rate_limited:'Too many attempts. Try again in a minute',forbidden:'You no longer have access to Sync'},'Could not test the connection. Try again'));
    }finally{setChecking(false);}
  }
  const access=accessResult?.revision===current?.revision?accessResult:null;
  const verified=access?.result==='write_access_verified'||access?.result==='read_access_verified';
  function open(){
    if(!config.data||checking||sampleBusy||sampleUnconfirmed||!canLeaveDraft())return;
    const value=current?{workbookUrl:current.workbookUrl,seasonLabel:current.seasonLabel,from:current.from,to:current.to}:live?{...blank,workbookUrl:live.workbookUrl}:blank;
    setBaseline(value);setDraft(value);setRevision(current?.revision??null);setError('');setCopyNotice('');
    const workbookId=googleSheetWorkbookId(value.workbookUrl);
    setDraftAccess(access&&workbookId?{workbookId,result:access.result}:null);setEditing(true);
  }
  async function copyEmail(){
    if(!serviceAccountEmail)return;
    try{await navigator.clipboard.writeText(serviceAccountEmail);setCopyNotice('Email copied');}
    catch{setCopyNotice('Select and copy the email above');}
  }
  function close(){
    if(!formBusy&&canLeaveDraft()){setEditing(false);setError('');setDraftAccess(null);}
  }
  async function save(event:FormEvent){
    event.preventDefault();
    if(formBusy||!dirty)return;
    if(!validDate(draft.from)||!validDate(draft.to)||draft.from>draft.to){setError('Enter a valid season date range');return;}
    setBusy(true);setError('');
    try{
      const result=await adminJson<Configuration>(base+'/configuration',{method:'PUT',body:{...draft,expectedRevision:revision}});
      queryClient.setQueryData(syncKey,result);
      const saved=result.draft;
      setAccessResult(saved&&draftAccess&&googleSheetWorkbookId(saved.workbookUrl)===draftAccess.workbookId?{result:draftAccess.result,revision:saved.revision}:null);setSyncError('');
      setDraftAccess(null);
      await queryClient.invalidateQueries({queryKey:['dataTransferHistory']});
      setEditing(false);
    }catch(cause){setError(adminFailure(cause,errorMessages,'Could not confirm the configuration. Reload before trying again'));}
    finally{setBusy(false);}
  }
  return <>{live&&<LiveSyncCard live={live} serviceAccountEmail={serviceAccountEmail??null} onChanged={liveChanged}/>}<AdminSectionCard label={live?'Next season setup':'Google Sheets setup'} title={live?'Next season setup':'Google Sheets'}
    status={<AdminBadge color={sampleBusy?'gray':sampleUnconfirmed?'orange':sample?.state==='failed'?'red':verified||sample?.state==='succeeded'?'green':'gray'}>{sampleBusy?'Syncing sample':sampleUnconfirmed?'Check sample sync':sample?.state==='failed'?'Sample failed':access?.result==='write_access_verified'?'Read and write access verified':verified?'Read access verified':sample?.state==='succeeded'?'Sample synced':live?'Not configured':'Not connected'}</AdminBadge>}
    description={live?'Prepare the next season in the same spreadsheet':'Publish the roster and daily hours to an approved Google Sheet'}>
    {config.isPending?<AdminLoading>Loading configuration…</AdminLoading>:config.isError?<AdminError>Could not load sync configuration. Try reloading the app</AdminError>:current?
      <AdminDetails size="2" orientation={{initial:'vertical',sm:'horizontal'}} fields={[
        ['Spreadsheet',<SpreadsheetLink url={current.workbookUrl}/>],
        ['Season',current.seasonLabel],
        ['Dates',displayDayRange(current.from,current.to)],
        ['Last sample sync',sample?.lastSuccessfulAt?<AdminTimestamp value={sample.lastSuccessfulAt}/>:'Never'],
      ]}/>:<Text size="2" color="gray">{live?'No next season configured. Select Edit to prepare it':'No configuration saved. Select Edit for setup instructions'}</Text>}
    {(!live||current)&&<Text size="2" color="gray">{live?'Changes here do not affect the active season':'Sample data only. Real student sync is off'}</Text>}
    {sample?.state==='succeeded'&&<AdminStatusText color="green">Sample data synced</AdminStatusText>}
    {sampleBusy&&<AdminStatusText color="gray">Sample sync in progress…</AdminStatusText>}
    {sample?.error&&!sampleBusy&&<AdminStatusText color="red">{sampleErrors[sample.error]??(verificationDetails[sample.error]?verificationDetails[sample.error]+'. Select Sync to check again without writing':'Sample sync failed. Try again')}</AdminStatusText>}
    {syncError&&<AdminError>{syncError}</AdminError>}
    {!editing&&access&&<AdminStatusText color={verified?'green':'red'}>{accessMessages[access.result]??access.result}</AdminStatusText>}
    <AdminCardActions>
      <AdminButton size="3" ref={trigger} disabled={!config.data||config.isError||checking||sampleBusy||sampleUnconfirmed} onClick={open}>Edit</AdminButton>
      {liveAvailable&&current?.seasonId&&<AdminButton size="3" ref={activateTrigger} disabled={!serviceAccountEmail||checking||sampleBusy||sampleUnconfirmed||live?.state==='running'||live?.state==='unconfirmed'} onClick={()=>{if(canLeaveDraft()&&current.seasonId)setReview({...current,seasonId:current.seasonId});}}>{live?'Activate next season':'Activate sync'}</AdminButton>}
      {(!live||current)&&<AdminPrimaryButton size="3" disabled={!current||!sample||!serviceAccountEmail||config.isError||checking||sampleBusy}
        onClick={()=>requestConfirmation({title:sampleUnconfirmed?'Check sample sync':'Sync sample data',
          description:sampleUnconfirmed?'Check whether the previous sample completed. No cells will be written':
            `Sample sync is manual. Automatic daily sync is only for an activated season. Write 3 sample students and 2 daily totals to protected tabs in the saved disposable spreadsheet, and reuse the editable Sample Hours report and protected season lookup: ${sample?.rosterTitle} and ${sample?.dailyTitle}. No real student data or unrelated tabs will be changed`,
          action:'Sync',onConfirm:()=>{void syncSample();}})}>{sampleBusy?'Syncing…':live?'Sync sample':'Sync'}</AdminPrimaryButton>}
    </AdminCardActions>
    {review&&<AudienceReview selection={{kind:'draft',season:review,previous:live}} serviceAccountEmail={serviceAccountEmail??null} onChanged={liveChanged} onDismiss={()=>setReview(null)} restoreFocus={()=>activateTrigger.current}/>}
    {editing&&<AdminDialog id="sync-configuration-dialog" title="Google Sheets configuration" formLayout keyboardSafe onDismiss={close} restoreFocus={()=>trigger.current}>
      <Flex direction="column" gap="2" mb="5" role="region" aria-label="Spreadsheet setup instructions">
        <Text size="2">1. Use a school-approved Google Sheet with General access set to Restricted</Text>
        <Text size="2">2. In Share, add STARK as Editor</Text>
        {serviceAccountEmail?<><AdminWrapText size="2" weight="medium">{serviceAccountEmail}</AdminWrapText>
          <Flex align="center" justify="end" gap="2" wrap="wrap">{copyNotice&&<AdminStatusText>{copyNotice}</AdminStatusText>}<AdminButton onClick={()=>void copyEmail()}>Copy email</AdminButton></Flex></>:<Text size="2" color="gray">The Google service account is not set up yet. Follow the <Link href="https://github.com/FRC5892/STARK/blob/main/docs/DEPLOYMENT.md#google-sheets-connection-test" target="_blank" rel="noopener noreferrer">server setup instructions</Link> before testing the connection</Text>}
        <Text size="2">3. Paste the link and select Test connection. Enter the season name and dates, then Save</Text>
        <Text size="2" color="gray">For testing, use a disposable spreadsheet with no student data</Text>
      </Flex>
      <AdminEvenControlForm onSubmit={save} data-reload-busy={formBusy} data-reload-dirty={dirty||!!confirmation}
        beforeActions={error&&<AdminError>{error}</AdminError>}
        actions={<AdminSubmitActions cancelDisabled={formBusy} onCancel={close} submitDisabled={formBusy||!dirty}>{busy?'Saving…':'Save'}</AdminSubmitActions>}>
        <AdminTextField label="Spreadsheet link" type="url" placeholder="https://docs.google.com/spreadsheets/…" required value={draft.workbookUrl} maxLength={2048} disabled={formBusy||!!live} onChange={event=>{setError('');setDraft({...draft,workbookUrl:event.target.value});}}
          trailingAction={<AdminButton disabled={!canTest} onClick={()=>requestConfirmation({title:'Test Google Sheets connection',description:'Create a temporary hidden tab in the entered spreadsheet, write and verify a sample cell, then remove the tab. No student data or existing tabs will be changed',action:'Test connection',onConfirm:()=>{void checkConnection();}})}>{checking?'Testing…':'Test connection'}</AdminButton>}
          feedback={checking?<AdminStatusText>Testing connection…</AdminStatusText>:draftResult?<AdminStatusText color={draftResult==='write_access_verified'||draftResult==='read_access_verified'?'green':'red'}>{accessMessages[draftResult]??draftResult}</AdminStatusText>:null}/>
        <AdminTextField label="Season name" placeholder="2027" required maxLength={60} disabled={formBusy} value={draft.seasonLabel} onChange={event=>{setError('');setDraft({...draft,seasonLabel:event.target.value});}}/>
        <ReportDateField label="Season start" disabled={formBusy} value={draft.from} onChange={event=>{setError('');setDraft({...draft,from:event.target.value});}}/>
        <ReportDateField label="Season end" disabled={formBusy} value={draft.to} onChange={event=>{setError('');setDraft({...draft,to:event.target.value});}}/>
      </AdminEvenControlForm>
    </AdminDialog>}
    {confirmation&&<AdminConfirmationDialog id="sync-test-confirmation" confirmation={confirmation} onDismiss={clearConfirmation}/>}
  </AdminSectionCard></>;
}

function HoursCsvTransfer({accountId}:{accountId:string}){
  const [reportRange]=useAdminFilter(accountId,'hours.range',defaultRange,validStoredRange);
  const [range,setRange]=useAdminFilter(accountId,'sync.hours.range',()=>reportRange,validStoredRange);
  const [draft,setDraft]=useState<ReportRange>(range);
  const [open,setOpen]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const trigger=useRef<HTMLButtonElement>(null);
  function close(){if(!busy){setOpen(false);setError('');}}
  async function download(event:FormEvent){
    event.preventDefault();if(busy)return;
    if(!validDate(draft.from)||!validDate(draft.to)||draft.from>draft.to){setError('Enter a valid From and To date range');return;}
    setBusy(true);setError('');
    try{
      await downloadAdminCsv('/api/v1/admin/attendance/reports/export?'+new URLSearchParams(draft),`stark-hours-${draft.from}-to-${draft.to}.csv`);
      setRange(draft);setOpen(false);
    }catch{setError('Could not export attendance hours. Try again');}
    finally{setBusy(false);}
  }
  return <>
    <AdminCardActions><AdminButton size="3" ref={trigger} onClick={()=>{if(canLeaveDraft()){setDraft(range);setError('');setOpen(true);}}}>Export CSV</AdminButton></AdminCardActions>
    {open&&<AdminDialog id="hours-export-dialog" title="Export attendance hours" formLayout onDismiss={close} restoreFocus={()=>trigger.current}>
      <AdminEvenControlForm onSubmit={download} data-reload-busy={busy} data-reload-dirty={draft.from!==range.from||draft.to!==range.to} beforeActions={error&&<AdminError>{error}</AdminError>}
        actions={<AdminSubmitActions cancelDisabled={busy} onCancel={close} submitDisabled={busy}>{busy?'Exporting…':'Export CSV'}</AdminSubmitActions>}>
        <ReportDateField label="From" disabled={busy} value={draft.from} onChange={event=>{setError('');setDraft({...draft,from:event.target.value});}}/>
        <ReportDateField label="To" disabled={busy} value={draft.to} onChange={event=>{setError('');setDraft({...draft,to:event.target.value});}}/>
      </AdminEvenControlForm>
    </AdminDialog>}
  </>;
}

type TransferHistoryEntry={id:string;actor:string;action:string;occurredAt:string;rowCount:number|null;from:string|null;to:string|null};
const labels:Record<string,string>={ROSTER_CSV_EXPORT:'Roster exported',ROSTER_CSV_PREVIEW:'Roster import previewed',ROSTER_CSV_IMPORT:'Roster imported',HOURS_CSV_EXPORT:'Hours exported',SHEETS_DRAFT_SAVED:'Google Sheets configuration saved',SHEETS_SAMPLE_SUCCEEDED:'Sample sync completed',SHEETS_SAMPLE_FAILED:'Sample sync not confirmed',SHEETS_SAMPLE_STARTED:'Sample sync started',SHEETS_ACTIVATED:'Student sync activated',SHEETS_PAUSED:'Student sync paused',SHEETS_RESUMED:'Spreadsheet access approved',SHEETS_LIVE_STARTED:'Student sync started',SHEETS_LIVE_SUCCEEDED:'Student sync completed',SHEETS_LIVE_FAILED:'Student sync not confirmed'};
function SyncHistory(){
  const {history,page,setPage}=useAdminHistoryPage(['dataTransferHistory'],
    (page,signal)=>adminJson<HistoryPage<TransferHistoryEntry>>(base+'/history?page='+page,{signal}),true);
  return <><Flex direction="column" gap="3" role="region" aria-label="Data transfers">
    <AdminHistoryContent history={history} subject="transfer" loading="Loading history…" empty="No transfers yet" error="Could not load transfer history. Try reopening the dialog" retry={false}>
      {entries=><AdminHistoryList entries={entries} label="Transfer history" renderEntry={entry=><AdminDetails size="2" orientation="vertical" fields={[
          ['Action',labels[entry.action]??'Data transfer'],
          ['Performed by',entry.actor],
          ['Date',<AdminTimestamp value={entry.occurredAt}/>],
          entry.rowCount!==null&&['Records',entry.rowCount],
          !!entry.from&&!!entry.to&&['Dates',displayDayRange(entry.from,entry.to)],
        ]}/>}/>}
    </AdminHistoryContent>
  </Flex><HistoryPagination page={page} busy={history.isFetching} hasNext={!!history.data?.hasMore} onPage={setPage}/></>;
}

export function SyncManagement({accountId}:{accountId:string}){
  const queryClient=useQueryClient();
  return <AdminTabPage title="Sync" aria-label="Sync management">
    <AdminMenuFlow label="Sync actions" menu={<AdminHistoryMenu label="Sync actions menu" title="Transfer history"><SyncHistory/></AdminHistoryMenu>}>
      <AdminPageText>Manage bulk data transfers and the Google Sheets connection</AdminPageText>
    </AdminMenuFlow>
    <GoogleConfiguration/>
    <AdminSectionCard label="Student roster CSV" title="Student roster" description="Import new students or download the roster as a CSV file">
      <RosterCsvTransfer onImported={()=>{void queryClient.invalidateQueries({queryKey:[studentsResource]});void queryClient.invalidateQueries({queryKey:['dataTransferHistory']});}}/>
    </AdminSectionCard>
    <AdminSectionCard label="Attendance hours CSV" title="Attendance hours" description="Export hours for all students in the selected date range">
      <HoursCsvTransfer accountId={accountId}/>
    </AdminSectionCard>
  </AdminTabPage>;
}
