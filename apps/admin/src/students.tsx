import { historyActionLabel,studentHistoryValue } from './history-language.js';
import { useAdminFilter } from './admin-filters.js';
import { Badge, Card, DataList, Flex, Grid, Table, Text } from '@radix-ui/themes';
import { useAdminInfo } from './admin-notifications.js';
import { AdminResultBadge, AdminMenuFlow, AdminOperationsMenu, AdminPrimaryButton, AdminLoading, AdminEmptyState, AdminButton, AdminEvenControlForm, AdminError, AdminBinaryControl, AdminEditButton, AdminTableRow, AdminSelectField, AdminTextField, adminFilterLayoutProps } from './admin-controls.js';
import { useQuery,useQueryClient } from '@tanstack/react-query';
import { AdminHistoryMenu, HistoryPagination, type HistoryPage } from './admin-audit.js';
import { AdminDialog } from './admin-dialog.js';
import { useRef, useState, type FormEvent } from 'react';
import { studentsResource, useStudentPage } from './data-provider.js';
import { canLeaveDraft } from '../../../packages/shared/src/browser-update.js';
import { adminJson,adminFailure } from './admin-api.js';
import { FormGraduationYearField, FormFieldHint } from '../../../packages/shared/ui/radix-form.js';
import {displayStudentName as name,studentIdPattern,studentIdMaxLength} from '../../../packages/shared/src/student-identity.js';
import { useMediaQuery } from './use-media-query.js';
import './students.css';

type StudentFields = {externalId:string;firstName:string|null;lastName:string|null;preferredName:string|null;graduationYear:number|null;active:boolean};
type Student = StudentFields & {id:string;updatedAt:string};
type Draft = Omit<StudentFields,'firstName'|'lastName'|'preferredName'|'graduationYear'> & {firstName:string;lastName:string;preferredName:string;graduationYear:string};
type Audit = {id:string;action:string;occurredAt:string;actor:string;before:StudentFields|null;after:StudentFields};
const empty:Draft={externalId:'',firstName:'',lastName:'',preferredName:'',graduationYear:'',active:true};
const fields: [keyof StudentFields,string][]=[['externalId','Student ID'],['firstName','First name'],['lastName','Last name'],['preferredName','Preferred first name'],['graduationYear','Graduation year'],['active','Student status']];
function toDraft(s:Student):Draft {
  return {externalId:s.externalId,firstName:s.firstName??'',lastName:s.lastName??'',preferredName:s.preferredName??'',graduationYear:s.graduationYear?.toString()??'',active:s.active};
}
const messages:Record<string,string>={duplicate_id:'That student ID already belongs to a student. Edit that student instead',stale_student:'This student’s details changed. Cancel and reload before editing again',provisional_id_locked:'Fill in the student’s details without changing the student ID',invalid_input:'Check the student ID, names and graduation year',forbidden:'You no longer have permission to manage students',not_authenticated:'Your sign-in expired. Sign in again'};

export function StudentManagement({accountId}:{accountId:string}) {
  const queryClient=useQueryClient();
  const [saving,setSaving]=useState(false);
  const [opening,setOpening]=useState(false);
  const [page,setPage]=useState(1);
  const [editing,setEditing]=useState<Student|null|undefined>(undefined);
  const [draft,setDraft]=useState<Draft>(empty);
  const [search,setSearch]=useAdminFilter(accountId,'students.search',()=>'',(value):value is string=>typeof value==='string');
  const [filter,setFilter]=useAdminFilter(accountId,'students.status',()=>'active',(value):value is string=>value==='active'||value==='inactive'||value==='all');
  const [sort,setSort]=useAdminFilter(accountId,'students.sort',()=>'name',(value):value is string=>value==='name'||value==='id'||value==='year');
  const {records:roster,meta,isFetching,error:listError,accessDenied,loading}=useStudentPage<Student>({search:search.trim(),status:filter,sort},page);
  const students=roster??[];
  const total=typeof meta?.total==='number'?meta.total:0,matched=typeof meta?.matched==='number'?meta.matched:0;
  const [error,setError]=useState('');
  const showInfo=useAdminInfo();
  const compact=useMediaQuery('(max-width: 699px)');
  const editorTrigger=useRef<HTMLElement|null>(null);
  const addMenu=useRef<HTMLButtonElement>(null);
  const baseline=editing?toDraft(editing):empty;
  const dirty=editing!==undefined&&JSON.stringify(draft)!==JSON.stringify(baseline);
  function open(student:Student|null|undefined) {
    if(!canLeaveDraft())return false;
    if(student===null)editorTrigger.current=addMenu.current;
    else if(student!==undefined)editorTrigger.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
    setEditing(student);setDraft(student?toDraft(student):empty);setError('');
  }
  async function openExisting(student:Student){
    if(opening||saving||!canLeaveDraft())return;
    setOpening(true);setError('');
    const trigger=document.activeElement instanceof HTMLElement?document.activeElement:null;
    try{
      const {student:detail}=await adminJson<{student:Student}>('/api/v1/admin/students/'+encodeURIComponent(student.id));
      editorTrigger.current=trigger;
      setEditing(detail);setDraft(toDraft(detail));
    }catch(cause){setError(adminFailure(cause,messages,'Could not load student details. Try again'));}
    finally{setOpening(false);}
  }
  async function save(e:FormEvent) {
    e.preventDefault();
    if(saving||isFetching||accessDenied)return;
    setError('');setSaving(true);
    try {
      const payload={...draft,preferredName:draft.preferredName.trim()||null,graduationYear:draft.graduationYear?Number(draft.graduationYear):null};
      const editPayload={...payload,expectedUpdatedAt:editing?.updatedAt};
      // Wait for STARK to confirm the audit-backed write; do not apply optimistic edits.
      const {student}=await adminJson<{student:Student}>(editing?'/api/v1/admin/students/'+encodeURIComponent(editing.id):'/api/v1/admin/students',{method:editing?'PATCH':'POST',body:editing?editPayload:payload});
      if(!student)throw new Error('Missing student response');
      setEditing(undefined);setDraft(empty);
      await queryClient.invalidateQueries({queryKey:[studentsResource]});
      showInfo(editing?'Student updated':'Student added');
    }catch(cause){
      setError(adminFailure(cause,messages,'Could not confirm the save. Reload the app before trying again'));
    }finally{setSaving(false);}
  }
  function field(key:'externalId'|'firstName'|'lastName'|'preferredName',label:string,required=false) {
    const numeric=key==='externalId';
    return <AdminTextField label={label} value={draft[key]} data-reload-value={baseline[key]} onChange={e=>setDraft(d=>({...d,[key]:e.target.value}))}
        required={required} disabled={saving||(key==='externalId'&&editing?.firstName===null)} inputMode={numeric?'numeric':undefined} pattern={key==='externalId'?studentIdPattern:undefined}
        maxLength={key==='externalId'?studentIdMaxLength:100} autoComplete="off" />;
  }
  const submitLabel=editing?(saving?'Saving…':'Save'):(saving?'Adding…':'Add');
  const rosterForm = <AdminEvenControlForm onSubmit={save} beforeActions={error&&<AdminError>{error}</AdminError>}
      actions={<><AdminButton disabled={saving} onClick={()=>open(undefined)}>Cancel</AdminButton>
        <AdminPrimaryButton type="submit" disabled={saving||isFetching||accessDenied||(!dirty&&!!editing)}>{submitLabel}</AdminPrimaryButton></>}>
      {field('externalId','Student ID',true)}
      {field('firstName','First name',true)}
      {field('lastName','Last name',true)}
      <Flex direction="column">
        {field('preferredName','Preferred first name (optional)')}
        <FormFieldHint>{draft.preferredName.trim()&&<small className="student-name-preview">Displayed full name: <strong>{name(draft)}</strong></small>}</FormFieldHint>
        <FormGraduationYearField allowPast existingYears={[editing?.graduationYear,...students.map(s=>s.graduationYear)]} value={draft.graduationYear} disabled={saving} onValueChange={year=>setDraft(d=>({...d,graduationYear:year}))}/>
      </Flex>
      <AdminBinaryControl label="Student status" layout="field" onLabel="Active" offLabel="Inactive" checked={draft.active} disabled={saving} onCheckedChange={active=>setDraft(d=>({...d,active}))} />
    </AdminEvenControlForm>;
  const query=search.trim().toLocaleLowerCase();
  const visible=students;
  const status=(s:Student)=><Badge radius="full" color={s.active?"jade":"gray"} variant={s.active?"soft":"outline"} size="1">{s.active?"Active":"Inactive"}</Badge>;
  const identity=(s:Student)=><Flex direction="column" gap="1" minWidth="0">
    <Text weight="medium">{name(s)||"Details pending"}</Text>
    {s.preferredName&&s.preferredName!==s.firstName&&<Text size="2" color="gray">Official name: {s.firstName} {s.lastName}</Text>}
    {compact&&<Text size="2" color="gray">ID: {s.externalId}{s.graduationYear?" · Class of "+s.graduationYear:""}</Text>}
  </Flex>;
  const editButton=(s:Student)=><AdminEditButton target={(name(s)||"Details pending")+" ("+s.externalId+")"} disabled={saving||opening||accessDenied} onClick={()=>void openExisting(s)}/>;
  return <Grid asChild gap="6"><section className="students" data-reload-busy={saving} data-reload-dirty={dirty} aria-label="Student roster">
    <h2 className="admin-section-heading">Students</h2>
      <Grid className="student-list-area" columns="minmax(0, 1fr)" gap="4" align="start" minWidth="0">
        <Grid {...adminFilterLayoutProps} className="student-filters" role="group" aria-label="Student filters">
          <AdminTextField className="student-search" label="Search students" type="search" value={search} maxLength={200} onChange={e=>{setPage(1);setSearch(e.target.value);}} placeholder="Name or ID" />
          <AdminSelectField label="Status" id="student-status-filter" value={filter} onValueChange={value=>{setPage(1);setFilter(value);}}><option value="active">Active</option><option value="inactive">Inactive</option><option value="all">All students</option></AdminSelectField>
          <AdminSelectField label="Sort by" id="student-sort" value={sort} onValueChange={value=>{setPage(1);setSort(value);}}><option value="name">Last name</option><option value="id">Student ID</option><option value="year">Graduation year</option></AdminSelectField>
        </Grid>
        <AdminMenuFlow label="Student actions" menu={<AdminOperationsMenu label="Student roster operations" triggerRef={addMenu} addAction={{label:"Add student",disabled:saving||accessDenied,onSelect:()=>open(null)}}>{null}</AdminOperationsMenu>}>
          {loading?<AdminLoading page>Loading students…</AdminLoading>:<AdminResultBadge>{matched+" of "+total+" students"}</AdminResultBadge>}
        </AdminMenuFlow>
        {listError&&(!roster||accessDenied)&&<AdminError page>{accessDenied?'You no longer have access to students':'Could not load students. Try reloading the app'}</AdminError>}
        {!loading&&roster!==undefined&&visible.length===0&&(!listError||!accessDenied)&&<AdminEmptyState page>{total===0?'No students yet':query?'No students match your filters':filter==='active'?'No active students':filter==='inactive'?'No inactive students':'No students match your filters'}</AdminEmptyState>}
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
        </Flex>:<Table.Root variant="surface" size="2">
          <caption className="admin-section-heading">Students</caption>
          <Table.Header><Table.Row><Table.ColumnHeaderCell>Student</Table.ColumnHeaderCell><Table.ColumnHeaderCell>Student ID</Table.ColumnHeaderCell><Table.ColumnHeaderCell>Graduation year</Table.ColumnHeaderCell><Table.ColumnHeaderCell>Status</Table.ColumnHeaderCell><Table.ColumnHeaderCell justify="end">Actions</Table.ColumnHeaderCell></Table.Row></Table.Header>
          <Table.Body>{visible.map(s=><AdminTableRow key={s.id}>
            <Table.RowHeaderCell>{identity(s)}</Table.RowHeaderCell>
            <Table.Cell>{s.externalId}</Table.Cell>
            <Table.Cell>{s.graduationYear??"—"}</Table.Cell>
            <Table.Cell>{status(s)}</Table.Cell>
            <Table.Cell justify="end">{editButton(s)}</Table.Cell>
          </AdminTableRow>)}</Table.Body>
        </Table.Root>)}
        {opening&&<AdminLoading>Loading student details…</AdminLoading>}
        {error&&editing===undefined&&<AdminError>{error}</AdminError>}
        <HistoryPagination page={page} busy={isFetching} hasNext={meta?.hasMore===true} onPage={setPage}/>
      </Grid>
    {!accessDenied&&editing!==undefined&&<AdminDialog formLayout id={editing?"student-edit-dialog":"student-add-dialog"} title={editing?"Edit student":"Add student"} onDismiss={()=>open(undefined)}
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
  const content=audit.isPending?<AdminLoading>Loading student history…</AdminLoading>:
    audit.isError?<Flex direction="column" gap="2" align="start">
    <AdminError>Could not load student history</AdminError>
    <AdminButton onClick={()=>void audit.refetch()}>Retry</AdminButton>
  </Flex>:
    !audit.data.logs.length?<AdminEmptyState>No student history yet</AdminEmptyState>:
    <Flex asChild direction="column" gap="3"><ul className="student-list" aria-label="Student change history">{audit.data.logs.map(a=><li key={a.id}><strong>{historyActionLabel(a.action)}</strong><small>{a.actor} · {new Date(a.occurredAt).toLocaleString()}</small><DataList.Root size="2" orientation="vertical">{fields.filter(([k])=>!a.before||a.before[k]!==a.after[k]).map(([k,label])=><DataList.Item key={k}><DataList.Label>{label}</DataList.Label><DataList.Value>{a.before&&<>{studentHistoryValue(k,a.before[k])} → </>}{studentHistoryValue(k,a.after[k])}</DataList.Value></DataList.Item>)}</DataList.Root></li>)}</ul></Flex>;
  return <>{content}<HistoryPagination page={page} busy={audit.isFetching} hasNext={audit.data?.hasMore} onPage={setPage}/></>;
}
