import {countedTitle} from './admin-format.js';
import { StudentIdentityTextField, studentIdentityFields } from '../../../packages/shared/ui/student-fields.js';
import {useMemo,useRef,useState,type FormEvent,type Dispatch,type SetStateAction} from 'react';
import { Flex, Heading, Table, Text } from '@radix-ui/themes';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import qrcode from 'qrcode-generator';
import {adminJson,mappedAdminError} from './admin-api.js';
import { AdminBadge, AdminCardActions, AdminDetails, AdminPageSection, AdminPageText, AdminAddButton, AdminButton, AdminLoading, AdminEmptyState, AdminError, AdminFormActions, AdminEvenControlForm, AdminEvenControlPanel, AdminRetryError, AdminStatusText, AdminTabPage, AdminTableRow, AdminTableTitleRow, AdminTextField, AdminTimestamp, AdminDataTable, AdminLeadingColumnHeader, AdminRowHeaderCell, AdminActionsColumnHeader, AdminRecordList, AdminRecordCard, AdminSubmitActions, AdminWrapText, useAdminAction, useCompactRecords, useWideRecords } from './admin-controls.js';
import {AdminDialog,AdminConfirmationDialog,useAdminConfirmation} from './admin-dialog.js';
import {canLeaveDraft} from '../../../packages/shared/src/browser-update.js';
import {AdminHistoryButton,HistoryPagination,AdminHistoryContent,AdminHistoryList,useAdminHistoryPage,type HistoryPage} from './admin-audit.js';
import {FormGraduationYearField} from '../../../packages/shared/ui/radix-form.js';
import {studentsResource} from './data-provider.js';
import {officialStudentName,potentialIdReuse,similarStudentName} from '../../../packages/shared/src/student-identity.js';
import {maxEnrollmentSessionDays} from '../../../packages/shared/src/enrollment-session.js';

const base='/api/v1/admin/enrollment';
const defaultDurationDays='1';
type Session={id:string;name:string;createdAt:string;expiresAt:string;closedAt:string|null};
type SessionWithCount=Session&{enrolledCount:number};
type OpenSession=Pick<SessionWithCount,'id'|'name'|'expiresAt'|'enrolledCount'>;
const openSessionsKey=['openEnrollmentSessions'] as const;
const enrollmentDataKey=['admin','enrollment-sessions'] as const;
type Draft={externalId:string;firstName:string;lastName:string;preferredName:string;graduationYear:string};
type Submission={id:string;sessionId:string;externalId:string|null;firstName:string;lastName:string;preferredName:string|null;
  graduationYear:number|null;reason:string;submittedAt:string;possibleMatches:{firstName:string|null;lastName:string|null;externalId:string}[];
  current:null|{id:string;externalId:string;firstName:string|null;lastName:string|null;preferredName:string|null;graduationYear:number|null;updatedAt:string;active:boolean}};
type History={id:string;sessionId:string;sessionName:string;firstName:string;lastName:string;status:string;submittedAt:string;reviewedAt:string|null};
type EnrollmentData={sessions:SessionWithCount[];pending:Submission[];activity:History[]};
const reasons:Record<string,string>={new:'New student',provisional:'Attendance exists but student details are missing',existing:'Changes to an existing student',
  inactive:'Inactive student',id_conflict:'ID may belong to a different student',possible_duplicate:'Possible duplicate name'};
const statuses:Record<string,string>={pending:'Needs review',enrolled:'Enrolled',unchanged:'No change',approved:'Approved',rejected:'Rejected'};
const errors:Record<string,string>={already_reviewed:'Another mentor already reviewed this request. Reload to see the decision.',
  duplicate_id:'That student ID belongs to another student. Use a different ID or reload to review the match.',
  stale_student:'The student’s details changed. Reload and review them before approving.',
  missing_current_year:'Check the existing student and add their graduation year before approving',
  active_id_conflict:'This ID belongs to an active student. Verify the student on the roster before approving.',
  matched_id_locked:'This request matches an existing student. Review the details without changing the student ID.',
  invalid_input:'Check the names, 7-digit student ID and graduation year',
  not_found:'That session or enrollment request is no longer available',
  forbidden:'You no longer have permission to manage enrollment'};

const enrollmentError=mappedAdminError(errors,'Could not complete enrollment. Try again.');
function request<T>(path:string,body?:unknown):Promise<T>{
  return adminJson<T>(base+path,{method:body===undefined?'GET':'POST',body,empty:'object',errorMessage:enrollmentError});
}
export function useOpenEnrollments(enabled:boolean){
  return useQuery({
    queryKey:openSessionsKey,
    queryFn:({signal})=>adminJson<{sessions:OpenSession[];pendingReviewCount:number}>(base+'/sessions/open',{signal,errorMessage:enrollmentError}),
    enabled,refetchInterval:30_000,refetchOnWindowFocus:true,retry:1,
  });
}
function draftFor(item:Submission):Draft{
  return {externalId:item.externalId??'',firstName:item.firstName,lastName:item.lastName,
    preferredName:item.preferredName??'',graduationYear:item.graduationYear?.toString()??''};
}
function qrImage(url:string){
  const qr=qrcode(0,'M');
  qr.addData(url);qr.make();
  const size=qr.getModuleCount(),scale=10;
  const canvas=document.createElement('canvas');canvas.width=canvas.height=(size+8)*scale;
  const ctx=canvas.getContext('2d')!;
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle='#000';
  for(let row=0;row<size;row++)for(let col=0;col<size;col++)if(qr.isDark(row,col))
    ctx.fillRect((col+4)*scale,(row+4)*scale,scale,scale);
  return canvas.toDataURL('image/png');
}
function ShareEnrollment({url,name,onBack}:{url:string;name:string;onBack:()=>void}){
  const png=useMemo(()=>qrImage(url),[url]);
  const [notice,setNotice]=useState('');
  async function copy(){
    try{await navigator.clipboard.writeText(url);setNotice('Link copied');}
    catch{setNotice('Select and copy the enrollment link below');}
  }
  async function share(){
    try{await navigator.share({title:'STARK Enrollment',url});}
    catch(e){if(!(e instanceof DOMException&&e.name==='AbortError'))setNotice('Could not share the link. Copy it instead.');}
  }
  return <Flex direction="column" gap="3">
    <Heading size="3">{name}</Heading>
    <Text size="2">Share only with students who should enroll. Replacing the link also replaces the QR code.</Text>
    <Flex justify="center"><img src={png} alt="Enrollment QR code" width="256" height="256" className="enrollment-qr"/></Flex>
    <AdminEvenControlPanel
      leading={<AdminButton onClick={()=>void copy()}>Copy link</AdminButton>}
      actions={<><AdminButton asChild><a href={png} download="stark-enrollment.png">Download QR code</a></AdminButton>
        {typeof navigator.share==='function'&&<AdminButton onClick={()=>void share()}>Share</AdminButton>}</>}
      feedback={notice&&<AdminStatusText>{notice}</AdminStatusText>}>
      <AdminTextField label="Enrollment link" readOnly value={url} onFocus={e=>e.target.select()}/>
    </AdminEvenControlPanel>
    <AdminFormActions><AdminButton onClick={onBack}>Close</AdminButton></AdminFormActions>
  </Flex>;
}
function ReviewFields({item,busy,onApprove,onReject,onBack}:{item:Submission;busy:boolean;
  onApprove:(draft:Draft)=>void;onReject:()=>void;onBack:()=>void}){
  const [draft,setDraft]=useState(()=>draftFor(item));
  const currentDetail=(key:keyof Draft)=>{
    if(!item.current)return undefined;
    const value=item.current[key];
    return 'Current: '+(value==null||value===''?'Not set':String(value));
  };
  const missingYear=Boolean(item.current?.firstName&&item.current.lastName&&item.current.graduationYear===null&&!similarStudentName(draft,item.current));
  const reassign=Boolean(item.current&&potentialIdReuse({...draft,graduationYear:draft.graduationYear?Number(draft.graduationYear):null},item.current));
  return <AdminEvenControlForm onSubmit={e=>{e.preventDefault();if(!missingYear&&(!reassign||!item.current?.active))onApprove(draft);}}
      data-reload-dirty={JSON.stringify(draft)!==JSON.stringify(draftFor(item))}
      header={<Flex direction="column" gap="2">
        <Text>{reasons[item.reason]??'Needs mentor review'}</Text>
        {item.possibleMatches.length>0&&<Text size="2">Possible matches: {item.possibleMatches.map(s=>officialStudentName(s)+' (ID '+s.externalId+')').join(', ')}. Check the roster before adding a student.</Text>}
        {item.current&&<Text size="2">Student status: {item.current.active?'Active':'Inactive'}. {missingYear?'Verify the existing student’s graduation year on the roster before approving.':reassign?(item.current.active?'Check this ID on the roster before approving.':'Approving adds a new student. The previous student keeps their attendance.'):'Approving updates details, not attendance.'}</Text>}
      </Flex>}
      leading={<AdminButton color="red" disabled={busy} onClick={onReject}>Reject</AdminButton>}
      actions={<AdminSubmitActions cancelDisabled={busy} onCancel={onBack} submitDisabled={busy||missingYear||(reassign&&Boolean(item.current?.active))||!draft.graduationYear}>{busy?'Saving…':'Approve'}</AdminSubmitActions>}>
      {studentIdentityFields.map(key=><StudentIdentityTextField key={key} field={key} labelDetail={currentDetail(key)} value={draft[key]} onChange={e=>setDraft(v=>({...v,[key]:e.target.value}))}
        readOnly={key==='externalId'&&Boolean(item.current)} disabled={busy}/>)}
      <FormGraduationYearField labelDetail={currentDetail('graduationYear')} required allowPast existingYears={[item.graduationYear,item.current?.graduationYear]}
        value={draft.graduationYear} disabled={busy} onValueChange={year=>setDraft(v=>({...v,graduationYear:year}))}/>
    </AdminEvenControlForm>;

}

function useEnrollmentManagement(){
  const queryClient=useQueryClient();
  const {busy,error,setError,run:runAction}=useAdminAction('enrollment',errors,'Could not confirm the enrollment change. Reload the app before trying again.');
  const {confirmation,requestConfirmation,clearConfirmation}=useAdminConfirmation();
  const list=useQuery({
    queryKey:enrollmentDataKey,
    queryFn:({signal})=>adminJson<EnrollmentData>(base+'/sessions',{signal,errorMessage:enrollmentError}),
    refetchInterval:30_000,retry:false,gcTime:0,refetchOnWindowFocus:true,
  });
  async function refresh(){
    await Promise.all([queryClient.invalidateQueries({queryKey:enrollmentDataKey}),
      queryClient.invalidateQueries({queryKey:openSessionsKey})]);
  }
  function run(action:()=>Promise<void>){
    if(!busy)void runAction(action);
  }
  return {list,busy,error,setError,run,confirmation,requestConfirmation,clearConfirmation,refresh,queryClient};
}

export function EnrollmentManagement({tokens,setTokens}:{tokens:Record<string,string>;setTokens:Dispatch<SetStateAction<Record<string,string>>>}){
  const compact=useCompactRecords();
  const {list,busy,error,setError,run,confirmation,requestConfirmation,clearConfirmation,refresh}=useEnrollmentManagement();
  const data=list.data;
  const [adding,setAdding]=useState(false);
  const [name,setName]=useState(''),[days,setDays]=useState(defaultDurationDays);
  const [sharing,setSharing]=useState<Session|null>(null);
  const addTrigger=useRef<HTMLButtonElement>(null);
  const dialogTrigger=useRef<HTMLElement|null>(null);
  function rememberTrigger(){
    dialogTrigger.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
  }
  function restoreFocus(){
    return dialogTrigger.current?.isConnected?dialogTrigger.current:addTrigger.current;
  }
  function startAdd(){
    if(!canLeaveDraft())return false;
    dialogTrigger.current=addTrigger.current;setName('');setDays(defaultDurationDays);setError('');setAdding(true);
  }
  function dismiss(){
    if(busy)return;
    // Sharing is read-only; dismissing it is intentional. Guard editable drafts.
    if(!sharing&&!canLeaveDraft())return;
    setAdding(false);setSharing(null);setName('');setDays(defaultDurationDays);setError('');
  }
  function openSession(e:FormEvent){
    e.preventDefault();
    run(async()=>{
      const result=await request<{session:Session;token:string}>('/sessions',{name:name.trim(),expiresInHours:Number(days)*24});
      setTokens(t=>({...t,[result.session.id]:result.token}));setName('');setDays(defaultDurationDays);setAdding(false);setSharing(result.session);
      await refresh();
    });
  }
  function showShare(session:Session){
    if(!canLeaveDraft())return;
    rememberTrigger();setError('');
    if(tokens[session.id]){setSharing(session);return;}
    requestConfirmation({title:'Replace enrollment link?',description:'Students can no longer use the old link or QR code',action:'Replace link',onConfirm:()=>run(async()=>{
      const result=await request<{token:string}>('/sessions/'+session.id+'/replace-link',{});
      setTokens(t=>({...t,[session.id]:result.token}));setSharing(session);
      await refresh();
    })});
  }
  function closeSession(session:Session){
    requestConfirmation({title:'Close '+session.name+'?',description:'Students can no longer enroll using this link. You can still review existing requests.',action:'Close session',danger:true,onConfirm:()=>run(async()=>{
      await request('/sessions/'+session.id+'/close',{});
      setTokens(t=>{const next={...t};delete next[session.id];return next;});
      await refresh();
    })});
  }
  const sessionStatus=(session:Session)=>session.closedAt?'Closed':Date.parse(session.expiresAt)<=Date.now()?'Expired':'Open';
  const statusBadge=(session:Session)=><AdminBadge color={sessionStatus(session)==='Open'?'jade':'gray'} size="1">{sessionStatus(session)}</AdminBadge>;
  const enrolledBadge=(session:SessionWithCount)=><AdminBadge color="jade">{session.enrolledCount} enrolled</AdminBadge>;
  const dateText=(session:Session)=><>{session.closedAt?'Closed':'Expires'} <AdminTimestamp value={session.closedAt??session.expiresAt}/></>;
  const sessionActions=(session:Session)=>sessionStatus(session)==='Open'&&<AdminCardActions>
    <AdminButton size="2" disabled={busy} onClick={()=>closeSession(session)}>Close session</AdminButton>
    <AdminButton size="2" disabled={busy} onClick={()=>showShare(session)}>{tokens[session.id]?'Share enrollment':'Replace link'}</AdminButton>
  </AdminCardActions>;
  const shareUrl=sharing&&tokens[sharing.id]?new URL('/enrollment/#'+tokens[sharing.id],location.origin).href:null;
  const dialogOpen=adding||!!shareUrl;
  const table=!!data&&!compact&&data.sessions.length>0;
  const title=countedTitle('Sessions',data?.sessions.length);
  const add=<AdminAddButton ref={addTrigger} busy={busy} disabled={!data} onClick={startAdd}>Add session</AdminAddButton>;
  return <AdminTabPage title="Enrollment" aria-label="Enrollment management" data-reload-busy={busy} data-reload-dirty={(adding&&(!!name||days!==defaultDurationDays))||!!sharing||!!confirmation}>
      <AdminPageText>Open a session and share the QR code or link with students. Review requests in Pending.</AdminPageText>
      {!dialogOpen&&error&&<AdminError page>{error}</AdminError>}
      {list.isError&&<AdminRetryError page onRetry={()=>void list.refetch()}>Could not load enrollment</AdminRetryError>}
      {!data&&list.isPending&&<AdminLoading page>Loading enrollment…</AdminLoading>}
      <AdminPageSection label="Enrollment sessions" title={table?undefined:title} menu={table?undefined:add}>
          {data&&(data.sessions.length===0?<AdminEmptyState page>No enrollment sessions yet</AdminEmptyState>:compact?
            <AdminRecordList label="Sessions">
              {data.sessions.map(session=><AdminRecordCard key={session.id}>
                <Flex direction="column" gap="2">
                  <Flex justify="between" align="start" gap="2"><AdminWrapText weight="medium">{session.name}</AdminWrapText>{statusBadge(session)}</Flex>
                  <Flex justify="between" align="center" gap="2" wrap="wrap">
                    <Text size="2" color="gray">{dateText(session)}</Text>{enrolledBadge(session)}
                  </Flex>
                  {sessionActions(session)}
                </Flex>
              </AdminRecordCard>)}
            </AdminRecordList>:<AdminDataTable caption="Sessions">
              <Table.Header><AdminTableTitleRow title={title} columns={5} trailing={add}/><AdminTableRow><AdminLeadingColumnHeader>Name</AdminLeadingColumnHeader><Table.ColumnHeaderCell>Status</Table.ColumnHeaderCell>
                <Table.ColumnHeaderCell>Enrolled</Table.ColumnHeaderCell><Table.ColumnHeaderCell>Date</Table.ColumnHeaderCell>
                <AdminActionsColumnHeader/></AdminTableRow></Table.Header>
              <Table.Body>{data.sessions.map(session=><AdminTableRow key={session.id}>
                <AdminRowHeaderCell><AdminWrapText>{session.name}</AdminWrapText></AdminRowHeaderCell>
                <Table.Cell>{statusBadge(session)}</Table.Cell><Table.Cell>{enrolledBadge(session)}</Table.Cell>
                <Table.Cell><Text color="gray">{dateText(session)}</Text></Table.Cell><Table.Cell>{sessionActions(session)}</Table.Cell>
              </AdminTableRow>)}</Table.Body>
            </AdminDataTable>)}
        </AdminPageSection>
      {dialogOpen&&<AdminDialog id="enrollment-dialog" formLayout={adding}
        title={adding?'Add session':'Share enrollment'} onDismiss={dismiss} restoreFocus={restoreFocus}>
        {adding?<AdminEvenControlForm onSubmit={openSession}
          data-reload-dirty={!!name||days!==defaultDurationDays} data-reload-busy={busy}
          actions={<AdminSubmitActions cancelDisabled={busy} onCancel={dismiss} submitDisabled={busy}>{busy?'Opening…':'Open session'}</AdminSubmitActions>}>
          <AdminTextField label="Session name" placeholder="January roster" maxLength={100} required value={name} disabled={busy} onChange={e=>setName(e.target.value)}/>
          <AdminTextField label="Link valid for (days)" type="number" min={1} max={maxEnrollmentSessionDays} step={1} required value={days} disabled={busy} onChange={e=>setDays(e.target.value)}/>
        </AdminEvenControlForm>:
          shareUrl&&sharing?<ShareEnrollment url={shareUrl} name={sharing.name} onBack={dismiss}/>:null}
        {error&&<AdminError>{error}</AdminError>}
      </AdminDialog>}
      {confirmation&&<AdminConfirmationDialog id="enrollment-action-confirmation" confirmation={confirmation} onDismiss={clearConfirmation} busy={busy}/>}
  </AdminTabPage>;
}

export function EnrollmentReviews(){
  const wide=useWideRecords();
  const {list,busy,error,setError,run,confirmation,requestConfirmation,clearConfirmation,refresh,queryClient}=useEnrollmentManagement();
  const data=list.data;
  const rows=data?.pending??[];
  const [selected,setSelected]=useState<Submission|null>(null);
  const historyTrigger=useRef<HTMLButtonElement>(null);
  const dialogTrigger=useRef<HTMLElement|null>(null);
  function rememberTrigger(){
    dialogTrigger.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
  }
  function restoreFocus(){
    return dialogTrigger.current?.isConnected?dialogTrigger.current:historyTrigger.current;
  }
  function dismiss(){
    if(busy||!canLeaveDraft())return;
    setSelected(null);setError('');
  }
  function startReview(item:Submission){
    if(!canLeaveDraft())return;
    rememberTrigger();setError('');setSelected(item);
  }
  function decide(item:Submission,draft:Draft|null){
    if(!draft){requestConfirmation({title:'Reject this enrollment request?',description:'No roster details will be changed',action:'Reject',danger:true,onConfirm:()=>decideConfirmed(item,null)});return;}
    decideConfirmed(item,draft);
  }
  function decideConfirmed(item:Submission,draft:Draft|null){
    run(async()=>{
      await request('/submissions/'+item.id+'/review',draft?{decision:'approve',
        expectedStudentId:item.current?.id??null,expectedUpdatedAt:item.current?.updatedAt??null,
        externalId:draft.externalId.trim(),firstName:draft.firstName.trim(),lastName:draft.lastName.trim(),
        preferredName:draft.preferredName.trim()||null,graduationYear:Number(draft.graduationYear),
      }:{decision:'reject'});
      await Promise.all([refresh(),queryClient.invalidateQueries({queryKey:[studentsResource]})]);
      setSelected(null);
    });
  }
  const sessionNames=new Map(data?.sessions.map(s=>[s.id,s.name]));
  const reviewAction=(item:Submission)=><AdminButton size="2" disabled={busy} onClick={()=>startReview(item)}>Review</AdminButton>;
  const table=wide&&!list.isPending&&!list.isError&&rows.length>0;
  const title=countedTitle('Enrollment reviews',list.isPending||list.isError?undefined:rows.length);
  const menu=<AdminHistoryButton title="Enrollment history" disabled={busy} triggerRef={historyTrigger}><EnrollmentHistory/></AdminHistoryButton>;
  return <div data-reload-busy={busy} data-reload-dirty={!!confirmation}>
      <AdminPageSection label="Enrollment reviews" title={table?undefined:title} menu={table?undefined:menu}>
      {list.isPending&&!list.isError?<AdminLoading page>Loading enrollment reviews…</AdminLoading>:
        list.isError?<AdminRetryError page onRetry={()=>void list.refetch()}>Could not load enrollment reviews</AdminRetryError>:
        rows.length===0?<AdminEmptyState page>No enrollment requests to review</AdminEmptyState>:null}
      {!selected&&error&&<AdminError page>{error}</AdminError>}
      {!list.isError&&rows.length>0&&(!table?
            <AdminRecordList label="Enrollment submissions">
              {rows.map(item=><AdminRecordCard key={item.id}>
                <Flex direction="column" gap="2">
                  <AdminWrapText weight="medium">{officialStudentName(item)}</AdminWrapText>
                  <Text size="2" color="gray">{reasons[item.reason]??'Needs mentor review'}</Text>
                  <Text size="2" color="gray">{sessionNames.get(item.sessionId)??'Enrollment session'}</Text>
                  <AdminCardActions>{reviewAction(item)}</AdminCardActions>
                </Flex>
              </AdminRecordCard>)}
            </AdminRecordList>:<AdminDataTable caption="Enrollment submissions">
              <Table.Header><AdminTableTitleRow title={title} columns={4} trailing={menu}/><AdminTableRow><AdminLeadingColumnHeader>Student</AdminLeadingColumnHeader><Table.ColumnHeaderCell>Reason</Table.ColumnHeaderCell>
                <Table.ColumnHeaderCell>Session</Table.ColumnHeaderCell><AdminActionsColumnHeader/></AdminTableRow></Table.Header>
              <Table.Body>{rows.map(item=><AdminTableRow key={item.id}>
                <AdminRowHeaderCell><AdminWrapText>{officialStudentName(item)}</AdminWrapText></AdminRowHeaderCell>
                <Table.Cell>{reasons[item.reason]??'Needs mentor review'}</Table.Cell>
                <Table.Cell><AdminWrapText>{sessionNames.get(item.sessionId)??'Enrollment session'}</AdminWrapText></Table.Cell>
                <Table.Cell justify="end">{reviewAction(item)}</Table.Cell>
              </AdminTableRow>)}</Table.Body>
            </AdminDataTable>)}
      </AdminPageSection>

      {selected&&<AdminDialog id="enrollment-review-dialog" formLayout title="Review enrollment" onDismiss={dismiss} restoreFocus={restoreFocus}>
        <ReviewFields key={selected.id} item={selected} busy={busy} onApprove={d=>decide(selected,d)}
          onReject={()=>decide(selected,null)} onBack={dismiss}/>
        {error&&<AdminError>{error}</AdminError>}
      </AdminDialog>}
      {confirmation&&<AdminConfirmationDialog id="enrollment-review-confirmation" confirmation={confirmation} onDismiss={clearConfirmation} busy={busy}/>}
  </div>;
}

function EnrollmentHistory(){
  const {history,page,setPage}=useAdminHistoryPage(['admin','enrollment-history'],
    (page,signal)=>adminJson<HistoryPage<History>>(base+'/history?page='+page,{signal,errorMessage:enrollmentError}));
  return <Flex direction="column" gap="3" role="region" aria-label="Enrollment history entries">
    <AdminHistoryContent history={history} subject="enrollment">
      {entries=><AdminHistoryList entries={entries} label="Enrollment history" renderEntry={item=><AdminDetails compactLabels fields={[
        ['Student',officialStudentName(item)],
        ['Session',item.sessionName],
        ['Status',statuses[item.status]??item.status],
        ['Submitted',<AdminTimestamp value={item.submittedAt} full/>],
        !!item.reviewedAt&&['Reviewed',<AdminTimestamp value={item.reviewedAt} full/>],
      ]}/>}/>}
    </AdminHistoryContent>
    <HistoryPagination page={page} busy={history.isFetching} hasNext={history.data?.hasMore} onPage={setPage}/>
  </Flex>;
}
