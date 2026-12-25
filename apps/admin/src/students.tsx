import { StudentOperations } from './student-roster-csv.js';
import { useAdminFilter } from './admin-filters.js';
import { Badge, Card, DataList, Flex, Grid, Spinner, Table, Text } from '@radix-ui/themes';
import { useAdminInfo } from './admin-notifications.js';
import { AdminPrimaryButton, AdminEmptyState, AdminAddButton, AdminButton, AdminFormActions, AdminError, AdminBinaryControl, AdminEditButton, AdminTableRow, AdminSelectField, AdminTextField, adminFilterFieldProps, adminFilterLayoutProps } from './admin-controls.js';
import { useQuery } from '@tanstack/react-query';
import { AdminHistoryMenu, HistoryPagination, type HistoryPage } from './admin-audit.js';
import { AdminDialog } from './admin-dialog.js';
import { useRef, useState, type FormEvent } from 'react';
import { HttpError, useCreate, useUpdate } from 'ra-core';
import { studentsResource, useAdminList } from './data-provider.js';
import { canLeaveDraft } from '../../../packages/shared/src/browser-update.js';
import { adminJson } from './admin-api.js';
import { FormGraduationYearField } from '../../../packages/shared/ui/radix-form.js';
import {displayStudentName as name,studentIdPattern,studentIdMaxLength} from '../../../packages/shared/src/student-identity.js';
import { useMediaQuery } from './use-media-query.js';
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
  const compact=useMediaQuery('(max-width: 699px)');
  const editorTrigger=useRef<HTMLElement|null>(null);
  const baseline=editing?toDraft(editing):empty;
  const dirty=editing!==undefined&&JSON.stringify(draft)!==JSON.stringify(baseline);
  function open(student:Student|null|undefined) {
    if(!canLeaveDraft())return;
    if(student!==undefined)editorTrigger.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
    setEditing(student);setDraft(student?toDraft(student):empty);setError('');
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
      setEditing(undefined);setDraft(empty);
      showInfo(editing?'Student updated':'Student added');
    }catch(cause){
      setError(cause instanceof HttpError?messages[cause.message]||'Could not save student. Please retry.':'Could not confirm the save. Refresh before retrying.');
    }
  }
  function field(key:'externalId'|'firstName'|'lastName'|'preferredName',label:string,required=false) {
    const numeric=key==='externalId';
    return <AdminTextField label={label} value={draft[key]} data-reload-value={baseline[key]} onChange={e=>setDraft(d=>({...d,[key]:e.target.value}))}
        required={required} disabled={saving||(key==='externalId'&&editing?.firstName===null)} inputMode={numeric?'numeric':undefined} pattern={key==='externalId'?studentIdPattern:undefined}
        maxLength={key==='externalId'?studentIdMaxLength:100} autoComplete="off" />;
  }
  const submitLabel=editing?(saving?'Saving…':'Save'):(saving?'Adding…':'Add');
  const rosterForm = <Grid asChild columns="minmax(0, 1fr)" gap="4"><form onSubmit={save}>
          {field('externalId','Student ID',true)}
          {field('firstName','First name',true)}
          {field('lastName','Last name',true)}
          <Grid columns="minmax(0, 1fr)" gap="2">
            {field('preferredName','Preferred first name (optional)')}
            {draft.preferredName.trim()&&<small className="student-name-preview">Displayed full name: <strong>{name(draft)}</strong></small>}
          </Grid>
          <FormGraduationYearField allowPast existingYears={[editing?.graduationYear,...students.map(s=>s.graduationYear)]} value={draft.graduationYear} disabled={saving} onValueChange={year=>setDraft(d=>({...d,graduationYear:year}))}/>
          <AdminBinaryControl label="Student status" layout="field" onLabel="Active" offLabel="Inactive" checked={draft.active} disabled={saving} onCheckedChange={active=>setDraft(d=>({...d,active}))} />
          {error&&<AdminError>{error}</AdminError>}
          <AdminFormActions>
            <AdminButton disabled={saving} onClick={()=>open(undefined)}>Cancel</AdminButton>
            <AdminPrimaryButton type="submit" disabled={saving||isFetching||accessDenied||(!dirty&&!!editing)}>{submitLabel}</AdminPrimaryButton>
          </AdminFormActions>
        </form></Grid>;
  const query=search.trim().toLocaleLowerCase();
  const visible=students.filter(s=>(filter==='all'||s.active===(filter==='active'))&&
    [s.externalId,[s.firstName,s.lastName].join(' '),[s.lastName,s.firstName].join(' '),name(s),String(s.graduationYear??'')].some(v=>v.toLocaleLowerCase().includes(query)))
    .sort((a,b)=>sort==='id'?a.externalId.localeCompare(b.externalId):sort==='year'?(a.graduationYear??9999)-(b.graduationYear??9999)||(a.lastName??'').localeCompare(b.lastName??''):(a.lastName??'').localeCompare(b.lastName??'')||(a.firstName??'').localeCompare(b.firstName??''));
  const status=(s:Student)=><Badge radius="full" color={s.active?"jade":"gray"} variant={s.active?"soft":"outline"} size="1">{s.active?"Active":"Inactive"}</Badge>;
  const identity=(s:Student)=><Flex direction="column" gap="1" minWidth="0">
    <Text weight="medium">{name(s)||"Details pending"}</Text>
    {s.preferredName&&s.preferredName!==s.firstName&&<Text size="2" color="gray">Official name: {s.firstName} {s.lastName}</Text>}
    {compact&&<Text size="2" color="gray">ID: {s.externalId}{s.graduationYear?" · Class of "+s.graduationYear:""}</Text>}
  </Flex>;
  const editButton=(s:Student)=><AdminEditButton target={(name(s)||"Details pending")+" ("+s.externalId+")"} disabled={saving||accessDenied} onClick={()=>open(s)}/>;
  return <Grid asChild gap="6"><section className="students" data-reload-busy={saving} data-reload-dirty={dirty} aria-label="Student roster">
    <h2 className="admin-section-heading">Students</h2>
    <StudentOperations disabled={saving||accessDenied} accessDenied={accessDenied} onImported={()=>void refetch()}>
      <AdminAddButton aria-controls={editing===null?'student-add-dialog':undefined} disabled={saving||accessDenied} onClick={()=>open(null)}>Add student</AdminAddButton>
    </StudentOperations>
      <Grid className="student-list-area" columns="minmax(0, 1fr)" gap="4" align="start" minWidth="0">
        <Grid {...adminFilterLayoutProps} className="student-filters" role="group" aria-label="Student filters">
          <AdminTextField {...adminFilterFieldProps} className="student-search" label="Search students" type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Name or ID" />
          <AdminSelectField {...adminFilterFieldProps} label="Status" id="student-status-filter" value={filter} onValueChange={setFilter}><option value="active">Active</option><option value="inactive">Inactive</option><option value="all">All students</option></AdminSelectField>
          <AdminSelectField {...adminFilterFieldProps} label="Sort by" id="student-sort" value={sort} onValueChange={setSort}><option value="name">Last name</option><option value="id">Student ID</option><option value="year">Graduation year</option></AdminSelectField>
        </Grid>
        {loading?<Flex align="center" gap="2" role="status"><Spinner/><Text>Loading students</Text></Flex>:<Text color="gray">{visible.length+" of "+students.length+" students"}</Text>}
        {listError&&(!roster||accessDenied)&&<AdminError>{accessDenied?'You no longer have access to students':'Could not load students. Try reloading the app.'}</AdminError>}
        {!loading&&roster!==undefined&&visible.length===0&&(!listError||!accessDenied)&&<AdminEmptyState>{students.length===0?'No students yet':query?'No students match your filters':filter==='active'?'No active students':filter==='inactive'?'No inactive students':'No students match your filters'}</AdminEmptyState>}
        {visible.length>0&&(compact?<Flex direction="column" gap="3" role="list" aria-label="Students">
          {visible.map(s=><Card key={s.id} size="2" variant="surface" role="listitem">
            <Grid columns="minmax(0, 1fr) auto" gap="3">
              {identity(s)}
              <Flex direction="column" align="end" justify="between" gap="2">
                {status(s)}
                {editButton(s)}
              </Flex>
            </Grid>
          </Card>)}
        </Flex>:<Table.Root variant="surface" size="2" aria-label="Students">
          <Table.Header><Table.Row><Table.ColumnHeaderCell>Student</Table.ColumnHeaderCell><Table.ColumnHeaderCell>Student ID</Table.ColumnHeaderCell><Table.ColumnHeaderCell>Graduation year</Table.ColumnHeaderCell><Table.ColumnHeaderCell>Status</Table.ColumnHeaderCell><Table.ColumnHeaderCell justify="end">Actions</Table.ColumnHeaderCell></Table.Row></Table.Header>
          <Table.Body>{visible.map(s=><AdminTableRow key={s.id}>
            <Table.RowHeaderCell>{identity(s)}</Table.RowHeaderCell>
            <Table.Cell>{s.externalId}</Table.Cell>
            <Table.Cell>{s.graduationYear??"—"}</Table.Cell>
            <Table.Cell>{status(s)}</Table.Cell>
            <Table.Cell justify="end">{editButton(s)}</Table.Cell>
          </AdminTableRow>)}</Table.Body>
        </Table.Root>)}
      </Grid>
    {!accessDenied&&editing!==undefined&&<AdminDialog id={editing?"student-edit-dialog":"student-add-dialog"} title={editing?"Edit student":"Add student"} onDismiss={()=>open(undefined)}
      restoreFocus={()=>editorTrigger.current?.isConnected?editorTrigger.current:document.getElementById("student-status-filter")}
      titleActions={editing?<AdminHistoryMenu key={editing.id} label="Student actions menu" title="Student history" description={name(editing)||"Details pending"} disabled={saving}>
          <StudentHistory studentId={editing.id}/>
        </AdminHistoryMenu>:undefined}>
      {rosterForm}
    </AdminDialog>}
  </section></Grid>;
}

function StudentHistory({studentId}:{studentId:string}){
  const [page,setPage]=useState(1);
  const audit=useQuery({
    queryKey:['admin','student-history',studentId,page],
    queryFn:({signal})=>adminJson<HistoryPage<Audit>>('/api/v1/admin/students/'+studentId+'/audit?page='+page,{signal}),
    retry:false,gcTime:0,refetchOnWindowFocus:false,refetchOnReconnect:false,
  });
  const content=audit.isPending?<Flex align="center" gap="2" role="status"><Spinner/><Text>Loading student history</Text></Flex>:
    audit.isError?<Flex direction="column" gap="2" align="start">
    <AdminError>Could not load student history</AdminError>
    <AdminButton size="2" onClick={()=>void audit.refetch()}>Retry</AdminButton>
  </Flex>:
    !audit.data.logs.length?<AdminEmptyState>No changes yet</AdminEmptyState>:
    <Flex asChild direction="column" gap="3"><ul className="student-list" aria-label="Student change history">{audit.data.logs.map(a=><li key={a.id}><strong>{a.action.replaceAll('_',' ').toLowerCase()}</strong><small>{a.actor} · {new Date(a.occurredAt).toLocaleString()}</small><DataList.Root size="2" orientation="vertical">{fields.filter(([k])=>!a.before||a.before[k]!==a.after[k]).map(([k,label])=><DataList.Item key={k}><DataList.Label>{label}</DataList.Label><DataList.Value>{a.before&&<>{String(a.before[k]??'—')} → </>}{String(a.after[k]??'—')}</DataList.Value></DataList.Item>)}</DataList.Root></li>)}</ul></Flex>;
  return <>{content}<HistoryPagination page={page} busy={audit.isFetching} hasNext={audit.data?.hasMore} onPage={setPage}/></>;
}
