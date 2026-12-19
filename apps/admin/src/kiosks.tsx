import { AdminButton, AdminSwitch, AdminTextField } from './admin-controls.js';
import { KioskTestBarcodes } from './kiosk-test-barcodes.js';
import { AddDialog } from './add-dialog.js';
import { TabRefreshButton } from './refresh-icon.js';
import { useEffect,useState, type FormEvent } from 'react';
import { HttpError } from 'react-admin';
import { useAdminInfo } from './admin-notifications.js';
import { kiosksResource, useAdminList } from './data-provider.js';
import './staff.css';
import './kiosks.css';
import { appFetch, canLeaveDraft } from '../../../packages/shared/src/browser-update.js';

type KioskTest={id:string;expiresAt:string};
type Device = {id:string;label:string;status:'active'|'standby'|'revoked';registeredAt:string;lastSeenAt:string|null;
  revokedAt:string|null;activation:{id:string;openedAt:string}|null;test?:KioskTest|null};
type Audit = {id:string;deviceId:string;actorId:string;action:string;detail:string|null;occurredAt:string};
const cardDateTime=new Intl.DateTimeFormat(undefined,{
  year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'2-digit',
});
function KioskTimestamp({value}:{value:string}){
  return <time dateTime={value}>{cardDateTime.format(new Date(value))}</time>;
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
function KioskRow({device,busy,command,openRename,renaming,setTestMode}:{device:Device;busy:boolean;command:(d:Device,c:'activate'|'deactivate'|'revoke')=>void;openRename:(d:Device)=>void;renaming:boolean;setTestMode:(d:Device,test:KioskTest|null)=>void}) {
  const [barcodeTestId,setBarcodeTestId]=useState<string|null>(null);
  const barcodeDialogId='kiosk-test-barcodes-'+device.id;
  const [expiredTestId,setExpiredTestId]=useState<string|null>(null);
  const test=device.test&&device.test.id!==expiredTestId&&Date.parse(device.test.expiresAt)>Date.now()?device.test:null;
  useEffect(()=>{
    if(!test)return;
    const timer=window.setTimeout(()=>setExpiredTestId(test.id),Math.max(0,Date.parse(test.expiresAt)-Date.now()));
    return()=>clearTimeout(timer);
  },[test]);
  const disabled=busy||device.status==='revoked';
  return <li className="kiosk-card stark-panel" data-kiosk-status={device.status}>
    <div className="kiosk-card-header">
      <div className="management-card-title">
        <strong>{device.label}</strong>
        {device.status==='revoked'&&<span className="management-card-badge">Revoked</span>}
      </div>
      <div className="kiosk-card-times">
        <small><span>Registered</span>{' '}<KioskTimestamp value={device.registeredAt}/></small>
        {device.activation&&<small><span>Activated</span>{' '}<KioskTimestamp value={device.activation.openedAt}/></small>}
        <small><span>Last seen</span>{' '}{device.lastSeenAt?<KioskTimestamp value={device.lastSeenAt}/>:<span>Not connected yet</span>}</small>
      </div>
    </div>
    {device.status!=='revoked'&&<>
      <div className="kiosk-actions" role="group" aria-label={'Actions for '+device.label}>
        <AdminButton type="button" disabled={disabled} aria-haspopup="dialog" aria-controls={renaming?'kiosk-rename-dialog':undefined} onClick={()=>openRename(device)}>Rename</AdminButton>
        <AdminSwitch label={'Active kiosk: '+device.label} tone={device.status==='active'?'success':'warning'}
          checked={device.status==='active'} disabled={disabled}
          onChange={event=>command(device,event.target.checked?'activate':'deactivate')}>
          {device.status==='active'?'Active':'Standby'}
        </AdminSwitch>
        <AdminButton className="stark-danger" type="button" disabled={disabled} onClick={()=>command(device,'revoke')}>Revoke</AdminButton>
      </div>
      <div className="kiosk-test-controls" role="group" aria-label={'Test controls for '+device.label}>
        <div className="kiosk-test-copy" data-testing={!!test}><strong>{test?'Test mode':'Scanner test'}</strong>
          <small>{test?'Ends at '+new Date(test.expiresAt).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}):'Test scans don’t count toward attendance'}</small></div>
        <div className="kiosk-actions kiosk-test-actions">
          {test&&<AdminButton aria-haspopup="dialog" aria-controls={barcodeTestId===test.id?barcodeDialogId:undefined}
            onClick={()=>setBarcodeTestId(test.id)}>Show test barcodes</AdminButton>}
          <AdminButton disabled={disabled} onClick={()=>setTestMode(device,test)}>{test?'End test':'Start test mode'}</AdminButton>
        </div>
        {test&&barcodeTestId===test.id&&<KioskTestBarcodes id={barcodeDialogId} onDismiss={()=>setBarcodeTestId(null)} />}
      </div>
    </>}
  </li>;
}
export function KioskManagement(){
  const {records:devices,meta,updatedAt,isFetching,error:listError,refetch,accessDenied}=useAdminList<Device>(kiosksResource);
  const activeActivationId:string|null=meta?.activeActivationId??null;
  const loaded=devices!==undefined;
  const [showAdd,setShowAdd]=useState(false);
  const [renameDraft,setRenameDraft]=useState<{id:string;original:string;value:string}|null>(null);
  const kioskUrl=new URL('/kiosk/',location.origin).href;
  const [code,setCode]=useState(''),[label,setLabel]=useState('');
  const [actionBusy,setActionBusy]=useState(false);
  const busy=isFetching||actionBusy||accessDenied;
  const [error,setError]=useState('');
  const showInfo=useAdminInfo();
  const [logs,setLogs]=useState<Audit[]|null>(null);
  const [feedbackArea,setFeedbackArea]=useState<'pair'|'list'|'audit'|'rename'>('list');
  async function refresh(){await refetch({cancelRefetch:false});}
  async function run(action:()=>Promise<void>,area:'pair'|'list'|'audit'|'rename'='list'){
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
  function command(device:Device,action:'activate'|'deactivate'|'revoke'){
    const description=action==='activate'?'Activate '+device.label+'? Any current active kiosk will become standby.':action==='deactivate'?'Deactivate '+device.label+'? No kiosk will be active.':'Revoke '+device.label+'? This device will need to be paired again.';
    if(!window.confirm(description))return;
    void run(async()=>{await api('/'+device.id+'/'+action,'POST',{expectedActivationId:activeActivationId});await refresh();showInfo('Kiosk updated');});
  }
  function setTestMode(device:Device,test:KioskTest|null){
    if(!test&&device.status==='active'&&!window.confirm('Start test mode on the active kiosk? Until the test ends, scans on this kiosk won’t count toward attendance.'))return;
    void run(async()=>{
      await api('/'+device.id+'/test','POST',{enabled:!test,expectedTestId:test?.id??null});
      await refresh();
      showInfo(test?'Test mode ended':'Test mode started',
        'Refresh '+device.label+' from the kiosk screen to '+(test?'see the change':'begin testing'));
    });
  }
  function openRename(device:Device){
    setError('');
    setRenameDraft({id:device.id,original:device.label,value:device.label});
  }
  function closeRename(){
    if(actionBusy)return;
    setRenameDraft(null);
    if(feedbackArea==='rename')setError('');
  }
  function saveRename(event:FormEvent){
    event.preventDefault();
    if(!renameDraft||busy)return;
    const name=renameDraft.value.trim();
    if(!name||name===renameDraft.original)return;
    void run(async()=>{
      await api('/'+renameDraft.id,'PATCH',{label:name});
      await refresh();
      setRenameDraft(null);
      showInfo('Kiosk renamed');
    },'rename');
  }
  function feedback(area:'pair'|'list'|'audit'|'rename'){
    return feedbackArea===area&&error&&<p role="alert">{error}</p>;
  }
  return <section className="staff kiosk-management" aria-label="Kiosk management" data-reload-busy={actionBusy} data-reload-dirty={!!code || !!label || !!renameDraft&&renameDraft.original!==renameDraft.value}>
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
        {!loaded?<p>{isFetching?'Loading devices…':'Device list unavailable'}</p>:devices.length===0?<p>No registered kiosks</p>:<ul className="staff-list" aria-label="Registered kiosks">{devices.map(device=><KioskRow key={device.id} device={device} busy={busy} command={command} openRename={openRename} renaming={renameDraft?.id===device.id} setTestMode={setTestMode}/>)}</ul>}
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
    {renameDraft&&<AddDialog id="kiosk-rename-dialog" labelledBy="kiosk-rename-heading" onDismiss={closeRename}>
      <form className="staff-form" aria-labelledby="kiosk-rename-heading" onSubmit={saveRename}>
        <div className="staff-intro"><h3 id="kiosk-rename-heading">Rename kiosk</h3></div>
        <AdminTextField label="Kiosk name" value={renameDraft.value} data-reload-value={renameDraft.original}
          onChange={e=>setRenameDraft({...renameDraft,value:e.target.value})} maxLength={80} required autoFocus disabled={busy} />
        <div className="staff-toolbar">
          <AdminButton type="button" disabled={actionBusy} onClick={closeRename}>Cancel</AdminButton>
          <AdminButton className="stark-primary" type="submit" disabled={busy||!renameDraft.value.trim()||renameDraft.value.trim()===renameDraft.original}>{actionBusy?'Saving…':'Save'}</AdminButton>
        </div>
        {feedback('rename')}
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
