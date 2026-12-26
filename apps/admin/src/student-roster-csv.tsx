import {officialStudentName} from '../../../packages/shared/src/student-identity.js';
import { Badge, Card, Flex, ScrollArea, Text } from '@radix-ui/themes';
import { useState, type ChangeEvent, type RefObject, type ReactNode } from 'react';
import { canLeaveDraft } from '../../../packages/shared/src/browser-update.js';
import { adminJson,adminFailure,AdminDisplayError } from './admin-api.js';
import { AdminButton, AdminMenuFlow, AdminCheckbox, AdminError, AdminFileField, AdminEvenControlPanel, AdminOperationItem, AdminOperationsMenu, AdminPrimaryButton } from './admin-controls.js';
import { downloadAdminCsv } from './admin-csv-download.js';
import { AdminDialog } from './admin-dialog.js';
import { useAdminInfo } from './admin-notifications.js';

type Row = {row:number;externalId:string;firstName:string;lastName:string;preferredName:string|null;
  graduationYear:number|null;active:boolean|null;action:'add'|'complete'|'unchanged'|'conflict'|'invalid';detail:string};
type Preview={rows:Row[];revision:string};
const base='/api/v1/admin/students/';
const labels={add:'New',complete:'Missing details',unchanged:'Unchanged',conflict:'Conflict',invalid:'Invalid'} as const;
const colors={add:'jade',complete:'blue',unchanged:'gray',conflict:'amber',invalid:'red'} as const;

function postCsv<T>(action:string,data:unknown):Promise<T>{
  return adminJson<T>(base+'import/'+action,{method:'POST',body:data,empty:'null',errorMessage:(status,body)=>{
    if(status===401||(status===403&&body?.error==='forbidden'))return 'You no longer have access to manage students';
    if(body?.error==='stale_preview')return 'The roster changed. Preview the file again before importing';
    return body?.error==='invalid_csv'&&typeof body.message==='string'?body.message:'Could not read the CSV file. Preview it again';
  }});
}

export function StudentOperations({disabled,onImported,menuRef,onAdd,children}:{disabled:boolean;onImported:()=>void;menuRef:RefObject<HTMLButtonElement|null>;onAdd:()=>boolean|void;children:ReactNode}){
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
    catch{setDownloadError('Could not download the student roster. Try again');}
    finally{setDownloadBusy(false);}
  }
  async function inspect(source:string){
    setPreview(null);setComplete(false);setError('');setBusy(true);
    try{setPreview(await postCsv<Preview>('preview',{csv:source}));}
    catch(cause){setError(adminFailure(cause,{},'Could not preview the CSV. Try again'));}
    finally{setBusy(false);}
  }
  async function chooseFile(event:ChangeEvent<HTMLInputElement>){
    const file=event.currentTarget.files?.[0];
    setCsv('');setPreview(null);setComplete(false);setError('');
    if(!file)return;
    setBusy(true);
    try{
      if(file.size>65_536)throw new AdminDisplayError('Choose a CSV file no larger than 64 KB');
      let source:string;
      try{source=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());}
      catch{throw new AdminDisplayError('Save the file as a CSV (UTF-8) and try again');}
      setCsv(source);
      await inspect(source);
    }catch(cause){
      setError(adminFailure(cause,{},'Could not read the CSV file. Try again'));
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
      setPreview(null);setError(adminFailure(cause,{},'Could not confirm the import. Preview the file again'));
    }finally{setBusy(false);}
  }

  const menuTrigger=()=>menuRef.current;
  return <Flex direction="column" gap="3">
    <AdminMenuFlow label="Student actions" menu={<AdminOperationsMenu label="Student roster operations" triggerRef={menuRef} addAction={{label:"Add student",disabled:disabled||busy,onSelect:onAdd}}>
      <AdminOperationItem icon="import" disabled={disabled||busy} onSelect={()=>{if(canLeaveDraft()){setDownloadError('');setOpen(true);}}}>Import CSV</AdminOperationItem>
      <AdminOperationItem icon="export" disabled={disabled||downloadBusy} onSelect={()=>void download()}>Export CSV</AdminOperationItem>
    </AdminOperationsMenu>}>
      {children}
    </AdminMenuFlow>
    {downloadError&&<AdminError page>{downloadError}</AdminError>}
    {open&&<AdminDialog formLayout id="student-import-dialog" title="Import student roster"
      description="Choose a CSV file with Student ID, First name and Last name columns. Preferred name, Graduation year and Active are optional"
      onDismiss={close} restoreFocus={menuTrigger}>
      <AdminEvenControlPanel data-reload-busy={busy} data-reload-dirty={Boolean(csv)}
        leading={<AdminButton disabled={busy} onClick={close}>Close</AdminButton>}
        actions={<>{!preview&&csv&&<AdminButton disabled={busy} onClick={()=>void inspect(csv)}>Preview again</AdminButton>}
          <AdminPrimaryButton disabled={busy||!preview||!writeCount||counts.invalid>0} onClick={()=>void commit()}>
            {writeCount?`Import ${writeCount} ${writeCount===1?'student':'students'}`:'Import'}
          </AdminPrimaryButton></>}
        beforeActions={error||busy||preview?<Flex direction="column" gap="3">
        {error&&<AdminError>{error}</AdminError>}
        {busy&&<Text size="2" role="status">{preview?'Importing…':'Checking file…'}</Text>}
        {preview&&<>
          <Text size="2" role="status">{counts.add} new · {counts.complete} missing details · {counts.unchanged} unchanged · {counts.conflict} conflicts · {counts.invalid} invalid</Text>
          {counts.invalid>0&&<AdminError>Fix invalid rows and select the file again before importing</AdminError>}
          {counts.conflict>0&&<Text size="2">Students with different details will be skipped. Use Edit on the roster to make changes</Text>}
          <ScrollArea type="auto" scrollbars="vertical" style={{maxHeight:'min(35vh, 20rem)'}}>
            <Flex direction="column" gap="2" role="list" aria-label="Import preview">
              {preview.rows.map(row=><Card key={row.row} size="1" role="listitem">
                <Flex direction="column" gap="1">
                  <Flex gap="2" align="center" wrap="wrap"><Text size="2" weight="medium">Row {row.row}</Text>
                    <Badge color={colors[row.action]}>{labels[row.action]}</Badge></Flex>
                  <Text size="2">{officialStudentName(row)||'No name'} · ID {row.externalId||'missing'}</Text>
                  {(row.preferredName||row.graduationYear||row.active===false)&&<Text size="2" color="gray">
                    {[row.preferredName?`Preferred: ${row.preferredName}`:null,row.graduationYear?`Class of ${row.graduationYear}`:null,row.active===false?'Inactive':null].filter(Boolean).join(' · ')}
                  </Text>}
                  <Text size="2" color="gray">{row.detail}</Text>
                </Flex>
              </Card>)}
            </Flex>
          </ScrollArea>
          {counts.complete>0&&<AdminCheckbox label="Fill in missing student details" checked={complete} disabled={busy} onCheckedChange={setComplete}/>}
        </>}
        </Flex>:undefined}>
        <AdminFileField label="CSV file" accept=".csv,text/csv" disabled={busy} onChange={event=>void chooseFile(event)}/>
      </AdminEvenControlPanel>
    </AdminDialog>}
  </Flex>;
}
