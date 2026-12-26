import {useMemo,useRef,useState,type FormEvent,type Dispatch,type SetStateAction} from 'react';
import {Badge,Card,Flex,Heading,Separator,Table,Text} from '@radix-ui/themes';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import qrcode from 'qrcode-generator';
import {adminJson,mappedAdminError,adminFailure} from './admin-api.js';
import {AdminPageText,AdminMenuFlow,AdminButton,AdminLoading,AdminEmptyState,AdminError,AdminFormActions,AdminEvenControlForm,AdminEvenControlPanel,AdminPrimaryButton,AdminTableRow,AdminTextField,AdminTimestamp} from './admin-controls.js';
import {AdminDialog,AdminConfirmationDialog,useAdminConfirmation} from './admin-dialog.js';
import {useMediaQuery} from './use-media-query.js';
import {canLeaveDraft} from '../../../packages/shared/src/browser-update.js';
import {AdminHistoryMenu,AuditRecordDetails,HistoryPagination,type HistoryPage} from './admin-audit.js';
import {FormGraduationYearField} from '../../../packages/shared/ui/radix-form.js';
import {studentsResource} from './data-provider.js';
import {officialStudentName,studentIdPattern,studentIdMaxLength} from '../../../packages/shared/src/student-identity.js';

const base='/api/v1/admin/enrollment';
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
const reasons:Record<string,string>={provisional:'Student ID already has attendance but is missing student details',existing:'Changes to an existing student',
  inactive:'Inactive student',possible_duplicate:'Possible duplicate name'};
const statuses:Record<string,string>={pending:'Needs review',enrolled:'Enrolled',unchanged:'No change',approved:'Approved',rejected:'Rejected'};
const errors:Record<string,string>={already_reviewed:'Another mentor already reviewed this request. Reload to see the decision',
  duplicate_id:'That student ID belongs to another student. Use a different ID or reload to review the match',
  stale_student:'The student’s details changed. Reload and review them before approving',
  matched_id_locked:'This request matches an existing student. Review the details without changing the student ID',
  invalid_input:'Check the name, numeric student ID, and graduation year',
  not_found:'That session or enrollment request is no longer available',
  forbidden:'You no longer have permission to manage enrollment'};

const enrollmentError=mappedAdminError(errors,'Could not complete enrollment. Try again');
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
    catch(e){if(!(e instanceof DOMException&&e.name==='AbortError'))setNotice('Could not share the link. Copy it instead');}
  }
  return <Flex direction="column" gap="3">
    <Heading size="3">{name}</Heading>
    <Text size="2">Share this link only with students who should enroll. Replacing the link also replaces the QR code</Text>
    <Flex justify="center"><img src={png} alt="Enrollment QR code" width="256" height="256" className="enrollment-qr"/></Flex>
    <AdminEvenControlPanel
      leading={<AdminButton onClick={()=>void copy()}>Copy link</AdminButton>}
      actions={<><AdminButton asChild><a href={png} download="stark-enrollment.png">Download QR code</a></AdminButton>
        {typeof navigator.share==='function'&&<AdminButton onClick={()=>void share()}>Share</AdminButton>}</>}
      feedback={notice&&<Text role="status" size="2">{notice}</Text>}>
      <AdminTextField label="Enrollment link" readOnly value={url} onFocus={e=>e.target.select()}/>
    </AdminEvenControlPanel>
    <AdminFormActions><AdminButton onClick={onBack}>Close</AdminButton></AdminFormActions>
  </Flex>;
}
function ReviewFields({item,busy,onApprove,onReject,onBack}:{item:Submission;busy:boolean;
  onApprove:(draft:Draft)=>void;onReject:()=>void;onBack:()=>void}){
  const [draft,setDraft]=useState(()=>draftFor(item));
  const keys=[['externalId','Student ID'],['firstName','First name'],['lastName','Last name'],
    ['preferredName','Preferred first name (optional)'],['graduationYear','Graduation year']] as const;
  const currentDetail=(key:keyof Draft)=>{
    if(!item.current)return undefined;
    const value=item.current[key];
    return 'Current: '+(value==null||value===''?'Not set':String(value));
  };
  return <AdminEvenControlForm onSubmit={e=>{e.preventDefault();onApprove(draft);}}
      data-reload-dirty={JSON.stringify(draft)!==JSON.stringify(draftFor(item))}
      header={<Flex direction="column" gap="2">
        <Text>{reasons[item.reason]??'Needs mentor review'}</Text>
        {item.possibleMatches.length>0&&<Text size="2">Possible matches: {item.possibleMatches.map(s=>officialStudentName(s)+' (ID '+s.externalId+')').join(', ')}. Check the roster before adding a student</Text>}
        {item.current&&<Text size="2">Student status: {item.current.active?'Active':'Inactive'}. Approving updates the student’s details without changing attendance</Text>}
      </Flex>}
      leading={<AdminButton color="red" disabled={busy} onClick={onReject}>Reject</AdminButton>}
      actions={<><AdminButton disabled={busy} onClick={onBack}>Cancel</AdminButton>
        <AdminPrimaryButton type="submit" disabled={busy}>{busy?'Saving…':'Approve'}</AdminPrimaryButton></>}>
      {keys.map(([key,label])=>key==='graduationYear'?
        <FormGraduationYearField key={key} labelDetail={currentDetail(key)} required allowPast existingYears={[item.graduationYear,item.current?.graduationYear]}
          value={draft.graduationYear} disabled={busy} onValueChange={year=>setDraft(v=>({...v,graduationYear:year}))}/>:
        <AdminTextField key={key} label={label} labelDetail={currentDetail(key)} value={draft[key]} onChange={e=>setDraft(v=>({...v,[key]:e.target.value}))}
          inputMode={key==='externalId'?'numeric':undefined} pattern={key==='externalId'?studentIdPattern:undefined}
          maxLength={key==='externalId'?studentIdMaxLength:100} required={key!=='preferredName'}
          readOnly={key==='externalId'&&Boolean(item.current)} disabled={busy}/>)}
    </AdminEvenControlForm>;

}

export function EnrollmentManagement({tokens,setTokens}:{tokens:Record<string,string>;setTokens:Dispatch<SetStateAction<Record<string,string>>>}){
  const queryClient=useQueryClient();
  const compact=useMediaQuery('(max-width: 699px)');
  const [busy,setBusy]=useState(false);
  const {confirmation,requestConfirmation,clearConfirmation}=useAdminConfirmation();
  const list=useQuery({
    queryKey:enrollmentDataKey,
    queryFn:({signal})=>adminJson<EnrollmentData>(base+'/sessions',{signal,errorMessage:enrollmentError}),
    refetchInterval:30_000,retry:false,gcTime:0,refetchOnWindowFocus:true,
  });
  const data=list.data;
  const [error,setError]=useState('');
  const [adding,setAdding]=useState(false);
  const [name,setName]=useState(''),[hours,setHours]=useState('24');
  const [sharing,setSharing]=useState<Session|null>(null);
  const [selected,setSelected]=useState<Submission|null>(null);
  const addTrigger=useRef<HTMLButtonElement>(null);
  const dialogTrigger=useRef<HTMLElement|null>(null);
  function rememberTrigger(){
    dialogTrigger.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
  }
  function restoreFocus(){
    return dialogTrigger.current?.isConnected?dialogTrigger.current:addTrigger.current;
  }
  async function refresh(){
    await Promise.all([queryClient.invalidateQueries({queryKey:enrollmentDataKey}),
      queryClient.invalidateQueries({queryKey:openSessionsKey})]);
  }
  function run(action:()=>Promise<void>){
    if(busy)return;
    setBusy(true);setError('');
    void action().catch(e=>setError(adminFailure(e,errors,'Could not confirm the enrollment change. Reload the app before trying again'))).finally(()=>setBusy(false));
  }
  function startAdd(){
    if(!canLeaveDraft())return false;
    dialogTrigger.current=addTrigger.current;setName('');setHours('24');setError('');setAdding(true);
  }
  function dismiss(){
    if(busy)return;
    // Sharing is read-only; dismissing it is intentional. Guard editable drafts.
    if(!sharing&&!canLeaveDraft())return;
    setAdding(false);setSelected(null);setSharing(null);setName('');setHours('24');setError('');
  }
  function openSession(e:FormEvent){
    e.preventDefault();
    run(async()=>{
      const result=await request<{session:Session;token:string}>('/sessions',{name:name.trim(),expiresInHours:Number(hours)});
      setTokens(t=>({...t,[result.session.id]:result.token}));setName('');setHours('24');setAdding(false);setSharing(result.session);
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
    requestConfirmation({title:'Close '+session.name+'?',description:'Students can no longer enroll using this link. You can still review existing requests',action:'Close session',danger:true,onConfirm:()=>run(async()=>{
      await request('/sessions/'+session.id+'/close',{});
      setTokens(t=>{const next={...t};delete next[session.id];return next;});
      await refresh();
    })});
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
  const sessionStatus=(session:Session)=>session.closedAt?'Closed':Date.parse(session.expiresAt)<=Date.now()?'Expired':'Open';
  const statusBadge=(session:Session)=><Badge color={sessionStatus(session)==='Open'?'jade':'gray'} size="1" radius="full">{sessionStatus(session)}</Badge>;
  const enrolledBadge=(session:SessionWithCount)=><Badge color="jade" radius="full">{session.enrolledCount} enrolled</Badge>;
  const dateText=(session:Session)=><>{session.closedAt?'Closed':'Expires'} <AdminTimestamp value={session.closedAt??session.expiresAt}/></>;
  const sessionActions=(session:Session)=>sessionStatus(session)==='Open'&&<Flex justify="end" gap="2" wrap="wrap">
    <AdminButton size="2" disabled={busy} onClick={()=>closeSession(session)}>Close session</AdminButton>
    <AdminButton size="2" disabled={busy} onClick={()=>showShare(session)}>{tokens[session.id]?'Share enrollment':'Replace link'}</AdminButton>
  </Flex>;
  const reviewAction=(item:Submission)=><AdminButton size="2" disabled={busy} onClick={()=>startReview(item)}>Review</AdminButton>;
  const shareUrl=sharing&&tokens[sharing.id]?new URL('/enrollment/#'+tokens[sharing.id],location.origin).href:null;
  const dialogOpen=adding||!!selected||!!shareUrl;
  return <Flex asChild direction="column" gap="4">
    <section aria-label="Enrollment management" data-reload-busy={busy} data-reload-dirty={(adding&&(!!name||hours!=='24'))||!!sharing||!!confirmation}>
      <h2 className="admin-section-heading">Enrollment</h2>
      <AdminMenuFlow label="Enrollment actions" menu={<AdminHistoryMenu title="Enrollment history" label="Enrollment actions menu" disabled={busy} menuRef={addTrigger} addAction={{label:"Add session",disabled:busy||!data,onSelect:startAdd}}>
          <EnrollmentHistory/>
        </AdminHistoryMenu>}>
        <AdminPageText>Open a session and share its QR code so students can enroll on their phones</AdminPageText>
      </AdminMenuFlow>
      {!dialogOpen&&error&&<AdminError page>{error}</AdminError>}
      {list.isError&&<Flex direction="column" gap="2" align="start"><AdminError page>Could not load enrollment. Try reloading the app</AdminError>
        <AdminButton onClick={()=>void list.refetch()}>Retry</AdminButton></Flex>}
      {!data&&list.isPending&&<AdminLoading page>Loading enrollment…</AdminLoading>}
      {data&&<Flex asChild direction="column" gap="3"><section aria-label="Enrollment reviews">
      <Heading as="h3" size="3" className="admin-page-copy">Needs review</Heading>
      {data.pending.length===0?<AdminEmptyState page>Nothing to review</AdminEmptyState>:compact?
            <Flex direction="column" gap="3" role="list" aria-label="Enrollment submissions">
              {data.pending.map(item=><Card key={item.id} size="2" variant="surface" role="listitem">
                <Flex direction="column" gap="2">
                  <Text weight="medium" style={{overflowWrap:'anywhere'}}>{officialStudentName(item)}</Text>
                  <Text size="2" color="gray">{reasons[item.reason]??'Needs mentor review'}</Text>
                  <Text size="2" color="gray">{sessionNames.get(item.sessionId)??'Enrollment session'}</Text>
                  <Flex justify="end">{reviewAction(item)}</Flex>
                </Flex>
              </Card>)}
            </Flex>:<Table.Root variant="surface" size="2">
              <caption className="admin-section-heading">Enrollment submissions</caption>
              <Table.Header><Table.Row><Table.ColumnHeaderCell>Student</Table.ColumnHeaderCell><Table.ColumnHeaderCell>Reason</Table.ColumnHeaderCell>
                <Table.ColumnHeaderCell>Session</Table.ColumnHeaderCell><Table.ColumnHeaderCell justify="end">Actions</Table.ColumnHeaderCell></Table.Row></Table.Header>
              <Table.Body>{data.pending.map(item=><AdminTableRow key={item.id} align="start">
                <Table.RowHeaderCell><Text style={{overflowWrap:'anywhere'}}>{officialStudentName(item)}</Text></Table.RowHeaderCell>
                <Table.Cell>{reasons[item.reason]??'Needs mentor review'}</Table.Cell>
                <Table.Cell><Text style={{overflowWrap:'anywhere'}}>{sessionNames.get(item.sessionId)??'Enrollment session'}</Text></Table.Cell>
                <Table.Cell justify="end">{reviewAction(item)}</Table.Cell>
              </AdminTableRow>)}</Table.Body>
            </Table.Root>}
      </section></Flex>}
      {data&&<Flex asChild direction="column" gap="3"><section aria-label="Enrollment sessions">
          <Heading as="h3" size="3" className="admin-page-copy">Sessions</Heading>
          {data.sessions.length===0?<AdminEmptyState page>No enrollment sessions yet</AdminEmptyState>:compact?
            <Flex direction="column" gap="3" role="list" aria-label="Sessions">
              {data.sessions.map(session=><Card key={session.id} size="2" variant="surface" role="listitem">
                <Flex direction="column" gap="2">
                  <Flex justify="between" align="start" gap="2"><Text weight="medium" style={{overflowWrap:'anywhere'}}>{session.name}</Text>{statusBadge(session)}</Flex>
                  <Flex justify="between" align="center" gap="2" wrap="wrap">
                    <Text size="2" color="gray">{dateText(session)}</Text>{enrolledBadge(session)}
                  </Flex>
                  {sessionActions(session)}
                </Flex>
              </Card>)}
            </Flex>:<Table.Root variant="surface" size="2">
              <caption className="admin-section-heading">Sessions</caption>
              <Table.Header><Table.Row><Table.ColumnHeaderCell>Session</Table.ColumnHeaderCell><Table.ColumnHeaderCell>Status</Table.ColumnHeaderCell>
                <Table.ColumnHeaderCell>Enrolled</Table.ColumnHeaderCell><Table.ColumnHeaderCell>Date</Table.ColumnHeaderCell>
                <Table.ColumnHeaderCell justify="end">Actions</Table.ColumnHeaderCell></Table.Row></Table.Header>
              <Table.Body>{data.sessions.map(session=><AdminTableRow key={session.id} align="start">
                <Table.RowHeaderCell><Text style={{overflowWrap:'anywhere'}}>{session.name}</Text></Table.RowHeaderCell>
                <Table.Cell>{statusBadge(session)}</Table.Cell><Table.Cell>{enrolledBadge(session)}</Table.Cell>
                <Table.Cell><Text color="gray">{dateText(session)}</Text></Table.Cell><Table.Cell>{sessionActions(session)}</Table.Cell>
              </AdminTableRow>)}</Table.Body>
            </Table.Root>}
        </section></Flex>}
      {dialogOpen&&<AdminDialog id="enrollment-dialog" formLayout={adding||!!selected}
        title={adding?'Add session':selected?'Review enrollment':'Share enrollment'} onDismiss={dismiss} restoreFocus={restoreFocus}>
        {adding?<AdminEvenControlForm onSubmit={openSession}
          data-reload-dirty={!!name||hours!=='24'} data-reload-busy={busy}
          actions={<><AdminButton disabled={busy} onClick={dismiss}>Cancel</AdminButton><AdminPrimaryButton type="submit" disabled={busy}>{busy?'Opening…':'Open session'}</AdminPrimaryButton></>}>
          <AdminTextField label="Session name" placeholder="January roster" maxLength={100} required value={name} disabled={busy} onChange={e=>setName(e.target.value)}/>
          <AdminTextField label="Expires in hours" type="number" min={1} max={168} step={1} required value={hours} disabled={busy} onChange={e=>setHours(e.target.value)}/>
        </AdminEvenControlForm>:selected?<ReviewFields key={selected.id} item={selected} busy={busy} onApprove={d=>decide(selected,d)}
          onReject={()=>decide(selected,null)} onBack={dismiss}/>:
          shareUrl&&sharing?<ShareEnrollment url={shareUrl} name={sharing.name} onBack={dismiss}/>:null}
        {error&&<AdminError>{error}</AdminError>}
      </AdminDialog>}
      {confirmation&&<AdminConfirmationDialog id="enrollment-action-confirmation" confirmation={confirmation} onDismiss={clearConfirmation} busy={busy}/>}
    </section>
  </Flex>;
}

function EnrollmentHistory(){
  const [page,setPage]=useState(1);
  const history=useQuery({
    queryKey:['admin','enrollment-history',page],
    queryFn:({signal})=>adminJson<HistoryPage<History>>(base+'/history?page='+page,{signal,errorMessage:enrollmentError}),
    retry:false,gcTime:0,refetchOnWindowFocus:false,refetchOnReconnect:false,
  });
  return <Flex direction="column" gap="3" role="region" aria-label="Enrollment history entries">
            {history.isPending?<AdminLoading>Loading enrollment history…</AdminLoading>:
            history.isError?<Flex direction="column" align="start" gap="2"><AdminError>Could not load enrollment history</AdminError><AdminButton onClick={()=>void history.refetch()}>Retry</AdminButton></Flex>:
            history.data.logs.length===0?<AdminEmptyState>No enrollment history yet</AdminEmptyState>:
              <Flex direction="column" gap="3" role="list" aria-label="Enrollment history">
                {history.data.logs.map((item,index)=><Flex key={item.id} direction="column" gap="3" role="listitem">
                  {index>0&&<Separator size="4"/>}
                  <AuditRecordDetails fields={[
                    ['Student',officialStudentName(item)],
                    ['Session',item.sessionName],
                    ['Status',statuses[item.status]??item.status],
                    ['Submitted',new Date(item.submittedAt).toLocaleString()],
                    ...(item.reviewedAt?[['Reviewed',new Date(item.reviewedAt).toLocaleString()] as const]:[]),
                  ]}/>
                </Flex>)}
              </Flex>}
            <HistoryPagination page={page} busy={history.isFetching} hasNext={history.data?.hasMore} onPage={setPage}/>
          </Flex>;
}
