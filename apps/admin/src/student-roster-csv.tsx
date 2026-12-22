import { Badge, Card, Flex, ScrollArea, Separator, Text } from '@radix-ui/themes';
import { useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { appFetch, canLeaveDraft } from '../../../packages/shared/src/browser-update.js';
import { AdminButton, AdminCheckbox, AdminError, AdminFormActions, AdminOperationItem, AdminOperationsMenu, AdminPrimaryButton } from './admin-controls.js';
import { downloadAdminCsv } from './admin-csv-download.js';
import { AdminDialog } from './admin-dialog.js';
import { EnrollmentManagement, useOpenEnrollments } from './enrollment.js';
import { useAdminInfo } from './admin-notifications.js';
import { adminAccessEndedEvent } from './data-provider.js';

type Row = {row:number;externalId:string;firstName:string;lastName:string;preferredName:string|null;
  graduationYear:number|null;active:boolean|null;action:'add'|'complete'|'unchanged'|'conflict'|'invalid';detail:string};
type Preview={rows:Row[];revision:string};
const base='/api/v1/admin/students/';
const enrollmentDate=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const enrollmentDateWithYear=new Intl.DateTimeFormat(undefined,{year:'2-digit',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
function enrollmentCloses(value:string){
  const date=new Date(value);
  return (date.getFullYear()===new Date().getFullYear()?enrollmentDate:enrollmentDateWithYear).format(date);
}
const labels={add:'New',complete:'ID-only',unchanged:'Unchanged',conflict:'Conflict',invalid:'Invalid'} as const;
const colors={add:'jade',complete:'blue',unchanged:'gray',conflict:'amber',invalid:'red'} as const;

async function postCsv<T>(action:string,data:unknown):Promise<T>{
  const response=await appFetch(base+'import/'+action,{method:'POST',cache:'no-store',credentials:'same-origin',
    headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const body=await response.json().catch(()=>null);
  if(response.status===401||(response.status===403&&body?.error==='forbidden')){
    window.dispatchEvent(new Event(adminAccessEndedEvent));
    throw new Error('You no longer have access to manage students');
  }
  if(body?.error==='stale_preview')throw new Error('The roster changed. Preview the file again before importing.');
  if(!response.ok)throw new Error(typeof body?.message==='string'?body.message:'Could not process the CSV. Try previewing the file again.');
  return body as T;
}

export function StudentOperations({disabled,accessDenied,onImported,children}:{disabled:boolean;accessDenied:boolean;onImported:()=>void;children:ReactNode}){
  const menuRef=useRef<HTMLDivElement>(null);
  const manageRef=useRef<HTMLButtonElement>(null);
  const reviewRef=useRef<HTMLButtonElement>(null);
  const fromSummary=useRef<'menu'|'manage'|'review'>('menu');
  const openEnrollments=useOpenEnrollments(!accessDenied);
  const sessions=accessDenied||openEnrollments.isError?[]:(openEnrollments.data?.sessions??[]).filter(s=>Date.parse(s.expiresAt)>Date.now());
  const pendingReviews=accessDenied||openEnrollments.isError?0:openEnrollments.data?.pendingReviewCount??0;
  const [enrollmentOpen,setEnrollmentOpen]=useState(false);
  const [reviewFirst,setReviewFirst]=useState(false);
  const [open,setOpen]=useState(false);
  const [csv,setCsv]=useState('');
  const [preview,setPreview]=useState<Preview|null>(null);
  const [complete,setComplete]=useState(false);
  const [busy,setBusy]=useState(false);
  const [downloadBusy,setDownloadBusy]=useState(false);
  const [error,setError]=useState('');
  const [downloadError,setDownloadError]=useState('');
  const showInfo=useAdminInfo();
  const counts={add:0,complete:0,unchanged:0,conflict:0,invalid:0};
  for(const row of preview?.rows??[]) counts[row.action]++;
  const writeCount=counts.add+(complete?counts.complete:0);

  async function download(){
    setDownloadBusy(true);setDownloadError('');
    try{await downloadAdminCsv(base+'export.csv','stark-student-roster.csv');}
    catch{setDownloadError('Could not download the student roster. Try again.');}
    finally{setDownloadBusy(false);}
  }
  async function inspect(source:string){
    setPreview(null);setComplete(false);setError('');setBusy(true);
    try{setPreview(await postCsv<Preview>('preview',{csv:source}));}
    catch(cause){setError(cause instanceof Error?cause.message:'Could not preview the CSV');}
    finally{setBusy(false);}
  }
  async function chooseFile(event:ChangeEvent<HTMLInputElement>){
    const file=event.currentTarget.files?.[0];
    setCsv('');setPreview(null);setComplete(false);setError('');
    if(!file)return;
    setBusy(true);
    try{
      if(file.size>65_536)throw new Error('Choose a CSV file no larger than 64 KB');
      let source:string;
      try{source=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());}
      catch{throw new Error('Save the CSV using UTF-8 encoding and try again');}
      setCsv(source);
      await inspect(source);
    }catch(cause){
      setError(cause instanceof Error?cause.message:'Could not read the CSV');
      setBusy(false);
    }
  }
  function close(){if(!busy){setOpen(false);setCsv('');setPreview(null);setComplete(false);setError('');}}
  async function commit(){
    if(!preview||busy||!writeCount||counts.invalid)return;
    setBusy(true);setError('');
    try{
      const result=await postCsv<{added:number;completed:number;skipped:number}>('confirm',{csv,revision:preview.revision,completeProvisional:complete});
      setOpen(false);setCsv('');setPreview(null);setComplete(false);onImported();
      showInfo(`Roster imported: ${result.added} added, ${result.completed} completed, ${result.skipped} skipped`);
    }catch(cause){
      setPreview(null);setError(cause instanceof Error?cause.message:'Could not confirm the import. Preview the file again.');
    }finally{setBusy(false);}
  }

  const menuTrigger=()=>menuRef.current?.querySelector('button');
  function manageEnrollment(source:'menu'|'manage'|'review'){
    if(!canLeaveDraft())return;
    fromSummary.current=source;
    setReviewFirst(source==='review');
    setEnrollmentOpen(true);
  }
  function enrollmentTrigger(){
    const trigger=fromSummary.current==='review'?reviewRef.current:fromSummary.current==='manage'?manageRef.current:null;
    return trigger?.isConnected?trigger:menuTrigger();
  }
  return <Flex direction="column" gap="3">
    <Flex role="group" aria-label="Student actions" align="center" justify="between" gap="3" wrap="wrap">
    {children}
    <div ref={menuRef}><AdminOperationsMenu label="Student roster operations">
      <AdminOperationItem icon="enrollment" disabled={disabled||busy} onSelect={()=>manageEnrollment('menu')}>Enrollment</AdminOperationItem>
      <AdminOperationItem icon="import" disabled={disabled||busy} onSelect={()=>{if(canLeaveDraft()){setDownloadError('');setOpen(true);}}}>Import CSV</AdminOperationItem>
      <AdminOperationItem icon="export" disabled={disabled||downloadBusy} onSelect={()=>void download()}>Export CSV</AdminOperationItem>
    </AdminOperationsMenu></div>
    </Flex>
    {(sessions.length>0||pendingReviews>0)&&<Card size="2" variant="surface" aria-label={sessions.length>0?'Open enrollments':'Enrollment reviews'}>
      <Flex direction="column" gap="2">
        {sessions.length>0&&<Flex justify="between" align="center" gap="2" wrap="wrap">
          <Text weight="medium">Open enrollments</Text>
          <AdminButton size="2" ref={manageRef} aria-label="Manage enrollment" aria-haspopup="dialog" disabled={disabled||busy} onClick={()=>manageEnrollment('manage')}>Manage</AdminButton>
        </Flex>}
        {sessions.map(session=><Flex key={session.id} justify="between" align="center" gap="2">
          <Flex direction="column" gap="0" minWidth="0">
            <Text size="2">{session.name}</Text>
            <Text size="2" color="gray">Closes {enrollmentCloses(session.expiresAt)}</Text>
          </Flex>
          <Badge color="jade" radius="full"><Text wrap="nowrap">{session.enrolledCount} enrolled</Text></Badge>
        </Flex>)}
        {pendingReviews>0&&<>
          {sessions.length>0&&<Separator size="4"/>}
          <Flex justify="between" align="center" gap="2">
            <Flex align="center" gap="2" wrap="wrap"><Text weight="medium">Enrollment reviews</Text><Badge color="amber" radius="full">{pendingReviews} pending</Badge></Flex>
            <AdminButton size="2" ref={reviewRef} aria-label="Review enrollment submissions" aria-haspopup="dialog" disabled={disabled||busy}
              onClick={()=>manageEnrollment('review')}>Review</AdminButton>
          </Flex>
        </>}
      </Flex>
    </Card>}
    {!accessDenied&&openEnrollments.isError&&<Text size="2" color="gray">Can’t check enrollment status</Text>}
    <EnrollmentManagement open={enrollmentOpen} reviewFirst={reviewFirst} onDismiss={()=>setEnrollmentOpen(false)} restoreFocus={enrollmentTrigger}/>
    {downloadError&&<AdminError>{downloadError}</AdminError>}
    {open&&<AdminDialog id="student-import-dialog" title="Import student roster"
      description="Choose a UTF-8 CSV with Student ID, First name, and Last name. Preferred name, Graduation year, and Active are optional."
      onDismiss={close} restoreFocus={menuTrigger}>
      <Flex direction="column" gap="3" data-reload-busy={busy} data-reload-dirty={Boolean(csv)}>
        <Flex asChild direction="column" gap="2"><label><Text size="2" weight="medium">CSV file</Text>
          <input type="file" accept=".csv,text/csv" disabled={busy} onChange={event=>void chooseFile(event)}/>
        </label></Flex>
        {error&&<AdminError>{error}</AdminError>}
        {busy&&<Text size="2" role="status">{preview?'Importing…':'Checking file…'}</Text>}
        {preview&&<>
          <Text size="2" role="status">{counts.add} new · {counts.complete} ID-only · {counts.unchanged} unchanged · {counts.conflict} conflicts · {counts.invalid} invalid</Text>
          {counts.invalid>0&&<AdminError>Fix invalid rows and select the file again before importing</AdminError>}
          {counts.conflict>0&&<Text size="2">Conflicts will be skipped. To change an existing student, use Edit on the roster.</Text>}
          <ScrollArea type="auto" scrollbars="vertical" style={{maxHeight:'min(35vh, 20rem)'}}>
            <Flex direction="column" gap="2" role="list" aria-label="Import preview">
              {preview.rows.map(row=><Card key={row.row} size="1" role="listitem">
                <Flex direction="column" gap="1">
                  <Flex gap="2" align="center" wrap="wrap"><Text size="2" weight="medium">Row {row.row}</Text>
                    <Badge color={colors[row.action]}>{labels[row.action]}</Badge></Flex>
                  <Text size="2">{[row.firstName,row.lastName].filter(Boolean).join(' ')||'No name'} · ID {row.externalId||'missing'}</Text>
                  {(row.preferredName||row.graduationYear||row.active===false)&&<Text size="2" color="gray">
                    {[row.preferredName?`Preferred: ${row.preferredName}`:null,row.graduationYear?`Class of ${row.graduationYear}`:null,row.active===false?'Inactive':null].filter(Boolean).join(' · ')}
                  </Text>}
                  <Text size="2" color="gray">{row.detail}</Text>
                </Flex>
              </Card>)}
            </Flex>
          </ScrollArea>
          {counts.complete>0&&<AdminCheckbox label="Complete the ID-only records shown above" checked={complete} disabled={busy} onCheckedChange={setComplete}/>}
        </>}
        <AdminFormActions leading={<AdminButton disabled={busy} onClick={close}>Close</AdminButton>}>
          {!preview&&csv&&<AdminButton disabled={busy} onClick={()=>void inspect(csv)}>Preview again</AdminButton>}
          <AdminPrimaryButton disabled={busy||!preview||!writeCount||counts.invalid>0} onClick={()=>void commit()}>
            {writeCount?`Import ${writeCount} ${writeCount===1?'student':'students'}`:'Import'}
          </AdminPrimaryButton>
        </AdminFormActions>
      </Flex>
    </AdminDialog>}
  </Flex>;
}
