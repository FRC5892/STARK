import {useEffect,useMemo,useState,type FormEvent} from 'react';
import {Badge,Card,Flex,Heading,Separator,Text} from '@radix-ui/themes';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import qrcode from 'qrcode-generator';
import {adminJson,mappedAdminError} from './admin-api.js';
import {AdminButton,AdminLoading,AdminEmptyState,AdminError,AdminFormActions, AdminFormFields,AdminPrimaryButton,AdminTextField} from './admin-controls.js';
import {AdminDialog,AdminConfirmationDialog,useAdminConfirmation} from './admin-dialog.js';
import {AdminHistoryMenu,AuditRecordDetails,HistoryPagination,type HistoryPage} from './admin-audit.js';
import {FormGraduationYearField} from '../../../packages/shared/ui/radix-form.js';
import {studentsResource} from './data-provider.js';
import {officialStudentName,studentIdPattern,studentIdMaxLength} from '../../../packages/shared/src/student-identity.js';

const base='/api/v1/admin/enrollment';
type Session={id:string;name:string;createdAt:string;expiresAt:string;closedAt:string|null};
type SessionWithCount=Session&{enrolledCount:number};
type OpenSession=Pick<SessionWithCount,'id'|'name'|'expiresAt'|'enrolledCount'>;
const openSessionsKey=['openEnrollmentSessions'] as const;
type Draft={externalId:string;firstName:string;lastName:string;preferredName:string;graduationYear:string};
type Submission={id:string;sessionId:string;externalId:string|null;firstName:string;lastName:string;preferredName:string|null;
  graduationYear:number|null;reason:string;submittedAt:string;possibleMatches:{firstName:string|null;lastName:string|null;externalId:string}[];
  current:null|{id:string;externalId:string;firstName:string|null;lastName:string|null;preferredName:string|null;graduationYear:number|null;updatedAt:string;active:boolean}};
type History={id:string;sessionId:string;sessionName:string;firstName:string;lastName:string;status:string;submittedAt:string;reviewedAt:string|null};
type EnrollmentData={sessions:SessionWithCount[];pending:Submission[];activity:History[]};
const reasons:Record<string,string>={provisional:'ID already has attendance, but no roster details',existing:'Changes to an existing student',
  inactive:'Inactive student',possible_duplicate:'Possible duplicate name'};
const statuses:Record<string,string>={pending:'Needs review',enrolled:'Enrolled',unchanged:'No change',approved:'Approved',rejected:'Rejected'};
const errors:Record<string,string>={already_reviewed:'Another mentor already reviewed this submission. Refresh to see the decision',
  duplicate_id:'That ID belongs to another student. Use an unused ID or refresh to review a new match',
  stale_student:'The roster record changed. Refresh and review the latest details before approving',
  matched_id_locked:'This submission is linked to an existing student ID. Review that record without changing its ID',
  invalid_input:'Check the name, numeric student ID, and graduation year',
  not_found:'That session or submission is no longer available',
  forbidden:'You no longer have permission to manage enrollment'};

const enrollmentError=mappedAdminError(errors,'Could not complete the enrollment request. Try again');
function request<T>(path:string,body?:unknown):Promise<T>{
  return adminJson<T>(base+path,{method:body===undefined?'GET':'POST',body,empty:'object',errorMessage:enrollmentError});
}
export function useOpenEnrollments(enabled:boolean){
  return useQuery({
    queryKey:openSessionsKey,
    queryFn:()=>request<{sessions:OpenSession[];pendingReviewCount:number}>('/sessions/open'),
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
    catch(e){if(!(e instanceof DOMException&&e.name==='AbortError'))setNotice('Could not open Share. Copy the link instead');}
  }
  return <Flex direction="column" gap="3">
    <Heading size="3">{name}</Heading>
    <Text size="2">Share this link only with students who should enroll. Creating a replacement later invalidates this QR</Text>
    <Flex justify="center"><img src={png} alt="Enrollment QR code" width="256" height="256" className="enrollment-qr"/></Flex>
    <AdminTextField label="Enrollment link" readOnly value={url} onFocus={e=>e.target.select()}/>
    <Flex gap="3" wrap="wrap">
      <AdminButton onClick={()=>void copy()}>Copy link</AdminButton>
      <AdminButton asChild><a href={png} download="stark-enrollment.png">Download PNG</a></AdminButton>
      {typeof navigator.share==='function'&&<AdminButton onClick={()=>void share()}>Share</AdminButton>}
    </Flex>
    {notice&&<Text role="status" size="2">{notice}</Text>}
    <AdminFormActions><AdminButton onClick={onBack}>Back to sessions</AdminButton></AdminFormActions>
  </Flex>;
}
function ReviewFields({item,busy,onApprove,onReject,onBack}:{item:Submission;busy:boolean;
  onApprove:(draft:Draft)=>void;onReject:()=>void;onBack:()=>void}){
  const [draft,setDraft]=useState(()=>draftFor(item));
  const keys=[['externalId','Student ID'],['firstName','First name'],['lastName','Last name'],
    ['preferredName','Preferred first name (optional)'],['graduationYear','Graduation year']] as const;
  return <form onSubmit={e=>{e.preventDefault();onApprove(draft);}}>
    <Flex direction="column" gap="3" data-reload-dirty={JSON.stringify(draft)!==JSON.stringify(draftFor(item))}>
      <Text>{reasons[item.reason]??'Mentor review required'}</Text>
      {item.possibleMatches.length>0&&<Text size="2">Possible existing students: {item.possibleMatches.map(s=>officialStudentName(s)+' (ID '+s.externalId+')').join(', ')}. Compare the roster before creating a new record</Text>}
      {item.current&&<Text size="2">Current roster record: {item.current.active?'Active':'Inactive'}. Approval updates this record without changing attendance</Text>}
      <AdminFormFields>
        {keys.map(([key,label])=><Flex key={key} direction="column" gap="1">
          {item.current&&<Text size="1" color="gray">Current {label.toLowerCase()}: {item.current[key]??'Not set'}</Text>}
          {key==='graduationYear'?<FormGraduationYearField required allowPast existingYears={[item.graduationYear,item.current?.graduationYear]}
            value={draft.graduationYear} disabled={busy} onValueChange={year=>setDraft(v=>({...v,graduationYear:year}))}/>:
            <AdminTextField label={label} value={draft[key]} onChange={e=>setDraft(v=>({...v,[key]:e.target.value}))}
            inputMode={key==='externalId'?'numeric':undefined} pattern={key==='externalId'?studentIdPattern:undefined}
            maxLength={key==='externalId'?studentIdMaxLength:100} required={key!=='preferredName'}
            readOnly={key==='externalId'&&Boolean(item.current)} disabled={busy}/>}
        </Flex>)}
      </AdminFormFields>
      <AdminFormActions leading={<AdminButton color="red" disabled={busy} onClick={onReject}>Reject</AdminButton>}>
        <AdminButton disabled={busy} onClick={onBack}>Back</AdminButton>
        <AdminPrimaryButton type="submit" disabled={busy}>{busy?'Saving…':'Approve'}</AdminPrimaryButton>
      </AdminFormActions>
    </Flex>
  </form>;
}

export function EnrollmentManagement({open,onDismiss,restoreFocus,reviewFirst=false}:{open:boolean;onDismiss:()=>void;restoreFocus:()=>HTMLElement|null|undefined;reviewFirst?:boolean}){
  const queryClient=useQueryClient();
  const [busy,setBusy]=useState(false);
  const {confirmation,requestConfirmation,clearConfirmation}=useAdminConfirmation();
  const [data,setData]=useState<EnrollmentData|null>(null),[error,setError]=useState('');
  const [name,setName]=useState(''),[hours,setHours]=useState('24');
  const [sharing,setSharing]=useState<Session|null>(null),[tokens,setTokens]=useState<Record<string,string>>({});
  const [selected,setSelected]=useState<Submission|null>(null);
  async function read(){setData(await request('/sessions'));}
  function run(action:()=>Promise<void>){
    setBusy(true);setError('');
    void action().catch(e=>setError(e instanceof Error?e.message:'Enrollment request failed')).finally(()=>setBusy(false));
  }
  useEffect(()=>{if(open)run(read);},[open]);
  function dismiss(){if(!busy){onDismiss();setSelected(null);setSharing(null);}}
  function openSession(e:FormEvent){
    e.preventDefault();
    run(async()=>{
      const result=await request<{session:Session;token:string}>('/sessions',{name:name.trim(),expiresInHours:Number(hours)});
      setTokens(t=>({...t,[result.session.id]:result.token}));setName('');setSharing(result.session);
      await Promise.all([read(),queryClient.invalidateQueries({queryKey:openSessionsKey})]);
    });
  }
  function showShare(session:Session){
    if(tokens[session.id]){setSharing(session);return;}
    requestConfirmation({title:'Replace enrollment link?',description:'The old link and QR will stop accepting submissions',action:'Replace link',onConfirm:()=>run(async()=>{
      const result=await request<{token:string}>('/sessions/'+session.id+'/replace-link',{});
      setTokens(t=>({...t,[session.id]:result.token}));setSharing(session);
    })});
  }
  function closeSession(session:Session){
    requestConfirmation({title:'Close '+session.name+'?',description:'Its link stops accepting submissions, but pending reviews remain',action:'Close session',danger:true,onConfirm:()=>run(async()=>{await request('/sessions/'+session.id+'/close',{});await Promise.all([read(),queryClient.invalidateQueries({queryKey:openSessionsKey})]);})});
  }
  function decide(item:Submission,draft:Draft|null){
    if(!draft){requestConfirmation({title:'Reject this enrollment request?',description:'No roster details will be changed',action:'Reject',danger:true,onConfirm:()=>decideConfirmed(item,null)});return;}
    decideConfirmed(item,draft);
  }
  function decideConfirmed(item:Submission,draft:Draft|null){
    if(busy)return;
    run(async()=>{
      await request('/submissions/'+item.id+'/review',draft?{decision:'approve',
        expectedStudentId:item.current?.id??null,expectedUpdatedAt:item.current?.updatedAt??null,
        externalId:draft.externalId.trim(),firstName:draft.firstName.trim(),lastName:draft.lastName.trim(),
        preferredName:draft.preferredName.trim()||null,graduationYear:Number(draft.graduationYear),
      }:{decision:'reject'});
      setSelected(null);
      await Promise.all([read(),queryClient.invalidateQueries({queryKey:[studentsResource]}),queryClient.invalidateQueries({queryKey:openSessionsKey})]);
    });
  }
  const sessionNames=new Map(data?.sessions.map(s=>[s.id,s.name]));
  const reviews=<Flex direction="column" gap="3">
        <Heading size="3">Needs review</Heading>
        {data&&data.pending.length===0?<AdminEmptyState>Nothing to review</AdminEmptyState>:data?.pending.map(item=>
          <Card key={item.id} size="2" variant="surface"><Flex direction="column" gap="2">
            <Text weight="medium">{officialStudentName(item)}</Text>
            <Text size="2" color="gray">{reasons[item.reason]??'Mentor review required'}</Text>
            <Text size="2" color="gray">{sessionNames.get(item.sessionId)??'Enrollment session'}</Text>
            <Flex justify="end"><AdminButton disabled={busy} onClick={()=>setSelected(item)}>Review</AdminButton></Flex>
          </Flex></Card>)}
  </Flex>;
  const shareUrl=sharing&&tokens[sharing.id]?new URL('/enrollment/#'+tokens[sharing.id],location.origin).href:null;
  return open?<><AdminDialog id="enrollment-dialog" title={sharing?'Share enrollment':selected?'Review enrollment':'Enrollment'} onDismiss={dismiss} restoreFocus={restoreFocus}>
      <Flex direction="column" gap="3" data-reload-busy={busy} data-reload-dirty={!!name||hours!=='24'||Boolean(sharing)||!!confirmation}>
      {shareUrl&&sharing?<ShareEnrollment url={shareUrl} name={sharing.name} onBack={()=>setSharing(null)}/>:
      selected?<ReviewFields key={selected.id} item={selected} busy={busy} onApprove={d=>decide(selected,d)}
        onReject={()=>decide(selected,null)} onBack={()=>{setSelected(null);setError('');}}/>:
      <>
        {data&&<Flex justify="end"><AdminHistoryMenu title="Enrollment history" label="Enrollment actions menu" disabled={busy}>
          <EnrollmentHistory/>
        </AdminHistoryMenu></Flex>}
        {reviewFirst&&reviews}
        <form onSubmit={openSession}>
          <Flex direction="column" gap="3">
            <Heading size="3">Open a session</Heading>
            <AdminFormFields>
              <AdminTextField label="Session name" placeholder="January roster" maxLength={100} required value={name} disabled={busy} onChange={e=>setName(e.target.value)}/>
              <AdminTextField label="Expires in hours" type="number" min={1} max={168} step={1} required value={hours} disabled={busy} onChange={e=>setHours(e.target.value)}/>
            </AdminFormFields>
            <AdminFormActions><AdminPrimaryButton type="submit" disabled={busy}>Open session</AdminPrimaryButton></AdminFormActions>
          </Flex>
        </form>
        <Heading size="3">Sessions</Heading>
        {!data?(busy?<AdminLoading>Loading enrollment…</AdminLoading>:error?null:<AdminEmptyState>Could not load enrollment</AdminEmptyState>):
          data.sessions.length===0?<AdminEmptyState>No enrollment links yet</AdminEmptyState>:
          data.sessions.map(session=>{
            const status=session.closedAt?'Closed':Date.parse(session.expiresAt)<=Date.now()?'Expired':'Open';
            return <Card key={session.id} size="2" variant="surface">
              <Flex direction="column" gap="2">
                <Flex direction="column" gap="0">
                  <Flex justify="between" gap="2"><Text weight="medium">{session.name}</Text><Badge color={status==='Open'?'jade':'gray'}>{status}</Badge></Flex>
                  <Flex justify="between" align="center" gap="2" wrap="wrap">
                    <Text size="2" color="gray">{status==='Closed'?'Closed':'Expires'} {new Date(session.closedAt??session.expiresAt).toLocaleString()}</Text>
                    <Badge color="jade" radius="full">{session.enrolledCount} enrolled</Badge>
                  </Flex>
                </Flex>
                {status==='Open'&&<Flex justify="end" gap="3" wrap="wrap">
                  <AdminButton disabled={busy} onClick={()=>closeSession(session)}>Close session</AdminButton>
                  <AdminButton disabled={busy} onClick={()=>showShare(session)}>{tokens[session.id]?'Share enrollment':'Replace link'}</AdminButton>
                </Flex>}
              </Flex>
            </Card>;
          })}
        {!reviewFirst&&reviews}

        <AdminFormActions><AdminButton disabled={busy} onClick={()=>run(read)}>Refresh</AdminButton>
          <AdminButton disabled={busy} onClick={dismiss}>Done</AdminButton></AdminFormActions>
      </>}
      {error&&<AdminError>{error}</AdminError>}
      </Flex>
    </AdminDialog>{confirmation&&<AdminConfirmationDialog id="enrollment-action-confirmation" confirmation={confirmation} onDismiss={clearConfirmation} busy={busy}/>}</>:null;
}

function EnrollmentHistory(){
  const [page,setPage]=useState(1);
  const history=useQuery({
    queryKey:['admin','enrollment-history',page],
    queryFn:({signal})=>adminJson<HistoryPage<History>>(base+'/history?page='+page,{signal,errorMessage:enrollmentError}),
    retry:false,gcTime:0,refetchOnWindowFocus:false,refetchOnReconnect:false,
  });
  return <Flex direction="column" gap="3" role="region" aria-label="Recent enrollment activity">
            {history.isPending?<AdminLoading>Loading enrollment history</AdminLoading>:
            history.isError?<Flex direction="column" align="start" gap="2"><AdminError>Could not load enrollment history</AdminError><AdminButton onClick={()=>void history.refetch()}>Retry</AdminButton></Flex>:
            history.data.logs.length===0?<AdminEmptyState>No enrollment activity yet</AdminEmptyState>:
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
