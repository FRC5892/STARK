import {isStudentSort, type StudentSort} from '@stark/shared';
import { StudentIdentityTextField, type StudentIdentityField } from '../../../packages/shared/ui/student-fields.js';
import { historyActionLabel,studentHistoryValue } from './history-language.js';
import { useAdminFilter } from './admin-filters.js';
import { Flex, Grid, Table, Text } from '@radix-ui/themes';
import { useAdminInfo } from './admin-notifications.js';
import { AdminCardActions, AdminRecordCard, AdminPageText, AdminDetails, AdminPageSection, AdminAddButton, AdminTableTitleRow, AdminLoading, AdminEmptyState, AdminEvenControlForm, AdminError, AdminBinaryControl, AdminEditButton, AdminRecordIdentity, AdminTableRow, AdminSelectField, AdminTextField, adminFilterLayoutProps, AdminDataTable, AdminRowHeaderCell, AdminActionsColumnHeader, AdminSortColumnHeader, AdminRecordList, AdminStatusBadge, AdminSubmitActions, useWideRecords } from './admin-controls.js';
import { useQueryClient } from '@tanstack/react-query';
import { AdminHistoryButton, HistoryPagination, AdminHistoryContent, AdminHistoryList, useAdminHistoryPage, type HistoryPage } from './admin-audit.js';
import { AdminDialog } from './admin-dialog.js';
import { useRef, useState, type FormEvent } from 'react';
import { studentsResource, useStudentPage } from './data-provider.js';
import { canLeaveDraft } from '../../../packages/shared/src/browser-update.js';
import { adminJson,adminFailure } from './admin-api.js';
import { FormGraduationYearField, FormFieldHint } from '../../../packages/shared/ui/radix-form.js';
import {displayStudentName as name} from '../../../packages/shared/src/student-identity.js';
import {type ReportRange,defaultRange,validDate,validStoredRange,ReportDateField} from './admin-date.js';
import {AdminTimestamp,countedTitle,countLabel,displayDayRange,ReportDate,formatReportHours} from './admin-format.js';
import {AttendanceHoursScaleHeader,AttendanceHoursBarCell,validHoursMaximum} from './attendance-hours-bar.js';
import {AttendanceHistoryButton} from './attendance-history.js';
import {HoursFilterMenu,HoursFilterBadges,defaultHoursBounds,validHoursBounds,type HoursFilters} from './hours-report-filters.js';
import {useMediaQuery} from './use-media-query.js';
import './students.css';

type StudentFields = {externalId:string;firstName:string|null;lastName:string|null;preferredName:string|null;graduationYear:number|null;active:boolean};
type Student = StudentFields & {id:string;updatedAt:string;idSlot?:string|null};
type StudentAttendance={completedMs:number;approvedMs:number;totalMs:number;pendingCount:number;meetingCount:number;sessionCount:number;lastAttendedDay:string|null};
type StudentRow=Student&Partial<StudentAttendance>;
const hours=(value:number|undefined)=>typeof value==='number'?formatReportHours(value):'—';
const participation=(s:StudentRow)=>s.meetingCount===undefined||s.sessionCount===undefined?'—':<Text>
  <Text wrap="nowrap">{countLabel(s.meetingCount,'meeting')} ·</Text>{' '}<Text wrap="nowrap">{countLabel(s.sessionCount,'session')}</Text>
</Text>;
const lastAttended=(s:StudentRow)=>validDate(s.lastAttendedDay)?<ReportDate value={s.lastAttendedDay}/>:'—';
type Draft = Omit<StudentFields,'firstName'|'lastName'|'preferredName'|'graduationYear'> & {firstName:string;lastName:string;preferredName:string;graduationYear:string};
type Audit = {id:string;action:string;occurredAt:string;actor:string;before:StudentFields|null;after:StudentFields};
const empty:Draft={externalId:'',firstName:'',lastName:'',preferredName:'',graduationYear:'',active:true};
const fields: [keyof StudentFields,string][]=[['externalId','Student ID'],['firstName','First name'],['lastName','Last name'],['preferredName','Preferred first name'],['graduationYear','Graduation year'],['active','Student status']];
function toDraft(s:Student):Draft {
  return {externalId:s.externalId,firstName:s.firstName??'',lastName:s.lastName??'',preferredName:s.preferredName??'',graduationYear:s.graduationYear?.toString()??'',active:s.active};
}
const messages:Record<string,string>={duplicate_id:'This ID belongs to another student. Edit that student instead.',id_released:'Enter a different student ID before activating this student',stale_student:'This student’s details changed. Cancel and reload before editing again.',provisional_id_locked:'Fill in the student’s details without changing the student ID',invalid_input:'Check the student ID, names and graduation year',forbidden:'You no longer have permission to manage students',not_authenticated:'Your sign-in expired. Sign in again.'};

export function StudentManagement({accountId}:{accountId:string}) {
  const queryClient=useQueryClient();
  const [saving,setSaving]=useState(false);
  const [opening,setOpening]=useState(false);
  const [page,setPage]=useState(1);
  const [editing,setEditing]=useState<Student|null|undefined>(undefined);
  const [draft,setDraft]=useState<Draft>(empty);
  const [search,setSearch]=useAdminFilter(accountId,'students.search',()=>'',(value):value is string=>typeof value==='string');
  const [filter,setFilter]=useAdminFilter(accountId,'students.status',()=>'active',(value):value is string=>value==='active'||value==='inactive'||value==='all');
  const [sort,setSort]=useAdminFilter<StudentSort>(accountId,'students.sort',()=>'name',isStudentSort);
  const [range,setRange]=useAdminFilter(accountId,'hours.range',defaultRange,validStoredRange);
  const [rangeDraft,setRangeDraft]=useState(range);
  const [dateError,setDateError]=useState('');
  const [bounds,setBounds]=useAdminFilter(accountId,'hours.bounds',defaultHoursBounds,validHoursBounds);
  const filters:HoursFilters={...bounds,sort};
  const rangeDirty=rangeDraft.from!==range.from||rangeDraft.to!==range.to;
  const {records:roster,meta,isFetching,error:listError,accessDenied,loading}=useStudentPage<StudentRow>({
    search:search.trim(),status:filter,sort,attendance:{...range,minHours:bounds.min||undefined,maxHours:bounds.max||undefined}
  },page);
  const students=roster??[];
  const updateSort=(value:StudentSort)=>{setPage(1);setSort(value);};
  function updateRange(next:ReportRange){
    setRangeDraft(next);
    if(!validDate(next.from)||!validDate(next.to)||next.from>next.to){setDateError('Choose a valid date range');return;}
    setDateError('');
    if(next.from!==range.from||next.to!==range.to){setPage(1);setRange(next);}
  }
  function applyHoursFilters(next:HoursFilters){
    if(next.sort!==sort||next.min!==bounds.min||next.max!==bounds.max){setSort(next.sort);setBounds({min:next.min,max:next.max});setPage(1);}
  }
  const sortable={sort,onSort:updateSort};
  const total=typeof meta?.total==='number'?meta.total:0,matched=typeof meta?.matched==='number'?meta.matched:0;
  const [error,setError]=useState('');
  const showInfo=useAdminInfo();
  const compact=!useWideRecords();
  const wideDetails=useMediaQuery('(min-width: 1100px)');
  const roomForBars=useMediaQuery('(min-width: 1280px)');
  const maxTotalMs=roomForBars&&validHoursMaximum(meta?.maxTotalMs)?meta.maxTotalMs:null;
  const editorTrigger=useRef<HTMLElement|null>(null);
  const addTrigger=useRef<HTMLButtonElement>(null);
  const baseline=editing?toDraft(editing):empty;
  const dirty=editing!==undefined&&JSON.stringify(draft)!==JSON.stringify(baseline);
  function open(student:Student|null|undefined) {
    if(!canLeaveDraft())return false;
    if(student===null)editorTrigger.current=addTrigger.current;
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
    }catch(cause){setError(adminFailure(cause,messages,'Could not load student details. Try again.'));}
    finally{setOpening(false);}
  }
  async function save(e:FormEvent) {
    e.preventDefault();
    if(saving||isFetching||accessDenied||!draft.graduationYear)return;
    setError('');setSaving(true);
    try {
      const payload={...draft,preferredName:draft.preferredName.trim()||null,graduationYear:Number(draft.graduationYear)};
      const editPayload={...payload,expectedUpdatedAt:editing?.updatedAt};
      // Wait for STARK to confirm the audit-backed write; do not apply optimistic edits.
      const {student}=await adminJson<{student:Student}>(editing?'/api/v1/admin/students/'+encodeURIComponent(editing.id):'/api/v1/admin/students',{method:editing?'PATCH':'POST',body:editing?editPayload:payload});
      if(!student)throw new Error('Missing student response');
      setEditing(undefined);setDraft(empty);
      await queryClient.invalidateQueries({queryKey:[studentsResource]});
      showInfo(editing?'Student updated':'Student added');
    }catch(cause){
      setError(adminFailure(cause,messages,'Could not confirm the save. Reload the app before trying again.'));
    }finally{setSaving(false);}
  }
  function field(key:StudentIdentityField) {
    return <StudentIdentityTextField field={key} value={draft[key]} data-reload-value={baseline[key]} onChange={e=>setDraft(d=>({...d,[key]:e.target.value}))}
        disabled={saving||(key==='externalId'&&editing?.firstName===null)} autoComplete="off"/>;
  }
  const submitLabel=editing?(saving?'Saving…':'Save'):(saving?'Adding…':'Add');
  const rosterForm = <AdminEvenControlForm onSubmit={save} header={editing?.idSlot===null?<Text size="2">This ID now belongs to another student. Enter a new ID to reactivate.</Text>:undefined} beforeActions={error&&<AdminError>{error}</AdminError>}
      actions={<AdminSubmitActions cancelDisabled={saving} onCancel={()=>open(undefined)} submitDisabled={saving||isFetching||accessDenied||!draft.graduationYear||(!dirty&&!!editing)}>{submitLabel}</AdminSubmitActions>}>
      {field('externalId')}
      {field('firstName')}
      {field('lastName')}
      <Flex direction="column">
        {field('preferredName')}
        <FormFieldHint>{draft.preferredName.trim()&&<small className="stark-wrap-anywhere">Display name: <strong>{name(draft)}</strong></small>}</FormFieldHint>
        <FormGraduationYearField required allowPast existingYears={[editing?.graduationYear,...students.map(s=>s.graduationYear)]} value={draft.graduationYear} disabled={saving} onValueChange={year=>setDraft(d=>({...d,graduationYear:year}))}/>
      </Flex>
      <AdminBinaryControl label="Student status" layout="field" onLabel="Active" offLabel="Inactive" checked={draft.active} disabled={saving} onCheckedChange={active=>setDraft(d=>({...d,active}))} />
    </AdminEvenControlForm>;
  const query=search.trim().toLocaleLowerCase();
  const visible=students;
  const table=!compact&&(visible.length>0||loading);
  const title=countedTitle("Students",loading||!roster?undefined:matched+" of "+total);
  const add=<AdminAddButton ref={addTrigger} busy={saving} disabled={accessDenied} onClick={()=>open(null)}>Add student</AdminAddButton>;
  const columns=6+Number(wideDetails)+Number(maxTotalMs!==null);
  const status=(s:Student)=><AdminStatusBadge state={s.active?"active":"inactive"}/>;
  const identity=(s:Student)=><AdminRecordIdentity name={name(s)||<AdminStatusBadge state="incomplete"/>} details={[
    s.preferredName&&s.preferredName!==s.firstName&&<>Official name: {s.firstName} {s.lastName}</>,
    <><Text wrap="nowrap">{s.idSlot===null?'Previous ID: ':'ID: '}{s.externalId}</Text>{s.graduationYear&&<> · <Text wrap="nowrap">Class of {s.graduationYear}</Text></>}</>,
  ]}/>;
  const editButton=(s:Student)=><AdminEditButton target={(name(s)||"Student details missing")+" ("+s.externalId+")"} disabled={saving||opening||accessDenied} onClick={()=>void openExisting(s)}/>;
  const actions=(s:Student)=><><AttendanceHistoryButton studentId={s.id} studentName={name(s)||'Student details missing'} range={range}/>{editButton(s)}</>;
  const hoursCell=(s:StudentRow)=><Flex direction="column" align="end" gap="1">
    <Text weight="bold" wrap="nowrap">{hours(s.totalMs)}</Text>
    {s.completedMs!==undefined&&s.approvedMs!==undefined&&<Flex gap="1" wrap="wrap" justify="end"><Text color="gray" size="1" wrap="nowrap">{hours(s.completedMs)} recorded</Text><Text color="gray" size="1" wrap="nowrap">{hours(s.approvedMs)} approved</Text></Flex>}
  </Flex>;
  return <Grid asChild gap="6"><section className="students" data-reload-busy={saving||opening} data-reload-dirty={dirty} aria-label="Student roster">
    <h2 className="admin-section-heading">Students</h2>
      <Grid className="student-list-area" columns="minmax(0, 1fr)" gap="4" align="start" minWidth="0">
        <Grid {...adminFilterLayoutProps} className="student-filters" role="group" aria-label="Student filters">
          <ReportDateField label="From" value={rangeDraft.from} onChange={event=>updateRange({...rangeDraft,from:event.target.value})}/>
          <ReportDateField label="To" value={rangeDraft.to} onChange={event=>updateRange({...rangeDraft,to:event.target.value})}/>
          <AdminTextField className="student-search" label="Search students" type="search" value={search} maxLength={200} onChange={e=>{setPage(1);setSearch(e.target.value);}} placeholder="Name or ID" />
          <AdminSelectField label="Status" id="student-status-filter" value={filter} onValueChange={value=>{setPage(1);setFilter(value);}}><option value="active">Active</option><option value="inactive">Inactive</option><option value="all">All students</option></AdminSelectField>
          <Flex className="student-extra-filters" justify="end" align="end"><HoursFilterMenu filters={filters} onApply={applyHoursFilters}/></Flex>
        </Grid>
        {dateError&&<AdminError>{dateError}</AdminError>}
        <HoursFilterBadges filters={filters} showSort={sort!=='name'}/>
        {rangeDirty&&<AdminPageText weight="medium">Showing {displayDayRange(range.from,range.to)}</AdminPageText>}
        <AdminPageSection label="Student results" title={table?undefined:title} menu={table?undefined:add}>
        {loading&&<AdminLoading page>Loading students…</AdminLoading>}
        {listError&&(!roster||accessDenied)&&<AdminError page>{accessDenied?'You no longer have access to students':'Could not load students. Try reloading the app.'}</AdminError>}
        {!loading&&roster!==undefined&&visible.length===0&&(!listError||!accessDenied)&&<AdminEmptyState page reason={total===0?'roster':query||bounds.min||bounds.max?'search':filter==='active'?'active':filter==='inactive'?'inactive':'filtered'}>{total===0?'No students yet':query||bounds.min||bounds.max?'No students match your filters':filter==='active'?'No active students':filter==='inactive'?'No inactive students':'No students match your filters'}</AdminEmptyState>}
        {(visible.length>0||table)&&(compact?<AdminRecordList label="Students">
          {visible.map(s=><AdminRecordCard key={s.id} aria-label={name(s)||'Student details missing'}>
            <Flex direction="column" gap="3">
              <Flex justify="between" align="start" gap="2">{identity(s)}{status(s)}</Flex>
              <Flex align="center" justify="between" gap="2"><Text size="2" weight="medium">Total hours</Text>{hoursCell(s)}</Flex>
              <AdminDetails orientation="horizontal" fields={[
                ['Meetings & sessions',participation(s)],['Missed checkouts',s.pendingCount??'—'],['Last attended',lastAttended(s)],
              ]}/>
              <AdminCardActions>{actions(s)}</AdminCardActions>
            </Flex>
          </AdminRecordCard>)}
        </AdminRecordList>:<AdminDataTable caption="Students">
          <Table.Header><AdminTableTitleRow title={title} columns={columns} trailing={add}/><AdminTableRow>
            <AdminSortColumnHeader {...sortable} leading label="Student" ascending="name" descending="name-desc"/>
            <AdminSortColumnHeader {...sortable} label="Status" ascending="status" descending="status-desc"/>
            <AdminSortColumnHeader {...sortable} label="Hours" ascending="total-asc" descending="total-desc" first="descending" justify="end"/>
            {maxTotalMs!==null&&<AttendanceHoursScaleHeader max={maxTotalMs}/>}
            <AdminSortColumnHeader {...sortable} label="Missed checkouts" ascending="pending-asc" descending="pending-desc" first="descending" justify="end"/>
            <AdminSortColumnHeader {...sortable} label="Participation" ascending="participation-asc" descending="participation-desc" first="descending"/>
            {wideDetails&&<AdminSortColumnHeader {...sortable} label="Last attended" ascending="date-asc" descending="date-desc" first="descending"/>}
            <AdminActionsColumnHeader/>
          </AdminTableRow></Table.Header>
          <Table.Body>{visible.map(s=><AdminTableRow key={s.id}>
            <AdminRowHeaderCell>{identity(s)}</AdminRowHeaderCell>
            <Table.Cell>{status(s)}</Table.Cell>
            <Table.Cell justify="end">{hoursCell(s)}</Table.Cell>
            {maxTotalMs!==null&&<AttendanceHoursBarCell value={s.totalMs??0} max={maxTotalMs}/>}
            <Table.Cell justify="end">{s.pendingCount??'—'}</Table.Cell>
            <Table.Cell><Flex direction="column" gap="1">{participation(s)}{!wideDetails&&<Text color="gray" size="1">{lastAttended(s)==='—'?'No attendance':<>Last: {lastAttended(s)}</>}</Text>}</Flex></Table.Cell>
            {wideDetails&&<Table.Cell><Text wrap="nowrap">{lastAttended(s)}</Text></Table.Cell>}
            <Table.Cell justify="end"><Flex justify="end" gap="2" wrap="nowrap">{actions(s)}</Flex></Table.Cell>
          </AdminTableRow>)}</Table.Body>
        </AdminDataTable>)}
        </AdminPageSection>
        {opening&&<AdminLoading>Loading student details…</AdminLoading>}
        {error&&editing===undefined&&<AdminError>{error}</AdminError>}
        <HistoryPagination page={page} busy={isFetching} hasNext={meta?.hasMore===true} onPage={setPage}/>
      </Grid>
    {!accessDenied&&editing!==undefined&&<AdminDialog formLayout id={editing?"student-edit-dialog":"student-add-dialog"} title={editing?"Edit student":"Add student"} onDismiss={()=>open(undefined)}
      restoreFocus={()=>editorTrigger.current?.isConnected?editorTrigger.current:addTrigger.current??document.getElementById("student-status-filter")}
      titleActions={editing?<AdminHistoryButton key={editing.id} title="Student history" description={name(editing)||"Student details missing"} disabled={saving}>
          <StudentHistory studentId={editing.id}/>
        </AdminHistoryButton>:undefined}>
      {rosterForm}
    </AdminDialog>}
  </section></Grid>;
}

function StudentHistory({studentId}:{studentId:string}){
  const {history:audit,page,setPage}=useAdminHistoryPage(['admin','student-history',studentId],
    (page,signal)=>adminJson<HistoryPage<Audit>>('/api/v1/admin/students/'+studentId+'/audit?page='+page,{signal}));
  const content=<AdminHistoryContent history={audit} subject="student">
    {entries=><AdminHistoryList entries={entries} label="Student change history" native separate={false} renderEntry={a=><><strong>{historyActionLabel(a.action)}</strong><small>{a.actor} · <AdminTimestamp value={a.occurredAt} full/></small><AdminDetails size="2" orientation="vertical" fields={fields.filter(([k])=>!a.before||a.before[k]!==a.after[k]).map(([k,label])=>
      [label,<>{a.before&&<>{studentHistoryValue(k,a.before[k])} → </>}{studentHistoryValue(k,a.after[k])}</>] as const)}/></>}/>}
  </AdminHistoryContent>;

  return <>{content}<HistoryPagination page={page} busy={audit.isFetching} hasNext={audit.data?.hasMore} onPage={setPage}/></>;
}
