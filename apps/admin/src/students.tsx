import { StudentOperations } from './student-roster-csv.js';
import { useAdminFilter } from './admin-filters.js';
import { Badge, Card, DataList, Flex, Grid, Heading, Text } from '@radix-ui/themes';
import { useAdminInfo } from './admin-notifications.js';
import { AdminPrimaryButton, AdminEmptyState, AdminAddButton, AdminButton, AdminFormActions, AdminError, AdminCheckbox, AdminSelectField, AdminTextField, adminFilterFieldProps, adminFilterLayoutProps } from './admin-controls.js';
import { AdminDialog } from './admin-dialog.js';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { HttpError, useCreate, useUpdate } from 'ra-core';
import { studentsResource, useAdminList } from './data-provider.js';
import { canLeaveDraft } from '../../../packages/shared/src/browser-update.js';
import { adminFetch } from './admin-access.js';
import { FormGraduationYearField } from '../../../packages/shared/ui/radix-form.js';
import './students.css';

type StudentFields = {externalId:string;firstName:string|null;lastName:string|null;preferredName:string|null;graduationYear:number|null;active:boolean};
type Student = StudentFields & {id:string;updatedAt:string};
type Draft = Omit<StudentFields,'firstName'|'lastName'|'preferredName'|'graduationYear'> & {firstName:string;lastName:string;preferredName:string;graduationYear:string};
type Audit = {id:string;action:string;occurredAt:string;actor:string;before:StudentFields|null;after:StudentFields};
const empty:Draft={externalId:'',firstName:'',lastName:'',preferredName:'',graduationYear:'',active:true};
const fields: [keyof StudentFields,string][]=[['externalId','Student ID'],['firstName','First name'],['lastName','Last name'],['preferredName','Preferred name'],['graduationYear','Graduation year'],['active','Active']];
function toDraft(s:Student):Draft {
  return {externalId:s.externalId,firstName:s.firstName??'',lastName:s.lastName??'',preferredName:s.preferredName??'',graduationYear:s.graduationYear?.toString()??'',active:s.active};
}
function name(s:Pick<StudentFields,'firstName'|'lastName'|'preferredName'>) {return [s.preferredName?.trim()||s.firstName?.trim(),s.lastName?.trim()].filter(Boolean).join(' ');}
const messages:Record<string,string>={duplicate_id:'That student ID is already assigned. Edit the existing student instead.',stale_student:'This student was changed elsewhere. Cancel and refresh before editing again.',provisional_id_locked:'Complete the roster details without changing the captured ID',invalid_input:'Check the student ID, names and graduation year',forbidden:'You no longer have permission to manage students',not_authenticated:'Your session expired. Sign in again.'};

export function StudentManagement({accountId}:{accountId:string}) {
  const {records:roster,isFetching,error:listError,accessDenied,loading,refetch}=useAdminList<Student>(studentsResource);
  const students=roster??[];
  const [createStudent,createState]=useCreate<StudentFields,Error,Student>(studentsResource,{}, {mutationMode:'pessimistic'});
  const [updateStudent,updateState]=useUpdate<Student>(studentsResource,{}, {mutationMode:'pessimistic'});
  const saving=createState.isPending||updateState.isPending;
  const [editing,setEditing]=useState<Student|null|undefined>(undefined);
  const [draft,setDraft]=useState<Draft>(empty);
  const [search,setSearch]=useAdminFilter(accountId,'students.search',()=>'',(value):value is string=>typeof value==='string');
  const [filter,setFilter]=useAdminFilter(accountId,'students.status',()=>'active',(value):value is string=>value==='active'||value==='inactive'||value==='all');
  const [sort,setSort]=useAdminFilter(accountId,'students.sort',()=>'name',(value):value is string=>value==='name'||value==='id'||value==='year');
  const [error,setError]=useState('');
  const showInfo=useAdminInfo();
  const [audit,setAudit]=useState<Audit[]|null>(null);
  const [auditBusy,setAuditBusy]=useState(false);
  const [auditError,setAuditError]=useState('');
  const editorRef=useRef<HTMLDivElement>(null);
  const editorKey=editing?.id;
  useEffect(()=>{if(editorKey!==undefined)editorRef.current?.scrollIntoView({block:'nearest'});},[editorKey]);
  const baseline=editing?toDraft(editing):empty;
  const dirty=editing!==undefined&&JSON.stringify(draft)!==JSON.stringify(baseline);
  function open(student:Student|null|undefined) {
    if(!canLeaveDraft())return;
    setEditing(student);setDraft(student?toDraft(student):empty);setError('');setAudit(null);setAuditError('');
  }
  async function save(e:FormEvent) {
    e.preventDefault();
    if(saving||isFetching||accessDenied)return;
    setError('');
    try {
      const payload={...draft,preferredName:draft.preferredName.trim()||null,graduationYear:draft.graduationYear?Number(draft.graduationYear):null};
      const editPayload={...payload,expectedUpdatedAt:editing?.updatedAt};
      // Wait for STARK to confirm the audit-backed write; do not apply optimistic edits.
      const student=editing
        ? await updateStudent(studentsResource,{id:editing.id,previousData:editing,data:editPayload},{returnPromise:true})
        : await createStudent(studentsResource,{data:payload},{returnPromise:true});
      if(!student)throw new Error('Missing student response');
      setEditing(student);setDraft(toDraft(student));setAudit(null);
      showInfo(editing?'Student updated':'Student added');
    }catch(cause){
      setError(cause instanceof HttpError?messages[cause.message]||'Could not save student. Please retry.':'Could not confirm the save. Refresh before retrying.');
    }
  }
  async function showAudit() {
    if(!editing||auditBusy)return;
    if(audit!==null){setAudit(null);return;}
    setAuditBusy(true);setAuditError('');
    try {
      const r=await adminFetch('/api/v1/admin/students/'+editing.id+'/audit',{cache:'no-store'});
      if(!r.ok)throw new Error();
      setAudit((await r.json()).logs);
    }catch{setAuditError('Could not load student history. Please retry.');}
    finally{setAuditBusy(false);}
  }
  function field(key:'externalId'|'firstName'|'lastName'|'preferredName',label:string,required=false) {
    const numeric=key==='externalId';
    return <AdminTextField label={label} value={draft[key]} data-reload-value={baseline[key]} onChange={e=>setDraft(d=>({...d,[key]:e.target.value}))}
        required={required} disabled={saving||(key==='externalId'&&editing?.firstName===null)} inputMode={numeric?'numeric':undefined} pattern={key==='externalId'?'[0-9]+':undefined}
        maxLength={key==='externalId'?64:100} autoComplete="off" />;
  }
  const submitLabel=editing?(saving?'Saving…':'Save student'):(saving?'Adding…':'Add');
  const rosterForm = <Grid asChild columns="minmax(0, 1fr)" gap="4"><form onSubmit={save}>
          {field('externalId','Student ID',true)}
          {field('firstName','First name',true)}
          {field('lastName','Last name',true)}
          <Grid columns="minmax(0, 1fr)" gap="2">
            {field('preferredName','Preferred first name (optional)')}
            {draft.preferredName.trim()&&<small className="student-name-preview">Displayed full name: <strong>{name(draft)}</strong></small>}
          </Grid>
          <FormGraduationYearField allowPast existingYears={[editing?.graduationYear,...students.map(s=>s.graduationYear)]} value={draft.graduationYear} disabled={saving} onValueChange={year=>setDraft(d=>({...d,graduationYear:year}))}/>
          <AdminCheckbox label="Active student" checked={draft.active} data-reload-value={String(baseline.active)} disabled={saving} onCheckedChange={active=>setDraft(d=>({...d,active}))} />
          {error&&<AdminError>{error}</AdminError>}
          <AdminFormActions leading={<AdminButton disabled={saving||auditBusy} onClick={()=>open(undefined)}>Close</AdminButton>}>
            <AdminPrimaryButton type="submit" disabled={saving||auditBusy||isFetching||accessDenied||(!dirty&&!!editing)}>{submitLabel}</AdminPrimaryButton>
          </AdminFormActions>
        </form></Grid>;
  const query=search.trim().toLocaleLowerCase();
  const visible=students.filter(s=>(filter==='all'||s.active===(filter==='active'))&&
    [s.externalId,[s.firstName,s.lastName].join(' '),[s.lastName,s.firstName].join(' '),name(s),String(s.graduationYear??'')].some(v=>v.toLocaleLowerCase().includes(query)))
    .sort((a,b)=>sort==='id'?a.externalId.localeCompare(b.externalId):sort==='year'?(a.graduationYear??9999)-(b.graduationYear??9999)||(a.lastName??'').localeCompare(b.lastName??''):(a.lastName??'').localeCompare(b.lastName??'')||(a.firstName??'').localeCompare(b.firstName??''));
  return <Grid asChild gap="6"><section className="students" data-reload-busy={saving||auditBusy} data-reload-dirty={dirty} aria-label="Student roster">
    <h2 className="admin-section-heading">Students</h2>
    <StudentOperations disabled={saving||auditBusy||accessDenied} accessDenied={accessDenied} onImported={()=>void refetch()}>
      <AdminAddButton aria-controls={editing===null?'student-add-dialog':undefined} disabled={saving||auditBusy||accessDenied} onClick={()=>open(null)}>Add student</AdminAddButton>
    </StudentOperations>
    <div className="student-workspace">
      <Grid className="student-list-area" columns="minmax(0, 1fr)" gap="4" align="start" minWidth="0">
        <Grid {...adminFilterLayoutProps} className="student-filters" role="group" aria-label="Student filters">
          <AdminTextField {...adminFilterFieldProps} className="student-search" label="Search students" type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Name or ID" />
          <AdminSelectField {...adminFilterFieldProps} label="Status" id="student-status-filter" value={filter} onValueChange={setFilter}><option value="active">Active</option><option value="inactive">Inactive</option><option value="all">All students</option></AdminSelectField>
          <AdminSelectField {...adminFilterFieldProps} label="Sort by" id="student-sort" value={sort} onValueChange={setSort}><option value="name">Last name</option><option value="id">Student ID</option><option value="year">Graduation year</option></AdminSelectField>
        </Grid>
        <Text color="gray">{loading?'Loading students…':visible.length+' of '+students.length+' students'}</Text>
        {listError&&(!roster||accessDenied)&&<AdminError>{accessDenied?'You no longer have access to students':'Could not load students. Try reloading the app.'}</AdminError>}
        {!loading&&roster!==undefined&&visible.length===0&&(!listError||!accessDenied)&&<AdminEmptyState>{students.length===0?'No students yet':query?'No students match your filters':filter==='active'?'No active students':filter==='inactive'?'No inactive students':'No students match your filters'}</AdminEmptyState>}
        <Flex asChild direction="column" gap="3"><ul className="student-list" aria-label="Students">
          {visible.map(s=><li key={s.id}><Card size="2" variant="surface"><Flex align="start" justify="between" gap="3">
            <Flex direction="column" gap="1"><Text weight="medium">{name(s)||'Details pending'}</Text>{s.preferredName&&s.preferredName!==s.firstName&&<Text size="2" color="gray">Official name: {s.firstName} {s.lastName}</Text>}
              <Text size="2" color="gray">ID: {s.externalId}{s.graduationYear?' · Class of '+s.graduationYear:''}</Text>{!s.active&&<div><Badge variant="outline" color="gray">Inactive</Badge></div>}</Flex>
            <AdminButton size="2" type="button" disabled={saving||auditBusy} aria-label={'Edit '+name(s)+' ('+s.externalId+')'} aria-pressed={editing?.id===s.id} onClick={()=>open(s)}>Edit</AdminButton>
          </Flex></Card></li>)}
        </ul></Flex>
      </Grid>
      {!accessDenied&&editing&&<Card ref={editorRef} className="student-editor" size="2" variant="surface">
        <Heading as="h3" size="3" mb="3">Edit student</Heading>
        {rosterForm}
        <Grid columns="minmax(0, 1fr)" gap="4">
          <AdminButton type="button" aria-expanded={audit!==null} disabled={auditBusy||saving} onClick={()=>void showAudit()}>{auditBusy?'Loading history…':audit?'Hide change history':'View change history'}</AdminButton>
          {auditError&&<AdminError>{auditError}</AdminError>}
          {audit!==null&&<Grid asChild columns="minmax(0, 1fr)" gap="4" pt="2"><section aria-label="Student change history">
            <h3>Recent changes</h3>
            {!audit.length&&<AdminEmptyState>No changes yet</AdminEmptyState>}
            <Flex asChild direction="column" gap="3"><ul className="student-list">{audit.map(a=><li key={a.id}><strong>{a.action.replaceAll('_',' ').toLowerCase()}</strong><small>{a.actor} · {new Date(a.occurredAt).toLocaleString()}</small><DataList.Root size="2" orientation="vertical">{fields.filter(([k])=>!a.before||a.before[k]!==a.after[k]).map(([k,label])=><DataList.Item key={k}><DataList.Label>{label}</DataList.Label><DataList.Value>{a.before&&<>{String(a.before[k]??'—')} → </>}{String(a.after[k]??'—')}</DataList.Value></DataList.Item>)}</DataList.Root></li>)}</ul></Flex>
          </section></Grid>}
        </Grid>
      </Card>}
    </div>
    {!accessDenied&&editing===null&&<AdminDialog id="student-add-dialog" title="Add student" onDismiss={()=>open(undefined)}>
      {rosterForm}
    </AdminDialog>}
  </section></Grid>;
}
