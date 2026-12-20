import * as Collapsible from '@radix-ui/react-collapsible';
import { useQuery } from '@tanstack/react-query';
import { useMediaQuery } from './use-media-query.js';
import { Badge, Button, Card, DataList, Flex, Heading, IconButton, Link, Separator, Table, Text, TextField } from '@radix-ui/themes';
import { KioskTestBarcodes } from './kiosk-test-barcodes.js';
import { AdminAddButton, AdminBinaryControl, AdminError } from './admin-controls.js';
import { AdminDialog } from './admin-dialog.js';
import { TabRefreshButton } from './refresh-icon.js';
import { useEffect,useState, type FormEvent } from 'react';
import { HttpError } from 'ra-core';
import { useAdminInfo } from './admin-notifications.js';
import { kiosksResource, useAdminList } from './data-provider.js';
import './kiosks.css';
import { appFetch, canLeaveDraft } from '../../../packages/shared/src/browser-update.js';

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
  activation_changed:'The active kiosk has changed. Refresh the list before trying again.',
  invalid_input:'Check the pairing code and kiosk name',
  not_found:'This kiosk is unavailable or revoked',
  rate_limited:'Too many attempts. Wait a minute and try again.',
};
async function api<T>(path='',method='GET',body?:unknown,signal?:AbortSignal):Promise<T> {
  const response=await appFetch('/api/v1/admin/kiosks'+path,{method,cache:'no-store',credentials:'same-origin',signal,
    ...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
  if(response.status===401||response.status===403) {location.reload();throw new Error('Access ended');}
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(messages[data.error]||'Could not complete the request. Try again.');
  return data as T;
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

function KioskStatus({device}:{device:Device}){
  return <Badge size="1" radius="full" color={device.status==='active'?'jade':device.status==='revoked'?'red':'gray'}
    variant={device.status==='active'?'soft':'outline'}>
    {device.status==='active'?'Active':device.status==='standby'?'Standby':'Revoked'}
  </Badge>;
}

function KioskActivity({device}:{device:Device}){
  return <DataList.Root size="1" className="kiosk-activity">
    <DataList.Item><DataList.Label minWidth="0">Registered</DataList.Label><DataList.Value><KioskTimestamp value={device.registeredAt}/></DataList.Value></DataList.Item>
    {device.activation&&<DataList.Item><DataList.Label minWidth="0">Activated</DataList.Label><DataList.Value><KioskTimestamp value={device.activation.openedAt}/></DataList.Value></DataList.Item>}
    <DataList.Item><DataList.Label minWidth="0">Last seen</DataList.Label><DataList.Value>{device.lastSeenAt?<KioskTimestamp value={device.lastSeenAt}/>:'Not connected yet'}</DataList.Value></DataList.Item>
  </DataList.Root>;
}

function KioskTestControl({device,busy,compact,setTestMode}:{device:Device;busy:boolean;compact:boolean;setTestMode:(device:Device,test:KioskTest|null)=>void}){
  const test=useCurrentTest(device.test);
  const [barcodeTestId,setBarcodeTestId]=useState<string|null>(null);
  const barcodeDialogId='kiosk-test-barcodes-'+device.id;
  const barcodeOpen=!!test&&barcodeTestId===test.id;
  if(device.status==='revoked')return null;
  return <Flex align="center" justify={compact?'between':'start'} gap="2">
    {compact&&<Text size="2">Test mode</Text>}
    <Flex className="kiosk-test-tools" align="center" gap="2">
      <AdminBinaryControl label="Test mode" checked={!!test} disabled={busy}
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

function KioskActions({device,compact,busy,edit,editing,revoke}:{device:Device;compact:boolean;busy:boolean;edit:(device:Device)=>void;editing:boolean;revoke:(device:Device)=>void}){
  if(device.status==='revoked')return null;
  return <Flex className="kiosk-table-actions" gap="3" wrap="wrap" align="center" justify={compact?"between":"end"}>
    <Button size="2" variant="soft" color="red" disabled={busy} onClick={()=>revoke(device)}>Revoke</Button>
    <Button size="2" variant="soft" color="gray" aria-label={'Edit '+device.label} aria-haspopup="dialog"
      aria-controls={editing?'kiosk-edit-dialog':undefined} disabled={busy} onClick={()=>edit(device)}>Edit</Button>
  </Flex>;
}

function KioskAuditEntries({devices}:{devices:Device[]|undefined}){
  const audit=useQuery({
    queryKey:['admin','kiosk-audit'],
    queryFn:async({signal})=>(await api<{logs:Audit[]}>('/audit','GET',undefined,signal)).logs,
    retry:false,
    gcTime:0,
    refetchOnWindowFocus:false,
    refetchOnReconnect:false,
  });
  return <Flex asChild direction="column" gap="3"><section aria-label="Recent kiosk activity">
    <Separator size="4"/>
    {audit.isFetching?<Text role="status" color="gray" size="2">Loading kiosk activity…</Text>:
      audit.isError?<Flex direction="column" gap="2" align="start">
        <AdminError>Could not load kiosk activity</AdminError>
        <Button type="button" size="2" variant="soft" color="gray" onClick={()=>void audit.refetch()}>Retry</Button>
      </Flex>:
      !audit.data?.length?<Text size="2" color="gray">No recorded kiosk activity</Text>:
      <Flex asChild direction="column" gap="2"><ul className="kiosk-audit-list" aria-label="Kiosk audit">
        {audit.data.map(log=><li key={log.id}><Card size="1" variant="surface"><Flex direction="column" gap="1">
          <Text size="2" weight="medium">{log.action.replaceAll('_',' ')}</Text>
          <Text size="2">{devices?.find(device=>device.id===log.deviceId)?.label||log.deviceId}</Text>
          {log.detail&&<Text size="2">{log.detail}</Text>}
          <Text size="1" color="gray">{new Date(log.occurredAt).toLocaleString()} · {log.actorId}</Text>
        </Flex></Card></li>)}
      </ul></Flex>}
  </section></Flex>;
}

function KioskAudit({devices}:{devices:Device[]|undefined}){
  const [open,setOpen]=useState(false);
  return <Collapsible.Root open={open} onOpenChange={setOpen}>
    <Card size="2" variant="surface">
      <Flex direction="column" gap="3">
        <Collapsible.Trigger asChild>
          <Button type="button" size="2" variant="ghost" color="gray">
            <Flex asChild width="100%" align="center" justify="between" gap="3"><span>
              <Text weight="medium">Kiosk audit</Text>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                <path d={open?'m4 10 4-4 4 4':'m4 6 4 4 4-4'}/>
              </svg>
            </span></Flex>
          </Button>
        </Collapsible.Trigger>
        <Collapsible.Content>{open&&<KioskAuditEntries devices={devices}/>}</Collapsible.Content>
      </Flex>
    </Card>
  </Collapsible.Root>;
}

export function KioskManagement(){
  const compact=useMediaQuery('(max-width: 699px)');
  const {records:devices,meta,updatedAt,isFetching,error:listError,refetch,accessDenied}=useAdminList<Device>(kiosksResource);
  const activeActivationId:string|null=meta?.activeActivationId??null;
  const loaded=devices!==undefined;
  const [showAdd,setShowAdd]=useState(false);
  const [draft,setDraft]=useState<{id:string;original:string;value:string;wasActive:boolean;active:boolean;expectedActivationId:string|null}|null>(null);
  const editedDevice=devices?.find(device=>device.id===draft?.id);
  const editDirty=!!draft&&(draft.original!==draft.value.trim()||draft.wasActive!==draft.active);
  const kioskUrl=new URL('/kiosk/',location.origin).href;
  const [code,setCode]=useState(''),[label,setLabel]=useState('');
  const [actionBusy,setActionBusy]=useState(false);
  const busy=isFetching||actionBusy||accessDenied;
  const [error,setError]=useState('');
  const showInfo=useAdminInfo();
  const [feedbackArea,setFeedbackArea]=useState<'pair'|'list'|'edit'>('list');
  async function refresh(){await refetch({cancelRefetch:false});}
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
  function pair(e:FormEvent){e.preventDefault();void run(async()=>{await api('/pair','POST',{code:code.trim().toUpperCase(),label});setCode('');setLabel('');await refresh();setShowAdd(false);showInfo('Kiosk approved','Activate it when ready; the kiosk updates automatically');},'pair');}
  function openEdit(device:Device){
    const active=device.status==='active';
    setError('');
    setDraft({id:device.id,original:device.label,value:device.label,wasActive:active,active,expectedActivationId:activeActivationId});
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
    const action=draft.active===draft.wasActive?null:draft.active?'activate':'deactivate';
    if(action&&!window.confirm(action==='activate'?'Activate '+name+'? Any current active kiosk will become standby.':'Deactivate '+name+'? No kiosk will be active.'))return;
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
            await refresh();
            throw new Error('Name saved, but the status didn’t change. '+(e instanceof Error?e.message:'Try again.'));
          }
          throw e;
        }
      }
      await refresh();setDraft(null);showInfo(renaming&&!action?'Kiosk renamed':'Kiosk updated');
    },'edit');
  }
  function revoke(device:Device){
    if(busy||!window.confirm('Revoke '+device.label+'? This device will need to be paired again.'))return;
    void run(async()=>{
      await api('/'+device.id+'/revoke','POST',{expectedActivationId:activeActivationId});
      await refresh();showInfo('Kiosk updated');
    });
  }
  function setTestMode(device:Device,test:KioskTest|null){
    if(busy)return;
    if(!test&&device.status==='active'&&!window.confirm('Start test mode on the active kiosk? Until the test ends, scans on this kiosk won’t count toward attendance.'))return;
    void run(async()=>{
      await api('/'+device.id+'/test','POST',{enabled:!test,expectedTestId:test?.id??null});
      await refresh();
      showInfo(test?'Test mode ended':'Test mode started',
        'Refresh '+device.label+' from the kiosk screen to '+(test?'see the change':'begin testing'));
    });
  }
  function feedback(area:'pair'|'list'|'edit'){
    return feedbackArea===area&&error&&<AdminError>{error}</AdminError>;
  }
  function testControl(device:Device){
    return <KioskTestControl device={device} busy={busy} compact={compact} setTestMode={setTestMode}/>;
  }
  function actions(device:Device){
    return <KioskActions device={device} compact={compact} busy={busy} edit={openEdit} editing={draft?.id===device.id} revoke={revoke}/>;
  }
  return <Flex asChild direction="column" gap="4">
    <section className="kiosk-management" aria-label="Kiosk management" data-stark-radix
      data-reload-busy={actionBusy} data-reload-dirty={!!code || !!label || editDirty}>
      <Flex asChild direction="column" gap="4">
        <header>
          <h2 className="admin-section-heading">Kiosks</h2>
          <Text as="p">Open <Link href={kioskUrl} target="_blank" rel="noopener noreferrer">{kioskUrl}</Link> on the kiosk device to pair it. Only one device can be active at a time.</Text>
          <Flex role="group" aria-label="Kiosk actions" align="center" justify="between" gap="2" wrap="wrap">
            <AdminAddButton aria-controls={showAdd?'kiosk-add-dialog':undefined} disabled={busy} onClick={()=>setShowAdd(true)}>Add kiosk</AdminAddButton>
            <TabRefreshButton updatedAt={updatedAt} disabled={busy} onClick={()=>{setError('');void refresh();}}/>
          </Flex>
        </header>
      </Flex>
      <section aria-label="Registered kiosk devices">
        {feedback('list')}
        {listError&&!loaded&&!error&&<AdminError>{accessDenied?'You no longer have access to kiosks':'Could not load kiosks. Try Refresh'}</AdminError>}
        {!devices?<p>{isFetching?'Loading devices…':'Device list unavailable'}</p>:
          devices.length===0?<p>No registered kiosks</p>:
          compact?<Flex direction="column" gap="3" role="list" aria-label="Registered kiosks">
            {devices.map(device=><Card key={device.id} size="2" variant="surface" role="listitem" data-kiosk-record={device.id}>
              <Flex direction="column" gap="3">
                <Flex align="center" justify="between" gap="3"><Heading className="kiosk-device-name" as="h3" size="3">{device.label}</Heading><KioskStatus device={device}/></Flex>
                <Separator size="4"/>
                <KioskActivity device={device}/>
                {testControl(device)}
                {device.status!=='revoked'&&<><Separator size="4"/>{actions(device)}</>}
              </Flex>
            </Card>)}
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
            <Table.Body>{devices.map(device=><Table.Row key={device.id} align="start" data-kiosk-record={device.id}>
              <Table.RowHeaderCell className="kiosk-device-name">{device.label}</Table.RowHeaderCell>
              <Table.Cell><KioskStatus device={device}/></Table.Cell>
              <Table.Cell><KioskActivity device={device}/></Table.Cell>
              <Table.Cell>{testControl(device)}</Table.Cell>
              <Table.Cell>{actions(device)}</Table.Cell>
            </Table.Row>)}</Table.Body>
          </Table.Root>}
      </section>
      {showAdd&&<AdminDialog id="kiosk-add-dialog" title="Add kiosk" description="Open the kiosk page on the device and generate a pairing code. Enter it here within 10 minutes." onDismiss={closeAdd}>
        <Flex asChild direction="column" gap="3">
          <form aria-labelledby="kiosk-add-dialog-title" onSubmit={pair}>
            <Flex asChild direction="column" gap="1"><label><Text size="2" weight="medium">Pairing code</Text>
              <TextField.Root data-reload-value="" value={code} onChange={e=>setCode(e.target.value.toUpperCase())} maxLength={10} autoCapitalize="characters" autoComplete="off" required disabled={busy}/>
            </label></Flex>
            <Flex asChild direction="column" gap="1"><label><Text size="2" weight="medium">Kiosk name</Text>
              <TextField.Root data-reload-value="" value={label} onChange={e=>setLabel(e.target.value)} maxLength={80} required disabled={busy}/>
            </label></Flex>
            <Flex justify="end" gap="3"><Button type="button" variant="soft" color="gray" disabled={busy} onClick={closeAdd}>Close</Button><Button type="submit" highContrast disabled={busy||!loaded}>{busy?'Adding…':'Add'}</Button></Flex>
            {feedback('pair')}
          </form>
        </Flex>
      </AdminDialog>}
      {draft&&<AdminDialog id="kiosk-edit-dialog" title="Edit kiosk" onDismiss={closeEdit}>
        <Flex asChild direction="column" gap="3">
          <form aria-labelledby="kiosk-edit-dialog-title" onSubmit={saveEdit}>
            <Flex asChild direction="column" gap="1"><label><Text size="2" weight="medium">Kiosk name</Text>
              <TextField.Root value={draft.value} data-reload-value={draft.original}
                onChange={e=>setDraft({...draft,value:e.target.value})} maxLength={80} required disabled={busy||editedDevice?.status==='revoked'}/>
            </label></Flex>
            <Flex align="center" justify="between" gap="3" wrap="wrap">
              <Text size="2" weight="medium">Kiosk status</Text>
              <AdminBinaryControl label="Kiosk status" offLabel="Standby" onLabel="Active" checked={draft.active}
                disabled={busy||editedDevice?.status==='revoked'} onCheckedChange={active=>setDraft({...draft,active})}/>
            </Flex>
            <Flex justify="end" gap="3">
              <Button type="button" variant="soft" color="gray" disabled={actionBusy} onClick={closeEdit}>Cancel</Button>
              <Button highContrast type="submit" disabled={busy||!editedDevice||editedDevice.status==='revoked'||!editDirty||!draft.value.trim()}>{actionBusy?'Saving…':'Save'}</Button>
            </Flex>
            {feedback('edit')}
          </form>
        </Flex>
      </AdminDialog>}
      {!accessDenied&&<KioskAudit devices={devices}/>}
    </section>
  </Flex>;
}
