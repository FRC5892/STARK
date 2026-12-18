import { AddDialog } from './add-dialog.js';
import { TabRefreshButton } from './refresh-icon.js';
import { useEffect, useState, type FormEvent } from 'react';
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

async function api<T>(path:string, method='GET', body?:unknown):Promise<T> {
  const response = await appFetch('/api/v1/admin/'+path, {method, credentials:'same-origin', cache:'no-store',
    ...(body === undefined ? {} : {headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
  if (response.status === 401 || response.status === 403) {
    // Refresh the authenticated shell and discard privileged data.
    location.reload();
  }
  if (!response.ok) {
    const result = await response.json().catch(()=>({}));
    throw new Error(messages[result.error] || 'Request failed. Please retry.');
  }
  return await response.json() as T;
}

function AdminAccountRow({user, ownId, busy, save}:{user:AdminAccount;ownId:string;busy:boolean;save:(id:string,role:Role,active:boolean)=>void}) {
  const [role,setRole] = useState(user.role);
  const [active,setActive] = useState(user.active);
  useEffect(()=>{setRole(user.role);setActive(user.active);},[user.role,user.active]);
  const changed = role !== user.role || active !== user.active;
  return <li className="staff-card stark-panel" data-reload-dirty={changed}>
    <div className="staff-identity"><strong>{user.displayName || user.email}</strong>{user.displayName && <small>{user.email}</small>}{user.id===ownId && <small>You</small>}</div>
    <div className="staff-status"><small>Status</small>{!user.active?'Disabled':user.bound?'Active':'Awaiting first sign-in'}</div>
    <label className="staff-label">Role<select aria-label={'Role for '+user.email} data-reload-value={user.role} value={role} disabled={busy} onChange={e=>setRole(e.target.value as Role)}>
      <option value="MENTOR">Mentor</option><option value="SYSTEM_ADMIN">System administrator</option></select></label>
    <label className="staff-enabled"><input type="checkbox" data-reload-value={String(user.active)} checked={active} disabled={busy} onChange={e=>setActive(e.target.checked)}/> Enabled</label>
    <button aria-label={'Save access for '+user.email} type="button" disabled={busy||!changed} onClick={()=>{
      if (window.confirm('Save access changes for '+user.email+'?')) save(user.id,role,active);
    }}>Save</button>
  </li>;
}

export function AdminAccountsManagement({ownId}:{ownId:string}) {
  const [users,setUsers] = useState<AdminAccount[]>([]);
  const [logs,setLogs] = useState<Audit[]>([]);
  const [showLogs,setShowLogs] = useState(false);
  const [showAdd,setShowAdd] = useState(false);
  const [email,setEmail] = useState('');
  const [role,setRole] = useState<Role>('MENTOR');
  const [busy,setBusy] = useState(true);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [feedbackArea,setFeedbackArea] = useState<'approve'|'accounts'|'audit'>('accounts');
  const [loaded,setLoaded] = useState(false);
  async function refresh() {
    const data=await api<{users:AdminAccount[]}>('users');setUsers(data.users);setLoaded(true);
    if (showLogs) setLogs((await api<{logs:Audit[]}>('security-logs')).logs);
  }
  useEffect(()=>{
    let cancelled=false;
    api<{users:AdminAccount[]}>('users').then(data=>{if(!cancelled){setUsers(data.users);setLoaded(true);}})
      .catch(e=>{if(!cancelled)setError(e.message);}).finally(()=>{if(!cancelled)setBusy(false);});
    return ()=>{cancelled=true;};
  },[]);
  async function run(area:typeof feedbackArea, action:()=>Promise<void>) {
    setFeedbackArea(area);setBusy(true);setError('');setNotice('');
    try {await action();}
    catch(e){setError(e instanceof Error?e.message:'Request failed.');}
    finally{setBusy(false);}
  }
  function closeAdd() {
    if(!canLeaveDraft())return;
    setEmail('');setRole('MENTOR');setShowAdd(false);
    if(feedbackArea==='approve'){setError('');setNotice('');}
  }
  function add(e:FormEvent) {
    e.preventDefault();
    void run('approve',async()=>{
      await api('users','POST',{email,role});setEmail('');setRole('MENTOR');
      setNotice('Admin account approved. They can sign in with Google once permitted by Google OAuth.');
      await refresh();
      setFeedbackArea('accounts');setShowAdd(false);
    });
  }
  function save(id:string,role:Role,active:boolean) {
    void run('accounts',async()=>{
      await api('users/'+id,'PATCH',{role,active});
      if(id===ownId){location.reload();return;}
      setNotice('Access updated.');await refresh();
    });
  }
  const feedback=(area:typeof feedbackArea)=>feedbackArea===area && <>
    {error && <p role="alert" className="staff-error">{error}</p>}
    {notice && <p role="status" className="stark-success">{notice}</p>}
  </>;
  const name=(id:string)=>users.find(u=>u.id===id)?.email || id;
  return <section className="staff" data-reload-busy={busy} data-reload-dirty={!!email || role !== 'MENTOR'}>
    <header className="staff-intro">
      <div className="admin-management-toolbar">
        <h2>Admins</h2>
        <div className="admin-management-actions" role="group" aria-label="Admin actions">
          <button type="button" className="stark-primary" aria-haspopup="dialog" aria-controls={showAdd?'admin-add-dialog':undefined} disabled={busy} onClick={()=>setShowAdd(true)}>Add admin</button>
          <TabRefreshButton disabled={busy} onClick={()=>void run('accounts',refresh)} />
        </div>
      </div>
      <p>Mentors manage team operations; system administrators also manage admin access and kiosks.</p></header>
    <div className="staff-workspace">
    <section className="staff-accounts" aria-labelledby="staff-accounts-heading">
      <h3 id="staff-accounts-heading">Admin accounts</h3>
      {feedback('accounts')}
      {loaded ? <ul className="staff-list" aria-label="Admin accounts">{users.map(u=><AdminAccountRow key={u.id} user={u} ownId={ownId} busy={busy} save={save}/>)}</ul> : <p>{busy?'Loading admin accounts…':'Admin accounts unavailable.'}</p>}
    </section>
    </div>
    {showAdd&&<AddDialog id="admin-add-dialog" labelledBy="staff-approve-heading" onDismiss={closeAdd}>
      <form onSubmit={add} className="staff-approve staff-form" aria-labelledby="staff-approve-heading">
        <div className="staff-intro"><h3 id="staff-approve-heading">Add admin</h3><p>Add a Google email and assign a role. No invitation email is sent.</p></div>
        <label className="staff-label">Google email<input autoComplete="email" autoCapitalize="none" type="email" required maxLength={254} data-reload-value="" value={email} onChange={e=>setEmail(e.target.value)} disabled={busy}/></label>
        <label className="staff-label">Role<select data-reload-value="MENTOR" value={role} disabled={busy} onChange={e=>setRole(e.target.value as Role)}><option value="MENTOR">Mentor</option><option value="SYSTEM_ADMIN">System administrator</option></select></label>
        <div className="staff-toolbar"><button type="button" disabled={busy} onClick={closeAdd}>Close</button><button type="submit" disabled={busy||!loaded}>{busy?'Adding…':'Add'}</button></div>
        {feedback('approve')}
      </form>
    </AddDialog>}
    <div className="staff-audit stark-panel">
      <button className="staff-audit-toggle" type="button" aria-expanded={showLogs} aria-controls={showLogs?'staff-security-audit':undefined} disabled={busy} onClick={()=>void run('audit',async()=>{
        if(showLogs){setShowLogs(false);setLogs([]);return;}
        setLogs((await api<{logs:Audit[]}>('security-logs')).logs);setShowLogs(true);
      })}><span className="staff-audit-label">{showLogs?'Hide security audit':'View security audit'}</span><span className="staff-audit-chevron" aria-hidden="true"/></button>
      {feedbackArea==='audit' && error && <div className="staff-audit-feedback">{feedback('audit')}</div>}
      {showLogs && <section className="staff-audit-section" id="staff-security-audit" aria-labelledby="staff-audit-heading"><header className="staff-audit-heading"><h3 id="staff-audit-heading">Recent security activity</h3><p>Latest 100 entries, displayed in your local time.</p></header>
        <ul className="staff-list staff-audit-list" aria-label="Security audit">{logs.map(log=><li key={log.id}><dl className="staff-audit-row stark-panel"><div><dt>Time</dt><dd>{new Date(log.occurredAt).toLocaleString()}</dd></div><div><dt>Action</dt><dd>{log.action.toLowerCase().replaceAll('_',' ')}</dd></div><div><dt>Actor</dt><dd>{name(log.actorId)}</dd></div><div><dt>Account</dt><dd>{name(log.targetUserId)}</dd></div></dl></li>)}</ul></section>}
    </div>
  </section>;
}
