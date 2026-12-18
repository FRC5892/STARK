import { AdminButton, AdminCheckbox, AdminSelectField, AdminTextField } from './admin-controls.js';
import { AddDialog } from './add-dialog.js';
import { TabRefreshButton } from './refresh-icon.js';
import { useEffect, useState, type FormEvent } from 'react';
import { HttpError, useCreate, useGetList, useUpdate } from 'react-admin';
import { adminAccountsResource, adminListOptions, isAdminAccessError } from './data-provider.js';
import './staff.css';
import { appFetch, canLeaveDraft } from '../../../packages/shared/src/browser-update.js';

type Role = 'MENTOR' | 'SYSTEM_ADMIN';
type AdminAccount = {id:string; email:string; displayName:string|null; role:Role; active:boolean; bound:boolean};
type Audit = {id:string; actorId:string; targetUserId:string; action:string; occurredAt:string};

const messages:Record<string,string> = {
  already_exists:'An admin account with this email already exists.',
  last_admin:'Keep at least one active system administrator who has signed in.',
  invalid_input:'Check the email address and role.',
  forbidden:'You no longer have permission to manage admin accounts.',
  not_authenticated:'Your session has ended. Sign in again.',
  not_found:'This admin account was not found.',
};

async function readSecurityAudit():Promise<{logs:Audit[]}> {
  const response=await appFetch('/api/v1/admin/security-logs',{credentials:'same-origin',cache:'no-store'});
  if (response.status === 401 || response.status === 403) {
    // Refresh the authenticated shell and discard privileged data.
    location.reload();
  }
  if (!response.ok) {
    const result = await response.json().catch(()=>({}));
    throw new Error(messages[result.error] || 'Request failed. Please retry.');
  }
  return await response.json() as {logs:Audit[]};
}

function AdminAccountRow({user, ownId, busy, save}:{user:AdminAccount;ownId:string;busy:boolean;save:(id:string,role:Role,active:boolean)=>void}) {
  const [role,setRole] = useState(user.role);
  const [active,setActive] = useState(user.active);
  useEffect(()=>{setRole(user.role);setActive(user.active);},[user.role,user.active]);
  const changed = role !== user.role || active !== user.active;
  return <li className="staff-card stark-panel" data-reload-dirty={changed}>
    <div className="staff-identity"><strong>{user.displayName || user.email}</strong>{user.displayName && <small>{user.email}</small>}{user.id===ownId && <small>You</small>}</div>
    <div className="staff-status"><small>Status</small>{!user.active?'Disabled':user.bound?'Active':'Awaiting first sign-in'}</div>
    <AdminSelectField label="Role" aria-label={'Role for '+user.email} data-reload-value={user.role} value={role} disabled={busy} onChange={e=>setRole(e.target.value as Role)}>
      <option value="MENTOR">Mentor</option><option value="SYSTEM_ADMIN">System administrator</option></AdminSelectField>
    <AdminCheckbox label="Enabled" data-reload-value={String(user.active)} checked={active} disabled={busy} onChange={e=>setActive(e.target.checked)} />
    <AdminButton aria-label={'Save access for '+user.email} type="button" disabled={busy||!changed} onClick={()=>{
      if (window.confirm('Save access changes for '+user.email+'?')) save(user.id,role,active);
    }}>Save</AdminButton>
  </li>;
}

export function AdminAccountsManagement({ownId}:{ownId:string}) {
  const {data:cachedAccounts,isFetching,error:listError,refetch}=useGetList<AdminAccount>(adminAccountsResource,{},adminListOptions);
  const [createAccount,createState]=useCreate<Pick<AdminAccount,'email'|'role'>,Error,AdminAccount>(
    adminAccountsResource,{}, {mutationMode:'pessimistic'},
  );
  const [updateAccount,updateState]=useUpdate<AdminAccount>(adminAccountsResource,{}, {mutationMode:'pessimistic'});
  const accessDenied=isAdminAccessError(listError);
  const accounts=accessDenied?undefined:cachedAccounts;
  const users=accounts??[];
  const loaded=accounts!==undefined;
  const [logs,setLogs] = useState<Audit[]>([]);
  const [showLogs,setShowLogs] = useState(false);
  const [showAdd,setShowAdd] = useState(false);
  const [email,setEmail] = useState('');
  const [role,setRole] = useState<Role>('MENTOR');
  const [actionBusy,setActionBusy] = useState(false);
  const changingData=actionBusy||createState.isPending||updateState.isPending;
  const busy=isFetching||changingData||accessDenied;
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [feedbackArea,setFeedbackArea] = useState<'approve'|'accounts'|'audit'>('accounts');
  async function refreshAudit() {
    if(showLogs)setLogs((await readSecurityAudit()).logs);
  }
  async function refresh() {
    await refetch({throwOnError:true,cancelRefetch:false});
    await refreshAudit();
  }
  async function run(area:typeof feedbackArea, action:()=>Promise<void>) {
    setFeedbackArea(area);setActionBusy(true);setError('');setNotice('');
    try {await action();}
    catch(e){setError(e instanceof HttpError?messages[e.message]||'Request failed. Please retry.':e instanceof Error?e.message:'Request failed.');}
    finally{setActionBusy(false);}
  }
  function closeAdd() {
    if(!canLeaveDraft())return;
    setEmail('');setRole('MENTOR');setShowAdd(false);
    if(feedbackArea==='approve'){setError('');setNotice('');}
  }
  function add(e:FormEvent) {
    e.preventDefault();
    void run('approve',async()=>{
      await createAccount(adminAccountsResource,{data:{email,role}},{returnPromise:true});
      setEmail('');setRole('MENTOR');
      setNotice('Admin account approved. They can sign in with Google once permitted by Google OAuth.');
      await refreshAudit();
      setFeedbackArea('accounts');setShowAdd(false);
    });
  }
  function save(id:string,role:Role,active:boolean) {
    void run('accounts',async()=>{
      const previousData=users.find(user=>user.id===id);
      if(!previousData)throw new Error('This admin account was not found.');
      await updateAccount(adminAccountsResource,{id,previousData,data:{role,active}},{returnPromise:true});
      if(id===ownId){location.reload();return;}
      setNotice('Access updated.');await refreshAudit();
    });
  }
  const feedback=(area:typeof feedbackArea)=>feedbackArea===area && <>
    {error && <p role="alert" className="staff-error">{error}</p>}
    {notice && <p role="status" className="stark-success">{notice}</p>}
  </>;
  const name=(id:string)=>users.find(u=>u.id===id)?.email || id;
  return <section className="staff" data-reload-busy={changingData} data-reload-dirty={!!email || role !== 'MENTOR'}>
    <header className="staff-intro">
      <h2 className="admin-section-heading">Admins</h2>
      <p>Mentors manage team operations; system administrators also manage admin access and kiosks.</p>
      <div className="admin-management-actions" role="group" aria-label="Admin actions">
        <AdminButton type="button" className="stark-primary" aria-haspopup="dialog" aria-controls={showAdd?'admin-add-dialog':undefined} disabled={busy} onClick={()=>setShowAdd(true)}>Add admin</AdminButton>
        <TabRefreshButton disabled={busy} onClick={()=>void run('accounts',refresh)} />
      </div>
    </header>
    <div className="staff-workspace">
    <section className="staff-accounts" aria-label="Admin accounts">
      {feedback('accounts')}
      {listError&&!error&&<p role="alert">{accessDenied?'You no longer have access to admin accounts.':loaded?'Could not refresh admin accounts. Showing the last loaded list.':'Could not load admin accounts. Please refresh.'}</p>}
      {loaded ? <ul className="staff-list" aria-label="Admin accounts">{users.map(u=><AdminAccountRow key={u.id} user={u} ownId={ownId} busy={busy} save={save}/>)}</ul> : <p>{isFetching?'Loading admin accounts…':'Admin accounts unavailable.'}</p>}
    </section>
    </div>
    {showAdd&&<AddDialog id="admin-add-dialog" labelledBy="staff-approve-heading" onDismiss={closeAdd}>
      <form onSubmit={add} className="staff-approve staff-form" aria-labelledby="staff-approve-heading">
        <div className="staff-intro"><h3 id="staff-approve-heading">Add admin</h3><p>Add a Google email and assign a role. No invitation email is sent.</p></div>
        <AdminTextField label="Google email" autoComplete="email" autoCapitalize="none" type="email" required maxLength={254} data-reload-value="" value={email} onChange={e=>setEmail(e.target.value)} disabled={busy} />
        <AdminSelectField label="Role" data-reload-value="MENTOR" value={role} disabled={busy} onChange={e=>setRole(e.target.value as Role)}><option value="MENTOR">Mentor</option><option value="SYSTEM_ADMIN">System administrator</option></AdminSelectField>
        <div className="staff-toolbar"><AdminButton type="button" disabled={busy} onClick={closeAdd}>Close</AdminButton><AdminButton type="submit" disabled={busy||!loaded}>{busy?'Adding…':'Add'}</AdminButton></div>
        {feedback('approve')}
      </form>
    </AddDialog>}
    <div className="staff-audit stark-panel">
      <AdminButton className="staff-audit-toggle" type="button" aria-expanded={showLogs} aria-controls={showLogs?'staff-security-audit':undefined} disabled={busy} onClick={()=>void run('audit',async()=>{
        if(showLogs){setShowLogs(false);setLogs([]);return;}
        setLogs((await readSecurityAudit()).logs);setShowLogs(true);
      })}><span className="staff-audit-label">{showLogs?'Hide security audit':'View security audit'}</span><span className="staff-audit-chevron" aria-hidden="true"/></AdminButton>
      {feedbackArea==='audit' && error && <div className="staff-audit-feedback">{feedback('audit')}</div>}
      {showLogs && <section className="staff-audit-section" id="staff-security-audit" aria-labelledby="staff-audit-heading"><header className="staff-audit-heading"><h3 id="staff-audit-heading">Recent security activity</h3><p>Latest 100 entries, displayed in your local time.</p></header>
        <ul className="staff-list staff-audit-list" aria-label="Security audit">{logs.map(log=><li key={log.id}><dl className="staff-audit-row stark-panel"><div><dt>Time</dt><dd>{new Date(log.occurredAt).toLocaleString()}</dd></div><div><dt>Action</dt><dd>{log.action.toLowerCase().replaceAll('_',' ')}</dd></div><div><dt>Actor</dt><dd>{name(log.actorId)}</dd></div><div><dt>Account</dt><dd>{name(log.targetUserId)}</dd></div></dl></li>)}</ul></section>}
    </div>
  </section>;
}
