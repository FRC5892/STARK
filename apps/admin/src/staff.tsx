import { Card, Flex, Grid, Table, Text } from '@radix-ui/themes';
import { useMediaQuery } from './use-media-query.js';
import { useAdminInfo } from './admin-notifications.js';
import { adminRoleLabels, type AdminRole as Role } from './role-labels.js';
import { AdminPrimaryButton, AdminLoading, AdminEmptyState, AdminAddButton, AdminAvailabilityField, AdminButton, AdminEditButton, AdminFormActions, AdminFormFields, AdminStatusBadge, AdminError, AdminSelectField, AdminTextField, AdminTableRow } from './admin-controls.js';
import { AdminAudit, AuditRecordDetails, auditKeys, type HistoryPage } from './admin-audit.js';
import { AdminDialog, AdminConfirmationDialog, useAdminConfirmation } from './admin-dialog.js';
import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { HttpError, useCreate, useUpdate } from 'ra-core';
import { adminAccountsResource, useAdminList } from './data-provider.js';
import './staff.css';
import { canLeaveDraft } from '../../../packages/shared/src/browser-update.js';
import { adminJson, mappedAdminError } from './admin-api.js';

type AdminAccount = {id:string; email:string; displayName:string|null; role:Role; active:boolean; bound:boolean};
type Audit = {id:string; actorId:string; targetUserId:string; action:string; occurredAt:string};

const messages:Record<string,string> = {
  already_exists:'A user account with this email already exists',
  last_admin:'Keep at least one active System Admin who has signed in',
  invalid_input:'Check the email address and role',
  forbidden:'You no longer have permission to manage user accounts',
  not_authenticated:'Your session has ended. Sign in again.',
  not_found:'This user account was not found',
};

function readSecurityAudit(page:number,signal:AbortSignal):Promise<HistoryPage<Audit>> {
  return adminJson<HistoryPage<Audit>>('/api/v1/admin/security-logs?page='+page,{
    signal,errorMessage:mappedAdminError(messages,'Request failed. Please retry.'),
  });
}

function AdminAccountStatus({user}:{user:AdminAccount}) {
  return <AdminStatusBadge state={!user.active?'disabled':user.bound?'active':'pending'}/>;
}

function AdminAccountIdentity({user,showRole=false}:{user:AdminAccount;showRole?:boolean}) {
  return <Flex direction="column" gap="1" className="staff-identity">
    <Text weight="medium">{user.displayName || user.email}</Text>
    {user.displayName&&<Text size="2" color="gray">{user.email}</Text>}
    {showRole&&<Text size="2" color="gray">{adminRoleLabels[user.role]}</Text>}
  </Flex>;
}
export function AdminAccountsManagement({ownId}:{ownId:string}) {
  const compact=useMediaQuery('(max-width: 699px)');
  const {records:accounts,isFetching,error:listError,accessDenied}=useAdminList<AdminAccount>(adminAccountsResource);
  const [createAccount,createState]=useCreate<Pick<AdminAccount,'email'|'role'>,Error,AdminAccount>(
    adminAccountsResource,{}, {mutationMode:'pessimistic'},
  );
  const [updateAccount,updateState]=useUpdate<AdminAccount>(adminAccountsResource,{}, {mutationMode:'pessimistic'});
  const users=accounts??[];
  const loaded=accounts!==undefined;
  const queryClient=useQueryClient();
  const [showAdd,setShowAdd] = useState(false);
  const {confirmation,requestConfirmation,clearConfirmation}=useAdminConfirmation();
  const [draft,setDraft] = useState<{original:AdminAccount;role:Role;active:boolean}|null>(null);
  const editDirty=!!draft&&(draft.role!==draft.original.role||draft.active!==draft.original.active);
  const [email,setEmail] = useState('');
  const [role,setRole] = useState<Role>('MENTOR');
  const [actionBusy,setActionBusy] = useState(false);
  const changingData=actionBusy||createState.isPending||updateState.isPending;
  const busy=isFetching||changingData||accessDenied;
  const [error,setError] = useState('');
  const showInfo=useAdminInfo();
  const [feedbackArea,setFeedbackArea] = useState<'approve'|'edit'>('approve');
  async function refreshAudit() {
    await queryClient.invalidateQueries({queryKey:auditKeys.security});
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
      setShowAdd(false);
      showInfo('User account approved','They can sign in with Google once permitted by Google OAuth');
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
    if(!draft||busy||!editDirty)return;
    requestConfirmation({title:'Save access changes?',description:'Save access changes for '+draft.original.email,action:'Save',onConfirm:saveConfirmed});
  }
  function saveConfirmed(){
    if(!draft||busy||!editDirty)return;
    const {original,role,active}=draft;
    void run('edit',async()=>{
      const previousData=users.find(user=>user.id===original.id);
      if(!previousData)throw new Error('This user account was not found');
      await updateAccount(adminAccountsResource,{id:original.id,previousData,data:{role,active}},{returnPromise:true});
      if(original.id===ownId){location.reload();return;}
      setDraft(null);
      showInfo('Access updated');await refreshAudit();
    });
  }
  const feedback=(area:typeof feedbackArea)=>feedbackArea===area && error && <AdminError>{error}</AdminError>;
  const name=(id:string)=>users.find(u=>u.id===id)?.email || id;
  function editButton(user:AdminAccount){
    return <AdminEditButton target={user.email} aria-controls={draft?.original.id===user.id?'admin-edit-dialog':undefined}
      disabled={busy} onClick={()=>edit(user)}/>;
  }
  return <Flex asChild direction="column" gap="4">
    <section data-reload-busy={changingData} data-reload-dirty={!!email || role !== 'MENTOR' || editDirty || !!confirmation}>
      <Flex asChild direction="column" gap="4"><header>
        <h2 className="admin-section-heading">Users</h2>
        <Flex role="group" aria-label="User actions" gap="2" justify="between">
          <AdminAddButton aria-controls={showAdd?'admin-add-dialog':undefined} disabled={busy} onClick={()=>setShowAdd(true)}>Add user</AdminAddButton>
          {!accessDenied&&<AdminAudit kind="security" read={readSecurityAudit} listClassName="staff-audit-list" renderEntry={log=>
            <AuditRecordDetails fields={[
              ['Time',new Date(log.occurredAt).toLocaleString()],
              ['Action',log.action.toLowerCase().replaceAll('_',' ').replaceAll('system admin',adminRoleLabels.SYSTEM_ADMIN)],
              ['Actor',name(log.actorId)],
              ['Account',name(log.targetUserId)],
            ]}/>
          }/>}
        </Flex>
        <Text as="p">Mentors manage team operations; System Admins also manage account access and kiosks</Text>
      </header></Flex>
      <section aria-label="User accounts">
        {listError&&!loaded&&!error&&<AdminError>{accessDenied?'You no longer have access to user accounts':'Could not load user accounts. Try reloading the app.'}</AdminError>}
        {!loaded?(!listError&&(isFetching?<AdminLoading>Loading users…</AdminLoading>:<AdminError>Could not load users</AdminError>)):
          users.length===0?<AdminEmptyState>No users yet</AdminEmptyState>:
          compact?<Flex direction="column" gap="3" role="list" aria-label="User accounts">
            {users.map(user=><Card key={user.id} size="2" variant="surface" role="listitem" data-account-record={user.id}>
              <Grid columns="minmax(0, 1fr) auto" gap="3">
                <AdminAccountIdentity user={user} showRole/>
                <Flex direction="column" align="end" justify="between" gap="2">
                  <AdminAccountStatus user={user}/>
                  {editButton(user)}
                </Flex>
              </Grid>
            </Card>)}
          </Flex>:
          <Table.Root variant="surface" size="2">
            <caption className="admin-section-heading">User accounts</caption>
            <Table.Header><Table.Row>
              <Table.ColumnHeaderCell>Account</Table.ColumnHeaderCell><Table.ColumnHeaderCell>Role</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>Status</Table.ColumnHeaderCell><Table.ColumnHeaderCell justify="end"><Text wrap="nowrap">Actions</Text></Table.ColumnHeaderCell>
            </Table.Row></Table.Header>
            <Table.Body>{users.map(user=><AdminTableRow key={user.id} data-account-record={user.id}>
              <Table.RowHeaderCell><AdminAccountIdentity user={user}/></Table.RowHeaderCell><Table.Cell><Text wrap="nowrap">{adminRoleLabels[user.role]}</Text></Table.Cell>
              <Table.Cell><AdminAccountStatus user={user}/></Table.Cell><Table.Cell justify="end">{editButton(user)}</Table.Cell>
            </AdminTableRow>)}</Table.Body>
          </Table.Root>}
      </section>
      {showAdd&&<AdminDialog formLayout id="admin-add-dialog" title="Add user" description="Add a Google email and assign a role. No invitation email is sent" onDismiss={closeAdd}>
        <Flex asChild direction="column" gap="3"><form onSubmit={add} aria-labelledby="admin-add-dialog-title">
          <AdminFormFields>
            <AdminTextField label="Google email" autoComplete="email" autoCapitalize="none" type="email" required maxLength={254} data-reload-value="" value={email} onChange={e=>setEmail(e.target.value)} disabled={busy} />
            <AdminSelectField label="Role" value={role} disabled={busy} onValueChange={value=>setRole(value as Role)}><option value="MENTOR">{adminRoleLabels.MENTOR}</option><option value="SYSTEM_ADMIN">{adminRoleLabels.SYSTEM_ADMIN}</option></AdminSelectField>
          </AdminFormFields>
          <AdminFormActions><AdminButton disabled={busy} onClick={closeAdd}>Close</AdminButton><AdminPrimaryButton type="submit" disabled={busy||!loaded}>{busy?'Adding…':'Add'}</AdminPrimaryButton></AdminFormActions>
          {feedback('approve')}
        </form></Flex>
      </AdminDialog>}
      {draft&&<AdminDialog formLayout id="admin-edit-dialog" title="Edit user" description={draft.original.email} onDismiss={closeEdit}>
        <Flex asChild direction="column" gap="3"><form aria-labelledby="admin-edit-dialog-title" onSubmit={save}>
          <AdminFormFields>
            <AdminSelectField label="Role" value={draft.role} disabled={busy} onValueChange={value=>setDraft({...draft,role:value as Role})}>
              <option value="MENTOR">{adminRoleLabels.MENTOR}</option><option value="SYSTEM_ADMIN">{adminRoleLabels.SYSTEM_ADMIN}</option>
            </AdminSelectField>
            <AdminAvailabilityField label="Account status" checked={draft.active}
              disabled={busy} onCheckedChange={active=>setDraft({...draft,active})}/>
          </AdminFormFields>
          <AdminFormActions><AdminButton disabled={changingData} onClick={closeEdit}>Cancel</AdminButton>
            <AdminPrimaryButton type="submit" disabled={busy||!editDirty}>{changingData?'Saving…':'Save'}</AdminPrimaryButton></AdminFormActions>
          {feedback('edit')}
        </form></Flex>
      </AdminDialog>}
      {confirmation&&<AdminConfirmationDialog id="user-access-confirmation" confirmation={confirmation} onDismiss={clearConfirmation} busy={busy}/>}
    </section>
  </Flex>;
}
