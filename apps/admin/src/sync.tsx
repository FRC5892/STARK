import { Badge, Card, DataList, Flex, Heading, Separator, Text } from '@radix-ui/themes';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { AdminButton, AdminError, AdminEmptyState, AdminLoading, AdminPrimaryButton, AdminEvenControlForm, AdminTextField, AdminMenuFlow, AdminPageText, AdminTimestamp } from './admin-controls.js';
import { AdminDialog, AdminConfirmationDialog, useAdminConfirmation } from './admin-dialog.js';
import { AdminHistoryMenu, HistoryPagination, type HistoryPage } from './admin-audit.js';
import { adminJson, adminFailure } from './admin-api.js';
import { downloadAdminCsv } from './admin-csv-download.js';
import { RosterCsvTransfer } from './student-roster-csv.js';
import { useAdminFilter } from './admin-filters.js';
import { defaultRange, validDate, validStoredRange, ReportDateField, type ReportRange } from './attendance-reports.js';
import { studentsResource } from './data-provider.js';
import { canLeaveDraft } from '../../../packages/shared/src/browser-update.js';

type SyncDraft={workbookUrl:string;seasonLabel:string;from:string;to:string;revision:number};
type Configuration={draft:SyncDraft|null;publicationAvailable:false;serviceAccountEmail:string|null};
type DraftInput=Omit<SyncDraft,'revision'>;
const base='/api/v1/admin/sync';
const syncKey=['sheetSyncConfiguration'] as const;
const blank:DraftInput={workbookUrl:'',seasonLabel:'',from:'',to:''};
const errorMessages={invalid_input:'Check the Google Sheet link, season name and dates',stale_configuration:'The configuration changed. Close and reload before editing again',season_exists:'This workbook already has that season',forbidden:'You no longer have access to Sync'};
const accessMessages:Record<string,string>={write_access_verified:'Read and write access confirmed. Temporary test tab removed',write_access_denied:'Share the spreadsheet with the service account as an Editor',write_test_incomplete:'Could not confirm the test or cleanup. Check for a hidden STARK connection test tab before trying again',read_access_verified:'Workbook access confirmed. No cells were read or changed',credentials_missing:'The Google service account is not set up. Follow the setup instructions in Edit',credentials_invalid:'Google could not authenticate the service account. Check the server credential',access_denied:'Check that the Sheets API is enabled and the workbook is shared with the service account',google_unavailable:'Could not reach Google Sheets. Try again'};
const formatDay=(day:string)=>new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'short',day:'numeric',year:'numeric'}).format(new Date(day+'T00:00:00Z'));

function GoogleConfiguration(){
  const queryClient=useQueryClient();
  const config=useQuery({queryKey:syncKey,queryFn:({signal})=>adminJson<Configuration>(base+'/configuration',{signal}),retry:false,gcTime:0});
  const [editing,setEditing]=useState(false);
  const [copyNotice,setCopyNotice]=useState('');
  const [checking,setChecking]=useState(false);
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
  const dirty=JSON.stringify(draft)!==JSON.stringify(baseline);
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
    if(!config.data||checking||!canLeaveDraft())return;
    const value=current?{workbookUrl:current.workbookUrl,seasonLabel:current.seasonLabel,from:current.from,to:current.to}:blank;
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
      setAccessResult(null);
      await queryClient.invalidateQueries({queryKey:['dataTransferHistory']});
      setEditing(false);
    }catch(cause){setError(adminFailure(cause,errorMessages,'Could not confirm the configuration. Reload before trying again'));}
    finally{setBusy(false);}
  }
  return <Card size="2" variant="surface"><Flex direction="column" gap="3">
    <Flex align="center" justify="between" gap="2" wrap="wrap">
      <Heading as="h3" size="3">Google Sheets</Heading><Badge color={verified?'green':'gray'} radius="full">{access?.result==='write_access_verified'?'Read and write access verified':verified?'Read access verified':'Not connected'}</Badge>
    </Flex>
    <Text size="2">Publish the roster and daily hours to an approved Google Sheet</Text>
    {config.isPending?<AdminLoading>Loading configuration…</AdminLoading>:config.isError?<AdminError>Could not load sync configuration. Try reloading the app</AdminError>:current?
      <DataList.Root size="2" orientation={{initial:"vertical",sm:"horizontal"}}>
        <DataList.Item><DataList.Label>Spreadsheet</DataList.Label><DataList.Value><Text style={{overflowWrap:'anywhere'}}>{current.workbookUrl}</Text></DataList.Value></DataList.Item>
        <DataList.Item><DataList.Label>Season</DataList.Label><DataList.Value>{current.seasonLabel}</DataList.Value></DataList.Item>
        <DataList.Item><DataList.Label>Dates</DataList.Label><DataList.Value>{formatDay(current.from)} – {formatDay(current.to)}</DataList.Value></DataList.Item>
        <DataList.Item><DataList.Label>Last successful sync</DataList.Label><DataList.Value>Never</DataList.Value></DataList.Item>
      </DataList.Root>:<Text size="2" color="gray">No configuration saved. Select Edit for setup instructions</Text>}
    <Text size="2" color="gray">Publishing is not available yet. Test the connection using synthetic data only</Text>
    {access&&<Text size="2" color={verified?'green':'red'} role="status">{accessMessages[access.result]??access.result}</Text>}
    <Flex justify="end" gap="2" wrap="wrap">
      <AdminButton size="3" ref={trigger} disabled={!config.data||config.isError||checking} onClick={open}>Edit</AdminButton>
      <AdminButton size="3" disabled={!current||config.isError||checking} onClick={()=>requestConfirmation({title:'Test Google Sheets connection',description:'Create a temporary hidden tab in the saved spreadsheet, write and verify a sample cell, then remove the tab. No student data or existing tabs will be changed',action:'Test connection',onConfirm:()=>{void checkConnection();}})}>{checking?'Testing…':'Test connection'}</AdminButton>
      <AdminPrimaryButton size="3" disabled>Sync</AdminPrimaryButton>
    </Flex>
    {confirmation&&<AdminConfirmationDialog id="sync-test-confirmation" confirmation={confirmation} onDismiss={clearConfirmation}/>}
    {editing&&<AdminDialog id="sync-configuration-dialog" title="Google Sheets configuration" formLayout keyboardSafe onDismiss={close} restoreFocus={()=>trigger.current}>
      <Flex direction="column" gap="2" mb="5" role="region" aria-label="Spreadsheet setup instructions">
        <Text size="2">1. Use a school-approved Google Sheet with General access set to Restricted</Text>
        <Text size="2">2. In Share, add STARK as Editor</Text>
        {serviceAccountEmail?<><Text size="2" weight="medium" style={{overflowWrap:'anywhere',userSelect:'text'}}>{serviceAccountEmail}</Text>
          <Flex align="center" justify="end" gap="2" wrap="wrap">{copyNotice&&<Text size="2" role="status">{copyNotice}</Text>}<AdminButton onClick={()=>void copyEmail()}>Copy email</AdminButton></Flex></>:<Text size="2" color="gray">The Google service account is not set up yet. Follow the <a href="https://github.com/FRC5892/STARK/blob/main/docs/DEPLOYMENT.md#google-sheets-connection-test" target="_blank" rel="noreferrer">server setup instructions</a> before testing the connection</Text>}
        <Text size="2">3. Paste the link and enter the season name and dates. Save, then Test connection</Text>
        <Text size="2" color="gray">For testing, use a disposable spreadsheet with no student data</Text>
      </Flex>
      <AdminEvenControlForm onSubmit={save} data-reload-busy={busy} data-reload-dirty={dirty}
        beforeActions={error&&<AdminError>{error}</AdminError>}
        actions={<><AdminButton disabled={busy} onClick={close}>Cancel</AdminButton><AdminPrimaryButton type="submit" disabled={busy||!dirty}>{busy?'Saving…':'Save'}</AdminPrimaryButton></>}>
        <AdminTextField label="Spreadsheet link" type="url" placeholder="https://docs.google.com/spreadsheets/…" required value={draft.workbookUrl} maxLength={2048} disabled={busy} onChange={event=>{setError('');setDraft({...draft,workbookUrl:event.target.value});}}/>
        <AdminTextField label="Season name" placeholder="2027" required maxLength={60} disabled={busy} value={draft.seasonLabel} onChange={event=>{setError('');setDraft({...draft,seasonLabel:event.target.value});}}/>
        <ReportDateField label="Season start" disabled={busy} value={draft.from} onChange={event=>{setError('');setDraft({...draft,from:event.target.value});}}/>
        <ReportDateField label="Season end" disabled={busy} value={draft.to} onChange={event=>{setError('');setDraft({...draft,to:event.target.value});}}/>
      </AdminEvenControlForm>
    </AdminDialog>}
  </Flex></Card>;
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
        actions={<><AdminButton disabled={busy} onClick={close}>Cancel</AdminButton><AdminPrimaryButton disabled={busy} type="submit">{busy?'Exporting…':'Export CSV'}</AdminPrimaryButton></>}>
        <ReportDateField label="From" disabled={busy} value={draft.from} onChange={event=>{setError('');setDraft({...draft,from:event.target.value});}}/>
        <ReportDateField label="To" disabled={busy} value={draft.to} onChange={event=>{setError('');setDraft({...draft,to:event.target.value});}}/>
      </AdminEvenControlForm>
    </AdminDialog>}
  </Flex>;
}

type TransferHistoryEntry={id:string;actor:string;action:string;occurredAt:string;rowCount:number|null;from:string|null;to:string|null};
const labels:Record<string,string>={ROSTER_CSV_EXPORT:'Roster exported',ROSTER_CSV_PREVIEW:'Roster import previewed',ROSTER_CSV_IMPORT:'Roster imported',HOURS_CSV_EXPORT:'Hours exported',SHEETS_DRAFT_SAVED:'Google Sheets configuration saved'};
function SyncHistory(){
  const [page,setPage]=useState(1);
  const history=useQuery({queryKey:['dataTransferHistory',page],queryFn:({signal})=>adminJson<HistoryPage<TransferHistoryEntry>>(base+'/history?page='+page,{signal}),retry:false,gcTime:0});
  return <><Flex direction="column" gap="3" role="region" aria-label="Data transfers">
    {history.isPending?<AdminLoading>Loading history…</AdminLoading>:history.isError?<AdminError>Could not load transfer history. Try reopening the dialog</AdminError>:history.data.logs.length===0?<AdminEmptyState>No transfers yet</AdminEmptyState>:
      <Flex direction="column" gap="3" role="list" aria-label="Transfer history">{history.data.logs.map((entry,index)=><Flex key={entry.id} direction="column" gap="3" role="listitem">
        {index>0&&<Separator size="4"/>}
        <DataList.Root size="2" orientation="vertical">
          <DataList.Item><DataList.Label>Action</DataList.Label><DataList.Value>{labels[entry.action]??'Data transfer'}</DataList.Value></DataList.Item>
          <DataList.Item><DataList.Label>Performed by</DataList.Label><DataList.Value>{entry.actor}</DataList.Value></DataList.Item>
          <DataList.Item><DataList.Label>Date</DataList.Label><DataList.Value><AdminTimestamp value={entry.occurredAt}/></DataList.Value></DataList.Item>
          {entry.rowCount!==null&&<DataList.Item><DataList.Label>Records</DataList.Label><DataList.Value>{entry.rowCount}</DataList.Value></DataList.Item>}
          {entry.from&&entry.to&&<DataList.Item><DataList.Label>Dates</DataList.Label><DataList.Value>{formatDay(entry.from)} – {formatDay(entry.to)}</DataList.Value></DataList.Item>}
        </DataList.Root>
      </Flex>)}</Flex>}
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
