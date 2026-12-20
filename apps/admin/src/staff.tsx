import { useAdminInfo } from './admin-notifications.js';
import { adminRoleLabels, type AdminRole as Role } from './role-labels.js';
import { AdminButton, AdminSelectField, AdminSwitch, AdminTextField } from './admin-controls.js';
import { AddDialog } from './add-dialog.js';
import { TabRefreshButton } from './refresh-icon.js';
import { useState, type FormEvent } from 'react';
import { DataTable, HttpError, useCreate, useUpdate } from 'react-admin';
import { adminAccountsResource, useAdminList } from './data-provider.js';
import './staff.css';
import { appFetch, canLeaveDraft } from '../../../packages/shared/src/browser-update.js';

type AdminAccount = {id:string; email:string; displayName:string|null; role:Role; active:boolean; bound:boolean};
type Audit = {id:string; actorId:string; targetUserId:string; action:string; occurredAt:string};

const messages:Record<string,string> = {
  already_exists:'An admin account with this email already exists',
  last_admin:'Keep at least one active System Admin who has signed in',
  invalid_input:'Check the email address and role',
  forbidden:'You no longer have permission to manage admin accounts',
  not_authenticated:'Your session has ended. Sign in again.',
  not_found:'This admin account was not found',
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

function accountStatus(active:boolean,bound:boolean){
  return !active?{state:'disabled',label:'Disabled',tone:'neutral'} as const:
    bound?{state:'active',label:'Active',tone:'success'} as const:
    {state:'pending',label:'Awaiting first sign-in',tone:'warning'} as const;
}

function AdminAccountStatus({user}:{user:AdminAccount}) {
  const status=accountStatus(user.active,user.bound);
  return <span className="management-card-badge" data-state={status.state}>{status.label}</span>;
}

function AdminAccountIdentity({user}:{user:AdminAccount}) {
  return <div className="staff-identity">
    <strong>{user.displayName || user.email}</strong>
    {user.displayName && <small>{user.email}</small>}
    <dl className="staff-account-compact">
      <dt>Role</dt><dd>{adminRoleLabels[user.role]}</dd>
      <dt>Status</dt><dd><AdminAccountStatus user={user}/></dd>
    </dl>
  </div>;
}

export function AdminAccountsManagement({ownId}:{ownId:string}) {
  const {records:accounts,updatedAt,isFetching,error:listError,refetch,accessDenied}=useAdminList<AdminAccount>(adminAccountsResource);
  const [createAccount,createState]=useCreate<Pick<AdminAccount,'email'|'role'>,Error,AdminAccount>(
    adminAccountsResource,{}, {mutationMode:'pessimistic'},
  );
  const [updateAccount,updateState]=useUpdate<AdminAccount>(adminAccountsResource,{}, {mutationMode:'pessimistic'});
  const users=accounts??[];
  const loaded=accounts!==undefined;
  const [logs,setLogs] = useState<Audit[]>([]);
  const [showLogs,setShowLogs] = useState(false);
  const [showAdd,setShowAdd] = useState(false);
  const [draft,setDraft] = useState<{original:AdminAccount;role:Role;active:boolean}|null>(null);
  const editDirty=!!draft&&(draft.role!==draft.original.role||draft.active!==draft.original.active);
  const [email,setEmail] = useState('');
  const [role,setRole] = useState<Role>('MENTOR');
  const [actionBusy,setActionBusy] = useState(false);
  const changingData=actionBusy||createState.isPending||updateState.isPending;
  const busy=isFetching||changingData||accessDenied;
  const [error,setError] = useState('');
  const showInfo=useAdminInfo();
  const [feedbackArea,setFeedbackArea] = useState<'approve'|'accounts'|'audit'|'edit'>('accounts');
  async function refreshAudit() {
    if(showLogs)setLogs((await readSecurityAudit()).logs);
  }
  async function refresh() {
    await refetch({cancelRefetch:false});
    await refreshAudit();
  }
  async function run(area:typeof feedbackArea, action:()=>Promise<void>) {
    setFeedbackArea(area);setActionBusy(true);setError('');
    try {await action();}
    catch(e){setError(e instanceof HttpError?messages[e.message]||'Request failed. Please retry.':e instanceof Error?e.message:'Request failed');}
    finally{setActionBusy(false);}
  }
  function closeAdd() {
    if(!canLeaveDraft())return;
    setEmail('');setRole('MENTOR');setShowAdd(false);
    if(feedbackArea==='approve'){setError('');}
  }
  function add(e:FormEvent) {
    e.preventDefault();
    void run('approve',async()=>{
      await createAccount(adminAccountsResource,{data:{email,role}},{returnPromise:true});
      setEmail('');setRole('MENTOR');
      await refreshAudit();
      setFeedbackArea('accounts');setShowAdd(false);
      showInfo('Admin account approved','They can sign in with Google once permitted by Google OAuth');
    });
  }
  function edit(user:AdminAccount){
    setError('');
    setDraft({original:user,role:user.role,active:user.active});
  }
  function closeEdit(){
    if(changingData)return;
    setDraft(null);
    if(feedbackArea==='edit')setError('');
  }
  function save(event:FormEvent){
    event.preventDefault();
    if(!draft||busy||!editDirty||!window.confirm('Save access changes for '+draft.original.email+'?'))return;
    const {original,role,active}=draft;
    void run('edit',async()=>{
      const previousData=users.find(user=>user.id===original.id);
      if(!previousData)throw new Error('This admin account was not found');
      await updateAccount(adminAccountsResource,{id:original.id,previousData,data:{role,active}},{returnPromise:true});
      if(original.id===ownId){location.reload();return;}
      setDraft(null);
      showInfo('Access updated');await refreshAudit();
    });
  }
  const feedback=(area:typeof feedbackArea)=>feedbackArea===area && error && <p role="alert" className="staff-error">{error}</p>;
  const name=(id:string)=>users.find(u=>u.id===id)?.email || id;
  return <section className="staff" data-reload-busy={changingData} data-reload-dirty={!!email || role !== 'MENTOR' || editDirty}>
    <header className="admin-tab-intro">
      <h2 className="admin-section-heading">Admins</h2>
      <p>Mentors manage team operations; System Admins also manage admin access and kiosks</p>
      <div className="admin-management-actions" role="group" aria-label="Admin actions">
        <AdminButton type="button" className="stark-primary" aria-haspopup="dialog" aria-controls={showAdd?'admin-add-dialog':undefined} disabled={busy} onClick={()=>setShowAdd(true)}>Add admin</AdminButton>
        <TabRefreshButton updatedAt={updatedAt} disabled={busy} onClick={()=>void run('accounts',refresh)} />
      </div>
    </header>
    <div className="staff-workspace">
    <section className="staff-accounts" aria-label="Admin accounts">
      {feedback('accounts')}
      {listError&&!loaded&&!error&&<p role="alert">{accessDenied?'You no longer have access to admin accounts':'Could not load admin accounts. Try Refresh'}</p>}
      {loaded ? <DataTable aria-label="Admin accounts" className="staff-account-table" resource={adminAccountsResource}
        data={users} bulkActionButtons={false} rowClick={false} empty={<p>No admin accounts</p>}>
        <DataTable.Col source="email" label="Account" disableSort render={(user:AdminAccount)=><AdminAccountIdentity user={user}/>} />
        <DataTable.Col source="role" label="Role" disableSort className="staff-role-column"
          render={(user:AdminAccount)=>adminRoleLabels[user.role]} />
        <DataTable.Col source="active" label="Status" disableSort className="staff-status-column"
          render={(user:AdminAccount)=><AdminAccountStatus user={user}/>} />
        <DataTable.Col label="Actions" align="right" headerClassName="staff-action-column" render={(user:AdminAccount)=><AdminButton size="small"
          aria-label={'Edit '+user.email} aria-haspopup="dialog" aria-controls={draft?.original.id===user.id?'admin-edit-dialog':undefined}
          disabled={busy} onClick={()=>edit(user)}>Edit</AdminButton>} />
      </DataTable> : <p>{isFetching?'Loading admin accounts…':'Admin accounts unavailable'}</p>}
    </section>
    </div>
    {showAdd&&<AddDialog id="admin-add-dialog" labelledBy="staff-approve-heading" onDismiss={closeAdd}>
      <form onSubmit={add} className="staff-approve staff-form" aria-labelledby="staff-approve-heading">
        <div className="staff-intro"><h3 id="staff-approve-heading">Add admin</h3><p>Add a Google email and assign a role. No invitation email is sent.</p></div>
        <AdminTextField label="Google email" autoComplete="email" autoCapitalize="none" type="email" required maxLength={254} data-reload-value="" value={email} onChange={e=>setEmail(e.target.value)} disabled={busy} />
        <AdminSelectField label="Role" data-reload-value="MENTOR" value={role} disabled={busy} onChange={e=>setRole(e.target.value as Role)}><option value="MENTOR">{adminRoleLabels.MENTOR}</option><option value="SYSTEM_ADMIN">{adminRoleLabels.SYSTEM_ADMIN}</option></AdminSelectField>
        <div className="staff-toolbar"><AdminButton type="button" disabled={busy} onClick={closeAdd}>Close</AdminButton><AdminButton type="submit" disabled={busy||!loaded}>{busy?'Adding…':'Add'}</AdminButton></div>
        {feedback('approve')}
      </form>
    </AddDialog>}
    {draft&&<AddDialog id="admin-edit-dialog" labelledBy="admin-edit-heading" onDismiss={closeEdit}>
      <form className="staff-form" aria-labelledby="admin-edit-heading" onSubmit={save}>
        <div className="staff-intro"><h3 id="admin-edit-heading">Edit admin</h3><p>{draft.original.email}</p></div>
        <AdminSelectField label="Role" data-reload-value={draft.original.role} value={draft.role} disabled={busy} onChange={e=>setDraft({...draft,role:e.target.value as Role})}>
          <option value="MENTOR">{adminRoleLabels.MENTOR}</option><option value="SYSTEM_ADMIN">{adminRoleLabels.SYSTEM_ADMIN}</option>
        </AdminSelectField>
        <AdminSwitch label="Account access" tone={accountStatus(draft.active,draft.original.bound).tone}
          data-reload-value={String(draft.original.active)} checked={draft.active} disabled={busy} onChange={e=>setDraft({...draft,active:e.target.checked})}>
          {accountStatus(draft.active,draft.original.bound).label}
        </AdminSwitch>
        <div className="staff-toolbar">
          <AdminButton disabled={changingData} onClick={closeEdit}>Cancel</AdminButton>
          <AdminButton className="stark-primary" type="submit" disabled={busy||!editDirty}>{changingData?'Saving…':'Save'}</AdminButton>
        </div>
        {feedback('edit')}
      </form>
    </AddDialog>}
    <div className="staff-audit stark-panel">
      <AdminButton className="staff-audit-toggle" type="button" aria-expanded={showLogs} aria-controls={showLogs?'staff-security-audit':undefined} disabled={busy} onClick={()=>void run('audit',async()=>{
        if(showLogs){setShowLogs(false);setLogs([]);return;}
        setLogs((await readSecurityAudit()).logs);setShowLogs(true);
      })}><span className="staff-audit-label">{showLogs?'Hide security audit':'View security audit'}</span><span className="staff-audit-chevron" aria-hidden="true"/></AdminButton>
      {feedbackArea==='audit' && error && <div className="staff-audit-feedback">{feedback('audit')}</div>}
      {showLogs && <section className="staff-audit-section" id="staff-security-audit" aria-labelledby="staff-audit-heading"><header className="staff-audit-heading"><h3 id="staff-audit-heading">Recent security activity</h3><p>Latest 100 entries, displayed in your local time</p></header>
        <ul className="staff-list staff-audit-list" aria-label="Security audit">{logs.map(log=><li key={log.id}><dl className="staff-audit-row stark-panel"><div><dt>Time</dt><dd>{new Date(log.occurredAt).toLocaleString()}</dd></div><div><dt>Action</dt><dd>{log.action.toLowerCase().replaceAll('_',' ')}</dd></div><div><dt>Actor</dt><dd>{name(log.actorId)}</dd></div><div><dt>Account</dt><dd>{name(log.targetUserId)}</dd></div></dl></li>)}</ul></section>}
    </div>
  </section>;
}
