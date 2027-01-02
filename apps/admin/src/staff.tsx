import {AdminTimestamp,countedTitle} from './admin-format.js';
import { Flex, Table, Text } from '@radix-ui/themes';
import { useAdminInfo } from './admin-notifications.js';
import { historyActionLabel } from './history-language.js';
import { adminRoleLabels, type AdminRole as Role } from './role-labels.js';
import { AdminDetails, AdminPageText, AdminPageSection, AdminAddButton, AdminTableTitleRow, AdminLoading, AdminEmptyState, AdminEvenControlForm, AdminAvailabilityField, AdminEditButton, AdminRecordIdentity, AdminStatusBadge, AdminError, AdminSelectField, AdminTabPage, AdminTextField, AdminTableRow, AdminDataTable, AdminLeadingColumnHeader, AdminRowHeaderCell, AdminActionsColumnHeader, AdminRecordList, AdminIdentityActionCard, AdminSubmitActions, useAdminAction, useCompactRecords } from './admin-controls.js';
import { AdminAudit, auditKeys, type HistoryPage } from './admin-audit.js';
import { AdminDialog, AdminConfirmationDialog, useAdminConfirmation } from './admin-dialog.js';
import { useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useCreate, useUpdate } from 'ra-core';
import { adminAccountsResource, useAdminList } from './data-provider.js';
import { canLeaveDraft } from '../../../packages/shared/src/browser-update.js';
import { adminJson, mappedAdminError,AdminDisplayError } from './admin-api.js';

type AdminAccount = {id:string; email:string; displayName:string|null; role:Role; active:boolean; bound:boolean};
type Audit = {id:string; actorId:string; targetUserId:string; action:string; occurredAt:string};

const messages:Record<string,string> = {
  already_exists:'This email already belongs to a user',
  last_admin:'Keep at least one active System Admin who has signed in',
  invalid_input:'Check the email address and role',
  forbidden:'You no longer have access to manage users',
  not_authenticated:'Your sign-in expired. Sign in again.',
  not_found:'This user account was not found',
};

function readSecurityAudit(page:number,signal:AbortSignal):Promise<HistoryPage<Audit>> {
  return adminJson<HistoryPage<Audit>>('/api/v1/admin/security-logs?page='+page,{
    signal,errorMessage:mappedAdminError(messages,'Could not complete the action. Try again.'),
  });
}

function AdminAccountStatus({user}:{user:AdminAccount}) {
  return <AdminStatusBadge state={!user.active?'disabled':user.bound?'active':'pending'}/>;
}

function AdminRoleField({value,disabled,onValueChange}:{value:Role;disabled:boolean;onValueChange:(value:string)=>void}) {
  return <AdminSelectField label="Role" value={value} disabled={disabled} onValueChange={onValueChange}>
    <option value="MENTOR">{adminRoleLabels.MENTOR}</option><option value="SYSTEM_ADMIN">{adminRoleLabels.SYSTEM_ADMIN}</option>
  </AdminSelectField>;
}
function AdminAccountIdentity({user,showRole=false}:{user:AdminAccount;showRole?:boolean}) {
  return <AdminRecordIdentity className="staff-identity" name={user.displayName || user.email}
    details={[user.displayName&&user.email,showRole&&adminRoleLabels[user.role]]}/>;
}
export function AdminAccountsManagement({ownId}:{ownId:string}) {
  const compact=useCompactRecords();
  const {records:accounts,isFetching,error:listError,accessDenied}=useAdminList<AdminAccount>(adminAccountsResource);
  const [createAccount,createState]=useCreate<Pick<AdminAccount,'email'|'role'>,Error,AdminAccount>(
    adminAccountsResource,{}, {mutationMode:'pessimistic'},
  );
  const [updateAccount,updateState]=useUpdate<AdminAccount>(adminAccountsResource,{}, {mutationMode:'pessimistic'});
  const users=accounts??[];
  const loaded=accounts!==undefined;
  const queryClient=useQueryClient();
  const [showAdd,setShowAdd] = useState(false);
  const addTrigger=useRef<HTMLButtonElement>(null);
  const {confirmation,requestConfirmation,clearConfirmation}=useAdminConfirmation();
  const [draft,setDraft] = useState<{original:AdminAccount;role:Role;active:boolean}|null>(null);
  const editDirty=!!draft&&(draft.role!==draft.original.role||draft.active!==draft.original.active);
  const [email,setEmail] = useState('');
  const [role,setRole] = useState<Role>('MENTOR');
  const {busy:actionBusy,error,setError,area:feedbackArea,run,feedback}=useAdminAction<'approve'|'edit'>('approve',messages,'Could not confirm the change. Reload the app before trying again.');
  const changingData=actionBusy||createState.isPending||updateState.isPending;
  const busy=isFetching||changingData||accessDenied;
  const showInfo=useAdminInfo();
  async function refreshAudit() {
    await queryClient.invalidateQueries({queryKey:auditKeys.security});
  }
  function closeAdd() {
    if(!canLeaveDraft())return;
    setEmail('');setRole('MENTOR');setShowAdd(false);
    if(feedbackArea==='approve'){setError('');}
  }
  function add(e:FormEvent) {
    e.preventDefault();
    void run(async()=>{
      await createAccount(adminAccountsResource,{data:{email,role}},{returnPromise:true});
      setEmail('');setRole('MENTOR');
      await refreshAudit();
      setShowAdd(false);
      showInfo('User added','They can sign in with this email if their Google account allows access');
    },'approve');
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
    void run(async()=>{
      const previousData=users.find(user=>user.id===original.id);
      if(!previousData)throw new AdminDisplayError('This user account was not found');
      await updateAccount(adminAccountsResource,{id:original.id,previousData,data:{role,active}},{returnPromise:true});
      if(original.id===ownId){location.reload();return;}
      setDraft(null);
      showInfo('Access updated');await refreshAudit();
    },'edit');
  }
  const name=(id:string)=>users.find(u=>u.id===id)?.email || id;
  function editButton(user:AdminAccount){
    return <AdminEditButton target={user.email} aria-controls={draft?.original.id===user.id?'admin-edit-dialog':undefined}
      disabled={busy} onClick={()=>edit(user)}/>;
  }
  const table=!compact&&users.length>0;
  const title=countedTitle('Users',loaded?users.length:undefined);
  const actions=!accessDenied&&<Flex align="center" gap="2">
    <AdminAudit kind="security" read={readSecurityAudit} renderEntry={log=>
      <AdminDetails compactLabels fields={[
        ['Time',<AdminTimestamp value={log.occurredAt} full/>],
        ['Action',historyActionLabel(log.action)],
        ['Changed by',name(log.actorId)],
        ['Account',name(log.targetUserId)],
      ]}/>}/>
    <AdminAddButton ref={addTrigger} busy={busy} disabled={!loaded} onClick={()=>setShowAdd(true)}>Add user</AdminAddButton>
  </Flex>;
  return <AdminTabPage title="Users" data-reload-busy={changingData} data-reload-dirty={!!email || role !== 'MENTOR' || editDirty || !!confirmation}>
      <AdminPageText>Mentors manage students and attendance. System Admins also manage users, kiosks and Sync.</AdminPageText>
      <AdminPageSection label="User accounts" title={table?undefined:title} menu={table?undefined:actions}>
        {listError&&!loaded&&!error&&<AdminError page>{accessDenied?'You no longer have access to users':'Could not load users. Try reloading the app.'}</AdminError>}
        {!loaded?(!listError&&(isFetching?<AdminLoading page>Loading users…</AdminLoading>:<AdminError page>Could not load users</AdminError>)):
          users.length===0?<AdminEmptyState page>No users yet</AdminEmptyState>:
          compact?<AdminRecordList label="User accounts">
            {users.map(user=><AdminIdentityActionCard key={user.id} data-account-record={user.id}
              identity={<AdminAccountIdentity user={user} showRole/>} status={<AdminAccountStatus user={user}/>} action={editButton(user)}/>)}
          </AdminRecordList>:
          <AdminDataTable caption="User accounts">
            <Table.Header><AdminTableTitleRow title={title} columns={4} trailing={actions}/><AdminTableRow>
              <AdminLeadingColumnHeader>Account</AdminLeadingColumnHeader><Table.ColumnHeaderCell>Role</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>Status</Table.ColumnHeaderCell><AdminActionsColumnHeader/>
            </AdminTableRow></Table.Header>
            <Table.Body>{users.map(user=><AdminTableRow key={user.id} data-account-record={user.id}>
              <AdminRowHeaderCell><AdminAccountIdentity user={user}/></AdminRowHeaderCell><Table.Cell><Text wrap="nowrap">{adminRoleLabels[user.role]}</Text></Table.Cell>
              <Table.Cell><AdminAccountStatus user={user}/></Table.Cell><Table.Cell justify="end">{editButton(user)}</Table.Cell>
            </AdminTableRow>)}</Table.Body>
          </AdminDataTable>}
      </AdminPageSection>
      {showAdd&&<AdminDialog formLayout id="admin-add-dialog" title="Add user" description="Enter a Google account email and choose a role. No invitation email is sent." onDismiss={closeAdd} restoreFocus={()=>addTrigger.current}>
        <AdminEvenControlForm onSubmit={add} aria-labelledby="admin-add-dialog-title" feedback={feedback('approve')}
          actions={<AdminSubmitActions cancelDisabled={busy} onCancel={closeAdd} submitDisabled={busy||!loaded}>{busy?'Adding…':'Add'}</AdminSubmitActions>}>
          <AdminTextField label="Google account email" autoComplete="email" autoCapitalize="none" type="email" required maxLength={254} data-reload-value="" value={email} onChange={e=>setEmail(e.target.value)} disabled={busy} />
          <AdminRoleField value={role} disabled={busy} onValueChange={value=>setRole(value as Role)}/>
        </AdminEvenControlForm>
      </AdminDialog>}
      {draft&&<AdminDialog formLayout id="admin-edit-dialog" title="Edit user" description={draft.original.email} onDismiss={closeEdit}>
        <AdminEvenControlForm aria-labelledby="admin-edit-dialog-title" onSubmit={save} feedback={feedback('edit')}
          actions={<AdminSubmitActions cancelDisabled={changingData} onCancel={closeEdit} submitDisabled={busy||!editDirty}>{changingData?'Saving…':'Save'}</AdminSubmitActions>}>
            <AdminRoleField value={draft.role} disabled={busy} onValueChange={value=>setDraft({...draft,role:value as Role})}/>
            <AdminAvailabilityField label="Account status" checked={draft.active}
              disabled={busy} onCheckedChange={active=>setDraft({...draft,active})}/>
        </AdminEvenControlForm>
      </AdminDialog>}
      {confirmation&&<AdminConfirmationDialog id="user-access-confirmation" confirmation={confirmation} onDismiss={clearConfirmation} busy={busy}/>}
  </AdminTabPage>;
}
