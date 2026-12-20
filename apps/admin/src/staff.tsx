import { Badge, Card, DataList, Flex, Heading, Table, Text } from '@radix-ui/themes';
import { useMediaQuery } from './use-media-query.js';
import { useAdminInfo } from './admin-notifications.js';
import { adminRoleLabels, type AdminRole as Role } from './role-labels.js';
import { AdminAddButton, AdminBinaryControl, AdminButton, AdminError, AdminSelectField, AdminTextField } from './admin-controls.js';
import { AdminDialog } from './admin-dialog.js';
import { TabRefreshButton } from './refresh-icon.js';
import { useState, type FormEvent } from 'react';
import { HttpError, useCreate, useUpdate } from 'ra-core';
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
  const {state,label}=accountStatus(user.active,user.bound);
  return <Badge radius="full" color={state==='active'?'jade':state==='pending'?'amber':'gray'} variant={state==='disabled'?'outline':'soft'}>{label}</Badge>;
}

function AdminAccountIdentity({user}:{user:AdminAccount}) {
  return <Flex direction="column" gap="1" className="staff-identity">
    <Text weight="medium">{user.displayName || user.email}</Text>
    {user.displayName&&<Text size="2" color="gray">{user.email}</Text>}
  </Flex>;
}
export function AdminAccountsManagement({ownId}:{ownId:string}) {
  const compact=useMediaQuery('(max-width: 699px)');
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
  const feedback=(area:typeof feedbackArea)=>feedbackArea===area && error && <AdminError>{error}</AdminError>;
  const name=(id:string)=>users.find(u=>u.id===id)?.email || id;
  function editButton(user:AdminAccount){
    return <AdminButton size="2" aria-label={'Edit '+user.email} aria-haspopup="dialog" aria-controls={draft?.original.id===user.id?'admin-edit-dialog':undefined}
      disabled={busy} onClick={()=>edit(user)}>Edit</AdminButton>;
  }
  return <Flex asChild direction="column" gap="4">
    <section data-reload-busy={changingData} data-reload-dirty={!!email || role !== 'MENTOR' || editDirty}>
      <Flex asChild direction="column" gap="4"><header>
        <h2 className="admin-section-heading">Admins</h2>
        <Text as="p">Mentors manage team operations; System Admins also manage admin access and kiosks</Text>
        <Flex role="group" aria-label="Admin actions" align="center" justify="between" gap="2" wrap="wrap">
          <AdminAddButton aria-controls={showAdd?'admin-add-dialog':undefined} disabled={busy} onClick={()=>setShowAdd(true)}>Add admin</AdminAddButton>
          <TabRefreshButton updatedAt={updatedAt} disabled={busy} onClick={()=>void run('accounts',refresh)} />
        </Flex>
      </header></Flex>
      <section aria-label="Admin accounts">
        {feedback('accounts')}
        {listError&&!loaded&&!error&&<AdminError>{accessDenied?'You no longer have access to admin accounts':'Could not load admin accounts. Try Refresh'}</AdminError>}
        {!loaded?<p>{isFetching?'Loading admin accounts…':'Admin accounts unavailable'}</p>:
          users.length===0?<p>No admin accounts</p>:
          compact?<Flex direction="column" gap="3" role="list" aria-label="Admin accounts">
            {users.map(user=><Card key={user.id} size="2" variant="surface" role="listitem" data-account-record={user.id}>
              <Flex direction="column" gap="3">
                <AdminAccountIdentity user={user}/>
                <Flex justify="between" gap="2" wrap="wrap" align="center"><Text size="2" color="gray">{adminRoleLabels[user.role]}</Text><AdminAccountStatus user={user}/></Flex>
                <Flex justify="end">{editButton(user)}</Flex>
              </Flex>
            </Card>)}
          </Flex>:
          <Table.Root variant="surface" size="2">
            <caption className="admin-section-heading">Admin accounts</caption>
            <Table.Header><Table.Row>
              <Table.ColumnHeaderCell>Account</Table.ColumnHeaderCell><Table.ColumnHeaderCell>Role</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>Status</Table.ColumnHeaderCell><Table.ColumnHeaderCell justify="end">Actions</Table.ColumnHeaderCell>
            </Table.Row></Table.Header>
            <Table.Body>{users.map(user=><Table.Row key={user.id} data-account-record={user.id} align="start">
              <Table.RowHeaderCell><AdminAccountIdentity user={user}/></Table.RowHeaderCell><Table.Cell>{adminRoleLabels[user.role]}</Table.Cell>
              <Table.Cell><AdminAccountStatus user={user}/></Table.Cell><Table.Cell justify="end">{editButton(user)}</Table.Cell>
            </Table.Row>)}</Table.Body>
          </Table.Root>}
      </section>
      {showAdd&&<AdminDialog id="admin-add-dialog" title="Add admin" description="Add a Google email and assign a role. No invitation email is sent." onDismiss={closeAdd}>
        <Flex asChild direction="column" gap="3"><form onSubmit={add} aria-labelledby="admin-add-dialog-title">
          <AdminTextField label="Google email" autoComplete="email" autoCapitalize="none" type="email" required maxLength={254} data-reload-value="" value={email} onChange={e=>setEmail(e.target.value)} disabled={busy} />
          <AdminSelectField label="Role" value={role} disabled={busy} onValueChange={value=>setRole(value as Role)}><option value="MENTOR">{adminRoleLabels.MENTOR}</option><option value="SYSTEM_ADMIN">{adminRoleLabels.SYSTEM_ADMIN}</option></AdminSelectField>
          <Flex gap="3" justify="end"><AdminButton type="button" disabled={busy} onClick={closeAdd}>Close</AdminButton><AdminButton type="submit" disabled={busy||!loaded}>{busy?'Adding…':'Add'}</AdminButton></Flex>
          {feedback('approve')}
        </form></Flex>
      </AdminDialog>}
      {draft&&<AdminDialog id="admin-edit-dialog" title="Edit admin" description={draft.original.email} onDismiss={closeEdit}>
        <Flex asChild direction="column" gap="3"><form aria-labelledby="admin-edit-dialog-title" onSubmit={save}>
          <AdminSelectField label="Role" value={draft.role} disabled={busy} onValueChange={value=>setDraft({...draft,role:value as Role})}>
            <option value="MENTOR">{adminRoleLabels.MENTOR}</option><option value="SYSTEM_ADMIN">{adminRoleLabels.SYSTEM_ADMIN}</option>
          </AdminSelectField>
          <Flex align="center" justify="between" gap="3" wrap="wrap">
            <Text size="2" weight="medium">Account access</Text>
            <AdminBinaryControl label="Account access" offLabel="Disabled" onLabel="Enabled" checked={draft.active}
              disabled={busy} onCheckedChange={active=>setDraft({...draft,active})}/>
          </Flex>
          {draft.active&&!draft.original.bound&&<Text size="2" color="gray">Awaiting first sign-in</Text>}
          <Flex gap="3" justify="end"><AdminButton disabled={changingData} onClick={closeEdit}>Cancel</AdminButton>
            <AdminButton type="submit" disabled={busy||!editDirty}>{changingData?'Saving…':'Save'}</AdminButton></Flex>
          {feedback('edit')}
        </form></Flex>
      </AdminDialog>}
      <Card size="2" variant="surface">
        <Flex direction="column" gap="3">
          <Flex><AdminButton variant="ghost" aria-expanded={showLogs} aria-controls="staff-security-audit" disabled={busy} onClick={()=>void run('audit',async()=>{
            if(showLogs){setShowLogs(false);setLogs([]);return;}
            setLogs((await readSecurityAudit()).logs);setShowLogs(true);
          })}>{showLogs?'Hide security audit':'View security audit'}</AdminButton></Flex>
          {feedback('audit')}
          <div id="staff-security-audit" hidden={!showLogs}>
            {showLogs&&<Flex asChild direction="column" gap="3"><section aria-labelledby="staff-audit-heading">
              <Heading as="h3" id="staff-audit-heading" size="3">Recent security activity</Heading>
              <Text as="p" size="2" color="gray">Latest 100 entries, displayed in your local time</Text>
              <Flex asChild direction="column" gap="2"><ul className="staff-audit-list" aria-label="Security audit">
                {logs.map(log=><li key={log.id}><Card size="1" variant="surface"><DataList.Root size="2" className="staff-audit-details">
                  <DataList.Item><DataList.Label>Time</DataList.Label><DataList.Value>{new Date(log.occurredAt).toLocaleString()}</DataList.Value></DataList.Item>
                  <DataList.Item><DataList.Label>Action</DataList.Label><DataList.Value>{log.action.toLowerCase().replaceAll('_',' ')}</DataList.Value></DataList.Item>
                  <DataList.Item><DataList.Label>Actor</DataList.Label><DataList.Value>{name(log.actorId)}</DataList.Value></DataList.Item>
                  <DataList.Item><DataList.Label>Account</DataList.Label><DataList.Value>{name(log.targetUserId)}</DataList.Value></DataList.Item>
                </DataList.Root></Card></li>)}
              </ul></Flex>
            </section></Flex>}
          </div>
        </Flex>
      </Card>
    </section>
  </Flex>;
}
