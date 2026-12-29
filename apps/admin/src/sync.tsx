import { Badge, Card, DataList, Flex, Heading, Link, Text } from '@radix-ui/themes';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { AdminButton, AdminError, AdminLoading, AdminPrimaryButton, AdminEvenControlForm, AdminTextField, AdminMenuFlow, AdminPageText, AdminTimestamp, AdminSubmitActions } from './admin-controls.js';
import { AdminDialog, AdminConfirmationDialog, useAdminConfirmation } from './admin-dialog.js';
import { AdminHistoryMenu, HistoryPagination, AdminHistoryContent, AdminHistoryList, useAdminHistoryPage, type HistoryPage } from './admin-audit.js';
import { adminJson, adminFailure } from './admin-api.js';
import { downloadAdminCsv } from './admin-csv-download.js';
import { RosterCsvTransfer } from './student-roster-csv.js';
import { useAdminFilter } from './admin-filters.js';
import { defaultRange, validDate, validStoredRange, ReportDateField, type ReportRange } from './admin-date.js';
import { studentsResource } from './data-provider.js';
import {AudienceReview,LiveSyncCard,type LiveSyncStatus,type SyncSeason} from './live-sync.js';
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
const formatDay=(day:string)=>new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'short',day:'numeric',year:'numeric'}).format(new Date(day+'T00:00:00Z'));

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
    if(!current||checking)return;
    setChecking(true);setAccessResult(null);
    try{
      const result=await adminJson<{result:string;revision:number}>(base+'/test-connection',{method:'POST',body:{expectedRevision:current.revision,testWrite:true}});
      setAccessResult({revision:result.revision,result:Object.hasOwn(accessMessages,result.result)?result.result:'google_unavailable'});
    }catch(cause){
      setAccessResult({revision:current.revision,result:adminFailure(cause,{stale_configuration:'The configuration changed. Reload and try again',test_rate_limited:'Too many attempts. Try again in a minute',forbidden:'You no longer have access to Sync'},'Could not test the connection. Try again')});
    }finally{setChecking(false);}
  }
  const access=accessResult?.revision===current?.revision?accessResult:null;
  const verified=access?.result==='write_access_verified'||access?.result==='read_access_verified';
  function open(){
    if(!config.data||checking||sampleBusy||sampleUnconfirmed||!canLeaveDraft())return;
    const value=current?{workbookUrl:current.workbookUrl,seasonLabel:current.seasonLabel,from:current.from,to:current.to}:live?{...blank,workbookUrl:live.workbookUrl}:blank;
    setBaseline(value);setDraft(value);setRevision(current?.revision??null);setError('');setCopyNotice('');setEditing(true);
  }
  async function copyEmail(){
    if(!serviceAccountEmail)return;
    try{await navigator.clipboard.writeText(serviceAccountEmail);setCopyNotice('Email copied');}
    catch{setCopyNotice('Select and copy the email above');}
  }
  function close(){
    if(!busy&&canLeaveDraft()){setEditing(false);setError('');}
  }
  async function save(event:FormEvent){
    event.preventDefault();
    if(busy||!dirty)return;
    if(!validDate(draft.from)||!validDate(draft.to)||draft.from>draft.to){setError('Enter a valid season date range');return;}
    setBusy(true);setError('');
    try{
      const result=await adminJson<Configuration>(base+'/configuration',{method:'PUT',body:{...draft,expectedRevision:revision}});
      queryClient.setQueryData(syncKey,result);
      setAccessResult(null);setSyncError('');
      await queryClient.invalidateQueries({queryKey:['dataTransferHistory']});
      setEditing(false);
    }catch(cause){setError(adminFailure(cause,errorMessages,'Could not confirm the configuration. Reload before trying again'));}
    finally{setBusy(false);}
  }
  return <>{live&&<LiveSyncCard live={live} serviceAccountEmail={serviceAccountEmail??null} onChanged={liveChanged}/>}<Card size="2" variant="surface" role="region" aria-label={live?'Next season setup':'Google Sheets setup'}><Flex direction="column" gap="3">
    <Flex align="center" justify="between" gap="2" wrap="wrap">
      <Heading as="h3" size="3">{live?'Next season setup':'Google Sheets'}</Heading><Badge color={sampleBusy?'gray':sampleUnconfirmed?'orange':sample?.state==='failed'?'red':verified||sample?.state==='succeeded'?'green':'gray'} radius="full">{sampleBusy?'Syncing sample':sampleUnconfirmed?'Check sample sync':sample?.state==='failed'?'Sample failed':access?.result==='write_access_verified'?'Read and write access verified':verified?'Read access verified':sample?.state==='succeeded'?'Sample synced':live?'Not configured':'Not connected'}</Badge>
    </Flex>
    <Text size="2">{live?'Prepare the next season in the same spreadsheet':'Publish the roster and daily hours to an approved Google Sheet'}</Text>
    {config.isPending?<AdminLoading>Loading configuration…</AdminLoading>:config.isError?<AdminError>Could not load sync configuration. Try reloading the app</AdminError>:current?
      <DataList.Root size="2" orientation={{initial:"vertical",sm:"horizontal"}}>
        <DataList.Item><DataList.Label>Spreadsheet</DataList.Label><DataList.Value><Text style={{overflowWrap:'anywhere'}}><Link href={current.workbookUrl} target="_blank" rel="noopener noreferrer">{current.workbookUrl}</Link></Text></DataList.Value></DataList.Item>
        <DataList.Item><DataList.Label>Season</DataList.Label><DataList.Value>{current.seasonLabel}</DataList.Value></DataList.Item>
        <DataList.Item><DataList.Label>Dates</DataList.Label><DataList.Value>{formatDay(current.from)} – {formatDay(current.to)}</DataList.Value></DataList.Item>
        <DataList.Item><DataList.Label>Last sample sync</DataList.Label><DataList.Value>{sample?.lastSuccessfulAt?<AdminTimestamp value={sample.lastSuccessfulAt}/>: 'Never'}</DataList.Value></DataList.Item>
      </DataList.Root>:<Text size="2" color="gray">{live?'No next season configured. Select Edit to prepare it':'No configuration saved. Select Edit for setup instructions'}</Text>}
    {(!live||current)&&<Text size="2" color="gray">{live?'Changes here do not affect the active season':'Sample data only. Real student sync is off'}</Text>}
    {sample?.state==='succeeded'&&<Text size="2" color="green" role="status">Sample data synced</Text>}
    {sampleBusy&&<Text size="2" color="gray" role="status">Sample sync in progress…</Text>}
    {sample?.error&&!sampleBusy&&<Text size="2" color="red" role="status">{sampleErrors[sample.error]??(verificationDetails[sample.error]?verificationDetails[sample.error]+'. Select Sync to check again without writing':'Sample sync failed. Try again')}</Text>}
    {syncError&&<AdminError>{syncError}</AdminError>}
    {access&&<Text size="2" color={verified?'green':'red'} role="status">{accessMessages[access.result]??access.result}</Text>}
    <Flex justify="end" gap="2" wrap="wrap">
      <AdminButton size="3" ref={trigger} disabled={!config.data||config.isError||checking||sampleBusy||sampleUnconfirmed} onClick={open}>Edit</AdminButton>
      {(!live||current)&&<><AdminButton size="3" disabled={!current||config.isError||checking||sampleBusy} onClick={()=>requestConfirmation({title:'Test Google Sheets connection',description:'Create a temporary hidden tab in the saved spreadsheet, write and verify a sample cell, then remove the tab. No student data or existing tabs will be changed',action:'Test connection',onConfirm:()=>{void checkConnection();}})}>{checking?'Testing…':'Test connection'}</AdminButton>
      <AdminPrimaryButton size="3" disabled={!current||!sample||!serviceAccountEmail||config.isError||checking||sampleBusy}
        onClick={()=>requestConfirmation({title:sampleUnconfirmed?'Check sample sync':'Sync sample data',
          description:sampleUnconfirmed?'Check whether the previous sample completed. No cells will be written':
            `Write 3 sample students and 2 daily totals to protected tabs in the saved disposable spreadsheet, and reuse the editable Sample Hours report and protected season lookup: ${sample?.rosterTitle} and ${sample?.dailyTitle}. No real student data or unrelated tabs will be changed`,
          action:'Sync',onConfirm:()=>{void syncSample();}})}>{sampleBusy?'Syncing…':live?'Sync sample':'Sync'}</AdminPrimaryButton></>}
      {liveAvailable&&current?.seasonId&&<AdminButton size="3" ref={activateTrigger} disabled={!serviceAccountEmail||checking||sampleBusy||sampleUnconfirmed||live?.state==='running'||live?.state==='unconfirmed'} onClick={()=>{if(canLeaveDraft()&&current.seasonId)setReview({...current,seasonId:current.seasonId});}}>{live?'Activate next season':'Activate sync'}</AdminButton>}
    </Flex>
    {review&&<AudienceReview selection={{kind:'draft',season:review,previous:live}} serviceAccountEmail={serviceAccountEmail??null} onChanged={liveChanged} onDismiss={()=>setReview(null)} restoreFocus={()=>activateTrigger.current}/>}
    {confirmation&&<AdminConfirmationDialog id="sync-test-confirmation" confirmation={confirmation} onDismiss={clearConfirmation}/>}
    {editing&&<AdminDialog id="sync-configuration-dialog" title="Google Sheets configuration" formLayout keyboardSafe onDismiss={close} restoreFocus={()=>trigger.current}>
      <Flex direction="column" gap="2" mb="5" role="region" aria-label="Spreadsheet setup instructions">
        <Text size="2">1. Use a school-approved Google Sheet with General access set to Restricted</Text>
        <Text size="2">2. In Share, add STARK as Editor</Text>
        {serviceAccountEmail?<><Text size="2" weight="medium" style={{overflowWrap:'anywhere',userSelect:'text'}}>{serviceAccountEmail}</Text>
          <Flex align="center" justify="end" gap="2" wrap="wrap">{copyNotice&&<Text size="2" role="status">{copyNotice}</Text>}<AdminButton onClick={()=>void copyEmail()}>Copy email</AdminButton></Flex></>:<Text size="2" color="gray">The Google service account is not set up yet. Follow the <Link href="https://github.com/FRC5892/STARK/blob/main/docs/DEPLOYMENT.md#google-sheets-connection-test" target="_blank" rel="noopener noreferrer">server setup instructions</Link> before testing the connection</Text>}
        <Text size="2">3. Paste the link and enter the season name and dates. Save, then Test connection</Text>
        <Text size="2" color="gray">For testing, use a disposable spreadsheet with no student data</Text>
      </Flex>
      <AdminEvenControlForm onSubmit={save} data-reload-busy={busy} data-reload-dirty={dirty}
        beforeActions={error&&<AdminError>{error}</AdminError>}
        actions={<AdminSubmitActions cancelDisabled={busy} onCancel={close} submitDisabled={busy||!dirty}>{busy?'Saving…':'Save'}</AdminSubmitActions>}>
        <AdminTextField label="Spreadsheet link" type="url" placeholder="https://docs.google.com/spreadsheets/…" required value={draft.workbookUrl} maxLength={2048} disabled={busy||!!live} onChange={event=>{setError('');setDraft({...draft,workbookUrl:event.target.value});}}/>
        <AdminTextField label="Season name" placeholder="2027" required maxLength={60} disabled={busy} value={draft.seasonLabel} onChange={event=>{setError('');setDraft({...draft,seasonLabel:event.target.value});}}/>
        <ReportDateField label="Season start" disabled={busy} value={draft.from} onChange={event=>{setError('');setDraft({...draft,from:event.target.value});}}/>
        <ReportDateField label="Season end" disabled={busy} value={draft.to} onChange={event=>{setError('');setDraft({...draft,to:event.target.value});}}/>
      </AdminEvenControlForm>
    </AdminDialog>}
  </Flex></Card></>;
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
  return <Flex direction="column" gap="3">
    <Text size="2">Export hours for all students in the selected date range</Text>
    <Flex justify="end"><AdminButton size="3" ref={trigger} onClick={()=>{if(canLeaveDraft()){setDraft(range);setError('');setOpen(true);}}}>Export CSV</AdminButton></Flex>
    {open&&<AdminDialog id="hours-export-dialog" title="Export attendance hours" formLayout onDismiss={close} restoreFocus={()=>trigger.current}>
      <AdminEvenControlForm onSubmit={download} data-reload-busy={busy} data-reload-dirty={draft.from!==range.from||draft.to!==range.to} beforeActions={error&&<AdminError>{error}</AdminError>}
        actions={<AdminSubmitActions cancelDisabled={busy} onCancel={close} submitDisabled={busy}>{busy?'Exporting…':'Export CSV'}</AdminSubmitActions>}>
        <ReportDateField label="From" disabled={busy} value={draft.from} onChange={event=>{setError('');setDraft({...draft,from:event.target.value});}}/>
        <ReportDateField label="To" disabled={busy} value={draft.to} onChange={event=>{setError('');setDraft({...draft,to:event.target.value});}}/>
      </AdminEvenControlForm>
    </AdminDialog>}
  </Flex>;
}

type TransferHistoryEntry={id:string;actor:string;action:string;occurredAt:string;rowCount:number|null;from:string|null;to:string|null};
const labels:Record<string,string>={ROSTER_CSV_EXPORT:'Roster exported',ROSTER_CSV_PREVIEW:'Roster import previewed',ROSTER_CSV_IMPORT:'Roster imported',HOURS_CSV_EXPORT:'Hours exported',SHEETS_DRAFT_SAVED:'Google Sheets configuration saved',SHEETS_SAMPLE_SUCCEEDED:'Sample sync completed',SHEETS_SAMPLE_FAILED:'Sample sync not confirmed',SHEETS_SAMPLE_STARTED:'Sample sync started',SHEETS_ACTIVATED:'Student sync activated',SHEETS_PAUSED:'Student sync paused',SHEETS_RESUMED:'Spreadsheet access approved',SHEETS_LIVE_STARTED:'Student sync started',SHEETS_LIVE_SUCCEEDED:'Student sync completed',SHEETS_LIVE_FAILED:'Student sync not confirmed'};
function SyncHistory(){
  const {history,page,setPage}=useAdminHistoryPage(['dataTransferHistory'],
    (page,signal)=>adminJson<HistoryPage<TransferHistoryEntry>>(base+'/history?page='+page,{signal}),true);
  return <><Flex direction="column" gap="3" role="region" aria-label="Data transfers">
    <AdminHistoryContent history={history} subject="transfer" loading="Loading history…" empty="No transfers yet" error="Could not load transfer history. Try reopening the dialog" retry={false}>
      {entries=><AdminHistoryList entries={entries} label="Transfer history" renderEntry={entry=><DataList.Root size="2" orientation="vertical">
          <DataList.Item><DataList.Label>Action</DataList.Label><DataList.Value>{labels[entry.action]??'Data transfer'}</DataList.Value></DataList.Item>
          <DataList.Item><DataList.Label>Performed by</DataList.Label><DataList.Value>{entry.actor}</DataList.Value></DataList.Item>
          <DataList.Item><DataList.Label>Date</DataList.Label><DataList.Value><AdminTimestamp value={entry.occurredAt}/></DataList.Value></DataList.Item>
          {entry.rowCount!==null&&<DataList.Item><DataList.Label>Records</DataList.Label><DataList.Value>{entry.rowCount}</DataList.Value></DataList.Item>}
          {entry.from&&entry.to&&<DataList.Item><DataList.Label>Dates</DataList.Label><DataList.Value>{formatDay(entry.from)} – {formatDay(entry.to)}</DataList.Value></DataList.Item>}
        </DataList.Root>}/>}
    </AdminHistoryContent>
  </Flex><HistoryPagination page={page} busy={history.isFetching} hasNext={!!history.data?.hasMore} onPage={setPage}/></>;
}

export function SyncManagement({accountId}:{accountId:string}){
  const queryClient=useQueryClient();
  return <Flex asChild direction="column" gap="4"><section aria-label="Sync management">
    <h2 className="admin-section-heading">Sync</h2>
    <AdminMenuFlow label="Sync actions" menu={<AdminHistoryMenu label="Sync actions menu" title="Transfer history"><SyncHistory/></AdminHistoryMenu>}>
      <AdminPageText>Manage bulk data transfers and the Google Sheets connection</AdminPageText>
    </AdminMenuFlow>
    <GoogleConfiguration/>
    <Card size="2" variant="surface" role="region" aria-label="Student roster CSV"><Flex direction="column" gap="3">
      <Heading as="h3" size="3">Student roster</Heading>
      <Text size="2">Import new students or download the roster as a CSV file</Text>
      <RosterCsvTransfer onImported={()=>{void queryClient.invalidateQueries({queryKey:[studentsResource]});void queryClient.invalidateQueries({queryKey:['dataTransferHistory']});}}/>
    </Flex></Card>
    <Card size="2" variant="surface" role="region" aria-label="Attendance hours CSV"><Flex direction="column" gap="3">
      <Heading as="h3" size="3">Attendance hours</Heading>
      <HoursCsvTransfer accountId={accountId}/>
    </Flex></Card>
  </section></Flex>;
}
