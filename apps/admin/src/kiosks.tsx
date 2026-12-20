import useMediaQuery from '@mui/material/useMediaQuery';
import { AdminButton, AdminIconButton, AdminSwitch, AdminTextField } from './admin-controls.js';
import { KioskTestBarcodes } from './kiosk-test-barcodes.js';
import { AddDialog } from './add-dialog.js';
import { TabRefreshButton } from './refresh-icon.js';
import { useEffect,useState, type FormEvent } from 'react';
import { DataTable, HttpError } from 'react-admin';
import { useAdminInfo } from './admin-notifications.js';
import { kiosksResource, useAdminList } from './data-provider.js';
import './staff.css';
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
async function api<T>(path='',method='GET',body?:unknown):Promise<T> {
  const response=await appFetch('/api/v1/admin/kiosks'+path,{method,cache:'no-store',credentials:'same-origin',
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
  const label=device.status==='active'?'Active':device.status==='standby'?'Standby':'Revoked';
  return <span className="management-card-badge" data-state={device.status}>{label}</span>;
}

function KioskActivity({device,includeStatus=false}:{device:Device;includeStatus?:boolean}){
  return <dl className="kiosk-activity">
    {includeStatus&&<><dt>Status</dt><dd><KioskStatus device={device}/></dd></>}
    <dt>Registered</dt><dd><KioskTimestamp value={device.registeredAt}/></dd>
    {device.activation&&<><dt>Activated</dt><dd><KioskTimestamp value={device.activation.openedAt}/></dd></>}
    <dt>Last seen</dt><dd>{device.lastSeenAt?<KioskTimestamp value={device.lastSeenAt}/>:'Not connected yet'}</dd>
  </dl>;
}

function KioskIdentity({device,busy,compact,setTestMode}:{device:Device;busy:boolean;compact:boolean;setTestMode:(device:Device,test:KioskTest|null)=>void}){
  const test=useCurrentTest(device.test);
  const [barcodeTestId,setBarcodeTestId]=useState<string|null>(null);
  const barcodeDialogId='kiosk-test-barcodes-'+device.id;
  const barcodeOpen=!!test&&barcodeTestId===test.id;
  return <div className="kiosk-table-identity">
    <strong>{device.label}</strong>
    {compact&&<KioskActivity device={device} includeStatus/>}
    {device.status!=='revoked'&&<div className="kiosk-test-control">
      <div className="kiosk-test-tools">
        <AdminSwitch compact label="Test mode" tone={test?'warning':'neutral'} checked={!!test} disabled={busy}
          onChange={()=>setTestMode(device,test)}>Test mode</AdminSwitch>
        {test&&<AdminIconButton aria-label="Show test barcodes" title="Show test barcodes" aria-haspopup="dialog"
          aria-controls={barcodeOpen?barcodeDialogId:undefined} disabled={busy} onClick={()=>setBarcodeTestId(test.id)}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
            <path d="M2 4h2v16H2zm4 0h1v16H6zm3 0h3v16H9zm5 0h1v16h-1zm3 0h2v16h-2zm4 0h1v16h-1z"/>
          </svg>
        </AdminIconButton>}
      </div>
      {test&&<small>Ends at {new Date(test.expiresAt).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})}</small>}
      {barcodeOpen&&<KioskTestBarcodes id={barcodeDialogId} onDismiss={()=>setBarcodeTestId(null)} />}
    </div>}
  </div>;
}

function KioskActions({device,busy,edit,editing,revoke}:{device:Device;busy:boolean;edit:(device:Device)=>void;editing:boolean;revoke:(device:Device)=>void}){
  if(device.status==='revoked')return null;
  return <div className="kiosk-table-actions">
    <AdminButton aria-label={'Edit '+device.label} aria-haspopup="dialog"
      aria-controls={editing?'kiosk-edit-dialog':undefined} disabled={busy} onClick={()=>edit(device)}>Edit</AdminButton>
    <AdminButton className="stark-danger" disabled={busy} onClick={()=>revoke(device)}>Revoke</AdminButton>
  </div>;
}
export function KioskManagement(){
  const compact=useMediaQuery('(max-width: 699px)',{noSsr:true});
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
  const [logs,setLogs]=useState<Audit[]|null>(null);
  const [feedbackArea,setFeedbackArea]=useState<'pair'|'list'|'audit'|'edit'>('list');
  async function refresh(){await refetch({cancelRefetch:false});}
  async function run(action:()=>Promise<void>,area:'pair'|'list'|'audit'|'edit'='list'){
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
  function feedback(area:'pair'|'list'|'audit'|'edit'){
    return feedbackArea===area&&error&&<p role="alert">{error}</p>;
  }
  return <section className="staff kiosk-management" aria-label="Kiosk management" data-reload-busy={actionBusy} data-reload-dirty={!!code || !!label || editDirty}>
    <header className="admin-tab-intro">
      <h2 className="admin-section-heading">Kiosks</h2>
      <p>Open <a href={kioskUrl} target="_blank" rel="noopener noreferrer">{kioskUrl}</a> on the kiosk device to pair it. Only one device can be active at a time.</p>
      <div className="admin-management-actions" role="group" aria-label="Kiosk actions">
        <AdminButton type="button" className="stark-primary" aria-haspopup="dialog" aria-controls={showAdd?'kiosk-add-dialog':undefined} disabled={busy} onClick={()=>setShowAdd(true)}>Add kiosk</AdminButton>
        <TabRefreshButton updatedAt={updatedAt} disabled={busy} onClick={()=>{setError('');void refresh();}} />
      </div>
    </header>
    <div className="staff-workspace">
      <section className="staff-accounts kiosk-list-area" aria-label="Registered kiosk devices">
        {feedback('list')}
        {listError&&!loaded&&!error&&<p role="alert">{accessDenied?'You no longer have access to kiosks':'Could not load kiosks. Try Refresh'}</p>}
        {!loaded?<p>{isFetching?'Loading devices…':'Device list unavailable'}</p>:
          <DataTable aria-label="Registered kiosks" className={compact?'staff-account-table kiosk-table kiosk-table-phone':'staff-account-table kiosk-table'} resource={kiosksResource}
            data={devices} bulkActionButtons={false} rowClick={false} hover={false} empty={<p>No registered kiosks</p>}
            rowSx={(device:Device)=>device.status==='active'?{backgroundColor:'var(--stark-success-surface)'}:{}}>
            <DataTable.Col source="label" label="Kiosk" disableSort render={(device:Device)=><>
              <KioskIdentity device={device} busy={busy} compact={compact} setTestMode={setTestMode}/>
              {compact&&<KioskActions device={device} busy={busy} edit={openEdit} editing={draft?.id===device.id} revoke={revoke}/>}
            </>} />
            {!compact&&<DataTable.Col source="status" label="Status" disableSort className="kiosk-status-column"
              render={(device:Device)=><KioskStatus device={device}/>} />}
            {!compact&&<DataTable.Col label="Activity" className="kiosk-activity-column" render={(device:Device)=><KioskActivity device={device}/>} />}
            {!compact&&<DataTable.Col label="Actions" align="right" headerClassName="kiosk-actions-column"
              render={(device:Device)=><KioskActions device={device} busy={busy} edit={openEdit} editing={draft?.id===device.id} revoke={revoke}/>} />}
          </DataTable>}
      </section>
    </div>
    {showAdd&&<AddDialog id="kiosk-add-dialog" labelledBy="kiosk-add-heading" onDismiss={closeAdd}>
      <form className="staff-form kiosk-pair-form" aria-labelledby="kiosk-add-heading" onSubmit={pair}>
        <div className="staff-intro"><h3 id="kiosk-add-heading">Add kiosk</h3><p>Open the kiosk page on the device and generate a pairing code. Enter it here within 10 minutes.</p></div>
        <AdminTextField label="Pairing code" data-reload-value="" value={code} onChange={e=>setCode(e.target.value.toUpperCase())} maxLength={10} autoCapitalize="characters" autoComplete="off" required disabled={busy} />
        <AdminTextField label="Kiosk name" data-reload-value="" value={label} onChange={e=>setLabel(e.target.value)} maxLength={80} required disabled={busy} />
        <div className="staff-toolbar"><AdminButton type="button" disabled={busy} onClick={closeAdd}>Close</AdminButton><AdminButton type="submit" disabled={busy||!loaded}>{busy?'Adding…':'Add'}</AdminButton></div>
        {feedback('pair')}
      </form>
    </AddDialog>}
    {draft&&<AddDialog id="kiosk-edit-dialog" labelledBy="kiosk-edit-heading" onDismiss={closeEdit}>
      <form className="staff-form" aria-labelledby="kiosk-edit-heading" onSubmit={saveEdit}>
        <div className="staff-intro"><h3 id="kiosk-edit-heading">Edit kiosk</h3></div>
        <AdminTextField label="Kiosk name" value={draft.value} data-reload-value={draft.original}
          onChange={e=>setDraft({...draft,value:e.target.value})} maxLength={80} required disabled={busy||editedDevice?.status==='revoked'} />
        <AdminSwitch label="Active kiosk" tone={draft.active?'success':'warning'} checked={draft.active} data-reload-value={String(draft.wasActive)}
          disabled={busy||editedDevice?.status==='revoked'} onChange={e=>setDraft({...draft,active:e.target.checked})}>
          {draft.active?'Active':'Standby'}
        </AdminSwitch>
        <div className="staff-toolbar">
          <AdminButton type="button" disabled={actionBusy} onClick={closeEdit}>Cancel</AdminButton>
          <AdminButton className="stark-primary" type="submit" disabled={busy||!editedDevice||editedDevice.status==='revoked'||!editDirty||!draft.value.trim()}>{actionBusy?'Saving…':'Save'}</AdminButton>
        </div>
        {feedback('edit')}
      </form>
    </AddDialog>}
    <div className="staff-audit stark-panel">
      <AdminButton type="button" className="staff-audit-toggle" aria-expanded={logs!==null} aria-controls="kiosk-audit-content" disabled={busy} onClick={()=>logs?setLogs(null):void run(async()=>setLogs((await api<{logs:Audit[]}>('/audit')).logs),'audit')}>
        <span className="staff-audit-label">{logs?'Hide kiosk audit':'View kiosk audit'}</span><span className="staff-audit-chevron" aria-hidden="true"/>
      </AdminButton>
      <div id="kiosk-audit-content" hidden={logs===null&&!(feedbackArea==='audit'&&error)} className={logs!==null||feedbackArea==='audit'&&error?'staff-audit-section':undefined}>
        {feedback('audit')}
        {logs&&<section aria-label="Recent kiosk activity" className="staff-audit-heading">
          <h3>Recent kiosk activity</h3>
          {logs.length===0?<p>No recorded kiosk activity</p>:<ul className="staff-list" aria-label="Kiosk audit">{logs.map(log=><li className="staff-audit-row stark-panel" key={log.id}><strong>{log.action.replaceAll('_',' ')}</strong><span>{devices?.find(d=>d.id===log.deviceId)?.label||log.deviceId}</span><span>{log.detail}</span><small>{new Date(log.occurredAt).toLocaleString()} · {log.actorId}</small></li>)}</ul>}
        </section>}
      </div>
    </div>
  </section>;
}
