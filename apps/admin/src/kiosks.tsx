import { AdminAudit, AuditRecordDetails, auditKeys, type HistoryPage } from './admin-audit.js';
import { useMediaQuery } from './use-media-query.js';
import { Card, DataList, Flex, Heading, IconButton, Link, Separator, Table, Text } from '@radix-ui/themes';
import { KioskTestBarcodes } from './kiosk-test-barcodes.js';
import { AdminPrimaryButton, AdminLoading, AdminEmptyState, AdminAddButton, AdminBinaryControl, AdminAvailabilityField, AdminButton, AdminEditButton, AdminFormActions, AdminFormFields, AdminStatusBadge, AdminTextField, AdminError, AdminTableRow } from './admin-controls.js';
import { AdminDialog, AdminConfirmationDialog, useAdminConfirmation } from './admin-dialog.js';
import { useEffect,useState, type FormEvent, type ReactNode } from 'react';
import { HttpError } from 'ra-core';
import { useQueryClient } from '@tanstack/react-query';
import { useAdminInfo } from './admin-notifications.js';
import { kiosksResource, useAdminList } from './data-provider.js';
import './kiosks.css';
import { canLeaveDraft } from '../../../packages/shared/src/browser-update.js';
import { adminJson, mappedAdminError } from './admin-api.js';

type KioskTest={id:string;expiresAt:string};
type Device = {id:string;label:string;status:'active'|'standby'|'revoked';registeredAt:string;lastSeenAt:string|null;
  revokedAt:string|null;activation:{id:string;openedAt:string}|null;test?:KioskTest|null};
type Audit = {id:string;deviceId:string;actorId:string;action:string;detail:string|null;occurredAt:string};
const recentDateTime=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const olderDateTime=new Intl.DateTimeFormat(undefined,{year:'2-digit',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
function KioskTimestamp({value}:{value:string}){
  const date=new Date(value);
  const format=date.getFullYear()===new Date().getFullYear()?recentDateTime:olderDateTime;
  return <time dateTime={value}>{format.format(date)}</time>;
}
const messages:Record<string,string> = {
  pairing_invalid:'The pairing code is invalid, expired or already used. Ask the kiosk for a new code.',
  test_changed:'Test mode changed on this kiosk. Refresh the list and try again.',
  activation_changed:'This kiosk’s status has changed. Refresh the list before trying again.',
  invalid_input:'Check the pairing code and kiosk name',
  not_found:'This kiosk is unavailable or revoked',
  rate_limited:'Too many attempts. Wait a minute and try again.',
};
const kioskError=mappedAdminError(messages,'Could not complete the request. Try again.');
function api<T>(path='',method='GET',body?:unknown,signal?:AbortSignal):Promise<T> {
  return adminJson<T>('/api/v1/admin/kiosks'+path,{method,body,signal,empty:'object',errorMessage:kioskError});
}
function useCurrentTest(candidate:KioskTest|null|undefined){
  const [expiredId,setExpiredId]=useState<string|null>(null);
  const test=candidate&&candidate.id!==expiredId&&Date.parse(candidate.expiresAt)>Date.now()?candidate:null;
  useEffect(()=>{
    if(!test)return;
    const timer=window.setTimeout(()=>setExpiredId(test.id),Math.max(0,Date.parse(test.expiresAt)-Date.now()));
    return()=>clearTimeout(timer);
  },[test]);
  return test;
}

function KioskListedTest({device,children}:{device:Device;children:(test:KioskTest|null)=>ReactNode}){
  return children(useCurrentTest(device.status==='revoked'?null:device.test));
}

function KioskStatus({device}:{device:Device}){
  return <AdminStatusBadge state={device.status==='standby'?'disabled':device.status}/>;
}

function KioskActivity({device}:{device:Device}){
  return <DataList.Root size="1" className="kiosk-activity">
    <DataList.Item><DataList.Label minWidth="0">Registered</DataList.Label><DataList.Value><KioskTimestamp value={device.registeredAt}/></DataList.Value></DataList.Item>
    {device.activation&&<DataList.Item><DataList.Label minWidth="0">Activated</DataList.Label><DataList.Value><KioskTimestamp value={device.activation.openedAt}/></DataList.Value></DataList.Item>}
    <DataList.Item><DataList.Label minWidth="0">Last seen</DataList.Label><DataList.Value>{device.lastSeenAt?<KioskTimestamp value={device.lastSeenAt}/>:'Not connected yet'}</DataList.Value></DataList.Item>
  </DataList.Root>;
}

function KioskTestControl({device,test,busy,compact,setTestMode}:{device:Device;test:KioskTest|null;busy:boolean;compact:boolean;setTestMode:(device:Device,test:KioskTest|null)=>void}){
  const [barcodeTestId,setBarcodeTestId]=useState<string|null>(null);
  const barcodeDialogId='kiosk-test-barcodes-'+device.id;
  const barcodeOpen=!!test&&barcodeTestId===test.id;
  if(device.status==='revoked')return null;
  return <Flex align="center" justify={compact?'between':'start'} gap="2">
    {compact&&<Text size="2">Test mode</Text>}
    <Flex className="kiosk-test-tools" align="center" gap="2">
      <AdminBinaryControl label="Test mode" onColor="amber" checked={!!test} disabled={busy}
        onCheckedChange={()=>setTestMode(device,test)}/>
      {test&&<IconButton size="2" variant="ghost" color="gray" aria-label="Show test barcodes" title="Show test barcodes" aria-haspopup="dialog"
        aria-controls={barcodeOpen?barcodeDialogId:undefined} disabled={busy} onClick={()=>setBarcodeTestId(test.id)}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
          <path d="M2 4h2v16H2zm4 0h1v16H6zm3 0h3v16H9zm5 0h1v16h-1zm3 0h2v16h-2zm4 0h1v16h-1z"/>
        </svg>
      </IconButton>}
      {barcodeOpen&&<KioskTestBarcodes id={barcodeDialogId} onDismiss={()=>setBarcodeTestId(null)} />}
    </Flex>
  </Flex>;
}

function KioskActions({device,busy,edit,editing}:{device:Device;busy:boolean;edit:(device:Device)=>void;editing:boolean}){
  if(device.status==='revoked')return null;
  return <Flex className="kiosk-table-actions" justify="end">
    <AdminEditButton target={device.label} aria-controls={editing?'kiosk-edit-dialog':undefined}
      disabled={busy} onClick={()=>edit(device)}/>
  </Flex>;
}

async function readKioskAudit(page:number,signal:AbortSignal) {
  return api<HistoryPage<Audit>>('/audit?page='+page,'GET',undefined,signal);
}

function KioskAudit({devices}:{devices:Device[]|undefined}){
  return <AdminAudit kind="kiosk" read={readKioskAudit} listClassName="kiosk-audit-list" renderEntry={log=>
    <AuditRecordDetails fields={[
      ['Time',new Date(log.occurredAt).toLocaleString()],
      ['Action',log.action.replaceAll('_',' ')],
      ['Actor',log.actorId],
      ['Kiosk',devices?.find(device=>device.id===log.deviceId)?.label||log.deviceId],
      ...(log.detail?[['Details',log.detail] as const]:[]),
    ]}/>
  }/>;
}

export function KioskManagement(){
  const compact=useMediaQuery('(max-width: 699px)');
  const queryClient=useQueryClient();
  const {records:devices,isFetching,error:listError,refetch,accessDenied}=useAdminList<Device>(kiosksResource);
  const loaded=devices!==undefined;
  const [showAdd,setShowAdd]=useState(false);
  const {confirmation,requestConfirmation,clearConfirmation}=useAdminConfirmation();
  const [draft,setDraft]=useState<{id:string;original:string;value:string;wasEnabled:boolean;enabled:boolean;expectedActivationId:string|null}|null>(null);
  const editedDevice=devices?.find(device=>device.id===draft?.id);
  const editDirty=!!draft&&(draft.original!==draft.value.trim()||draft.wasEnabled!==draft.enabled);
  const kioskUrl=new URL('/kiosk/',location.origin).href;
  const [code,setCode]=useState(''),[label,setLabel]=useState('');
  const [actionBusy,setActionBusy]=useState(false);
  const busy=isFetching||actionBusy||accessDenied;
  const [error,setError]=useState('');
  const showInfo=useAdminInfo();
  const [feedbackArea,setFeedbackArea]=useState<'pair'|'list'|'edit'>('list');
  async function refreshAfterWrite(){
    await Promise.all([refetch({cancelRefetch:false}),queryClient.invalidateQueries({queryKey:auditKeys.kiosk})]);
  }
  async function run(action:()=>Promise<void>,area:'pair'|'list'|'edit'='list'){
    setFeedbackArea(area);setActionBusy(true);setError('');
    try{await action();}
    catch(e){setError(e instanceof HttpError?messages[e.message]||'Could not load kiosks. Please refresh.':e instanceof Error?e.message:'Request failed');}
    finally{setActionBusy(false);}
  }
  function closeAdd(){
    if(!canLeaveDraft())return;
    setCode('');setLabel('');setShowAdd(false);
    if(feedbackArea==='pair'){setError('');}
  }
  function pair(e:FormEvent){e.preventDefault();void run(async()=>{await api('/pair','POST',{code:code.trim().toUpperCase(),label});setCode('');setLabel('');await refreshAfterWrite();setShowAdd(false);showInfo('Kiosk approved','Open Edit to enable it when ready');},'pair');}
  function openEdit(device:Device){
    setError('');
    const enabled=device.status==='active';
    setDraft({id:device.id,original:device.label,value:device.label,wasEnabled:enabled,enabled,
      expectedActivationId:device.activation?.id??null});
  }
  function closeEdit(){
    if(actionBusy)return;
    setDraft(null);
    if(feedbackArea==='edit')setError('');
  }
  function saveEdit(event:FormEvent){
    event.preventDefault();
    if(!draft||!editedDevice||editedDevice.status==='revoked'||busy||!editDirty)return;
    const name=draft.value.trim();
    if(!name)return;
    const action=draft.enabled===draft.wasEnabled?null:draft.enabled?'activate':'deactivate';
    if(action){
      requestConfirmation({title:(action==='activate'?'Enable ':'Disable ')+name+'?',description:action==='activate'?'Other kiosks will stay as they are':'This kiosk will stop accepting scans',action:action==='activate'?'Enable':'Disable',onConfirm:saveConfirmed});
    }else saveConfirmed();
  }
  function saveConfirmed(){
    if(!draft||!editedDevice||editedDevice.status==='revoked'||busy||!editDirty)return;
    const name=draft.value.trim();
    if(!name)return;
    const action=draft.enabled===draft.wasEnabled?null:draft.enabled?'activate':'deactivate';
    void run(async()=>{
      const renaming=name!==draft.original;
      if(renaming){
        await api('/'+draft.id,'PATCH',{label:name});
        setDraft({...draft,original:name});
      }
      if(action){
        try{await api('/'+draft.id+'/'+action,'POST',{expectedActivationId:draft.expectedActivationId});}
        catch(e){
          if(renaming){
            await refreshAfterWrite();
            throw new Error('Name saved, but the status didn’t change. '+(e instanceof Error?e.message:'Try again.'));
          }
          throw e;
        }
      }
      await refreshAfterWrite();setDraft(null);showInfo(action?(draft.enabled?'Kiosk activated':'Kiosk disabled'):'Kiosk renamed');
    },'edit');
  }
  function revoke(device:Device){
    if(busy||device.status==='revoked')return;
    requestConfirmation({title:'Revoke '+device.label+'?',description:'This device will need to be paired again',action:'Revoke',danger:true,onConfirm:()=>revokeConfirmed(device)});
  }
  function revokeConfirmed(device:Device){
    if(busy||device.status==='revoked')return;
    void run(async()=>{
      await api('/'+device.id+'/revoke','POST',{expectedActivationId:device.activation?.id??null});
      await refreshAfterWrite();setDraft(null);showInfo('Kiosk revoked');
    },'edit');
  }
  function setTestMode(device:Device,test:KioskTest|null){
    if(busy)return;
    if(!test&&device.status==='active'){
      requestConfirmation({title:'Start test mode?',description:'Until the test ends, scans on this kiosk won’t count toward attendance',action:'Start test',onConfirm:()=>changeTestMode(device,test)});
    }else changeTestMode(device,test);
  }
  function changeTestMode(device:Device,test:KioskTest|null){
    if(busy)return;
    void run(async()=>{
      await api('/'+device.id+'/test','POST',{enabled:!test,expectedTestId:test?.id??null});
      await refreshAfterWrite();
      showInfo(test?'Test mode ended':'Test mode started',
        'Refresh '+device.label+' from the kiosk screen to '+(test?'see the change':'begin testing'));
    });
  }
  function feedback(area:'pair'|'list'|'edit'){
    return feedbackArea===area&&error&&<AdminError>{error}</AdminError>;
  }
  function testControl(device:Device,test:KioskTest|null){
    return <KioskTestControl device={device} test={test} busy={busy} compact={compact} setTestMode={setTestMode}/>;
  }
  function actions(device:Device){
    return <KioskActions device={device} busy={busy} edit={openEdit} editing={draft?.id===device.id}/>;
  }
  return <Flex asChild direction="column" gap="4">
    <section className="kiosk-management" aria-label="Kiosk management" data-stark-radix
      data-reload-busy={actionBusy} data-reload-dirty={!!code || !!label || editDirty || !!confirmation}>
      <Flex asChild direction="column" gap="4">
        <header>
          <h2 className="admin-section-heading">Kiosks</h2>
          <Flex role="group" aria-label="Kiosk actions" gap="2" justify="between">
            <AdminAddButton aria-controls={showAdd?'kiosk-add-dialog':undefined} disabled={busy} onClick={()=>setShowAdd(true)}>Add kiosk</AdminAddButton>
            {!accessDenied&&<KioskAudit devices={devices}/>}
          </Flex>
          <Text as="p">Open <Link href={kioskUrl} target="_blank" rel="noopener noreferrer">{kioskUrl}</Link> on the kiosk device to pair it. Enable each kiosk you want ready to scan.</Text>
        </header>
      </Flex>
      <section aria-label="Registered kiosk devices">
        {feedback('list')}
        {listError&&!loaded&&!error&&<AdminError>{accessDenied?'You no longer have access to kiosks':'Could not load kiosks. Try reloading the app.'}</AdminError>}
        {!devices?(!listError&&(isFetching?<AdminLoading>Loading kiosks…</AdminLoading>:<AdminError>Could not load kiosks</AdminError>)):
          devices.length===0?<AdminEmptyState>No kiosks yet</AdminEmptyState>:
          compact?<Flex direction="column" gap="3" role="list" aria-label="Registered kiosks">
            {devices.map(device=><KioskListedTest key={device.id} device={device}>{test=><Card size="2" variant="surface" role="listitem" data-kiosk-record={device.id}>
              <Flex direction="column" gap="3">
                <Flex align="center" justify="between" gap="3"><Heading className="kiosk-device-name" as="h3" size="3">{device.label}</Heading><KioskStatus device={device}/></Flex>
                <Separator size="4"/>
                <KioskActivity device={device}/>
                {testControl(device,test)}
                {device.status!=='revoked'&&<><Separator size="4"/>{actions(device)}</>}
              </Flex>
            </Card>}</KioskListedTest>)}
          </Flex>:
          <Table.Root variant="surface" size="2">
            <caption className="admin-section-heading">Registered kiosks</caption>
            <Table.Header><Table.Row>
              <Table.ColumnHeaderCell>Kiosk</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>Status</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>Activity</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell>Test mode</Table.ColumnHeaderCell>
              <Table.ColumnHeaderCell justify="end">Actions</Table.ColumnHeaderCell>
            </Table.Row></Table.Header>
            <Table.Body>{devices.map(device=><KioskListedTest key={device.id} device={device}>{test=><AdminTableRow align="start" data-kiosk-record={device.id}>
              <Table.RowHeaderCell className="kiosk-device-name">{device.label}</Table.RowHeaderCell>
              <Table.Cell><KioskStatus device={device}/></Table.Cell>
              <Table.Cell><KioskActivity device={device}/></Table.Cell>
              <Table.Cell>{testControl(device,test)}</Table.Cell>
              <Table.Cell>{actions(device)}</Table.Cell>
            </AdminTableRow>}</KioskListedTest>)}</Table.Body>
          </Table.Root>}
      </section>
      {showAdd&&<AdminDialog formLayout id="kiosk-add-dialog" title="Add kiosk" description="Open the kiosk page on the device and generate a pairing code. Enter it here within 10 minutes." onDismiss={closeAdd}>
        <Flex asChild direction="column" gap="3">
          <form aria-labelledby="kiosk-add-dialog-title" onSubmit={pair}>
            <AdminFormFields>
              <AdminTextField label="Pairing code" data-reload-value="" value={code} onChange={e=>setCode(e.target.value.toUpperCase())} maxLength={10} autoCapitalize="characters" autoComplete="off" required disabled={busy}/>
              <AdminTextField label="Kiosk name" data-reload-value="" value={label} onChange={e=>setLabel(e.target.value)} maxLength={80} required disabled={busy}/>
            </AdminFormFields>
            <AdminFormActions><AdminButton disabled={busy} onClick={closeAdd}>Close</AdminButton><AdminPrimaryButton type="submit" disabled={busy||!loaded}>{busy?'Adding…':'Add'}</AdminPrimaryButton></AdminFormActions>
            {feedback('pair')}
          </form>
        </Flex>
      </AdminDialog>}
      {draft&&<AdminDialog formLayout id="kiosk-edit-dialog" title="Edit kiosk" onDismiss={closeEdit}>
        <Flex asChild direction="column" gap="3">
          <form aria-labelledby="kiosk-edit-dialog-title" onSubmit={saveEdit}>
            <AdminFormFields>
              <AdminTextField label="Kiosk name" value={draft.value} data-reload-value={draft.original}
                  onChange={e=>setDraft({...draft,value:e.target.value})} maxLength={80} required disabled={busy||editedDevice?.status==='revoked'}/>
              <AdminAvailabilityField label="Kiosk status" checked={draft.enabled}
                disabled={busy||!editedDevice||editedDevice.status==='revoked'} onCheckedChange={enabled=>setDraft({...draft,enabled})}/>
            </AdminFormFields>
            <AdminFormActions leading={<AdminButton color="red" disabled={busy||!editedDevice||editedDevice.status==='revoked'}
              onClick={()=>{if(editedDevice)revoke(editedDevice);}}>Revoke</AdminButton>}>
              <AdminButton disabled={actionBusy} onClick={closeEdit}>Cancel</AdminButton>
              <AdminPrimaryButton type="submit" disabled={busy||!editedDevice||editedDevice.status==='revoked'||!editDirty||!draft.value.trim()}>{actionBusy?'Saving…':'Save'}</AdminPrimaryButton>
            </AdminFormActions>
            {feedback('edit')}
          </form>
        </Flex>
      </AdminDialog>}
      {confirmation&&<AdminConfirmationDialog id="kiosk-action-confirmation" confirmation={confirmation} onDismiss={clearConfirmation} busy={busy}/>}
    </section>
  </Flex>;
}
