import { useEffect,useState, type FormEvent } from 'react';
import './staff.css';
import { appFetch } from '../../../packages/shared/src/browser-update.js';

type Device = {id:string;label:string;status:'active'|'standby'|'revoked';registeredAt:string;lastSeenAt:string|null;
  revokedAt:string|null;activation:{id:string;openedAt:string}|null};
type Devices = {devices:Device[];activeActivationId:string|null};
type Audit = {id:string;deviceId:string;actorId:string;action:string;detail:string|null;occurredAt:string};
const messages:Record<string,string> = {
  pairing_invalid:'The pairing code is invalid, expired or already used. Ask the kiosk for a new code.',
  activation_changed:'The active kiosk has changed. Refresh the list before trying again.',
  invalid_input:'Check the pairing code and kiosk name.',
  not_found:'This kiosk is unavailable or revoked.',
  rate_limited:'Too many attempts. Wait a minute and try again.',
};
async function api<T>(path='',method='GET',body?:unknown):Promise<T> {
  const response=await appFetch('/api/v1/admin/kiosks'+path,{method,cache:'no-store',credentials:'same-origin',
    ...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})});
  if(response.status===401||response.status===403) {location.reload();throw new Error('Access ended.');}
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(messages[data.error]||'Could not complete the request. Try again.');
  return data as T;
}
function KioskRow({device,busy,command,rename}:{device:Device;busy:boolean;command:(d:Device,c:'activate'|'deactivate'|'revoke')=>void;rename:(d:Device,label:string)=>void}) {
  const [name,setName]=useState(device.label);
  useEffect(()=>setName(device.label),[device.label]);
  const disabled=busy||device.status==='revoked';
  return <li className="staff-card stark-panel" data-reload-dirty={name !== device.label}>
    <div className="staff-identity"><strong>{device.label}</strong><small>{device.status==='active'?'Active kiosk':device.status==='revoked'?'Revoked':'Standby'}</small><small>Registered {new Date(device.registeredAt).toLocaleString()}</small>{device.activation&&<small>Activated {new Date(device.activation.openedAt).toLocaleString()}</small>}</div>
    <div className="staff-status"><small>Last seen</small>{device.lastSeenAt?new Date(device.lastSeenAt).toLocaleString():'Not connected yet'}</div>
    {device.status!=='revoked'&&<>
      <label className="staff-label">Kiosk name<input aria-label={'Name for '+device.label} data-reload-value={device.label} value={name} maxLength={80} disabled={disabled} onChange={e=>setName(e.target.value)}/></label>
      <button type="button" disabled={disabled||!name.trim()||name.trim()===device.label} onClick={()=>rename(device,name.trim())}>Rename</button>
      <button type="button" disabled={disabled} onClick={()=>command(device,device.status==='active'?'deactivate':'activate')}>{device.status==='active'?'Deactivate':'Activate'}</button>
      <button className="stark-danger" type="button" disabled={disabled} onClick={()=>command(device,'revoke')}>Revoke</button>
    </>}
  </li>;
}
export function KioskManagement(){
  const [expanded,setExpanded]=useState(false);
  const [data,setData]=useState<Devices>({devices:[],activeActivationId:null});
  const [code,setCode]=useState(''),[label,setLabel]=useState('');
  const [busy,setBusy]=useState(false),[loaded,setLoaded]=useState(false);
  const [error,setError]=useState(''),[notice,setNotice]=useState('');
  const [logs,setLogs]=useState<Audit[]|null>(null);
  async function refresh(){setData(await api<Devices>());setLoaded(true);}
  async function run(action:()=>Promise<void>){setBusy(true);setError('');setNotice('');try{await action();}catch(e){setError(e instanceof Error?e.message:'Request failed.');}finally{setBusy(false);}}
  function toggle(){if(expanded){setExpanded(false);setLogs(null);}else{setExpanded(true);void run(refresh);}}
  function pair(e:FormEvent){e.preventDefault();void run(async()=>{await api('/pair','POST',{code:code.trim().toUpperCase(),label});setCode('');setLabel('');setNotice('Kiosk approved. The kiosk will finish pairing automatically; it starts in standby.');await refresh();});}
  function command(device:Device,action:'activate'|'deactivate'|'revoke'){
    const description=action==='activate'?'Activate '+device.label+'? Any current active kiosk will become standby.':action==='deactivate'?'Deactivate '+device.label+'? No kiosk will be active.':'Revoke '+device.label+'? This device will need to be paired again.';
    if(!window.confirm(description))return;
    void run(async()=>{await api('/'+device.id+'/'+action,'POST',{expectedActivationId:data.activeActivationId});await refresh();setNotice('Kiosk updated.');});
  }
  function rename(device:Device,name:string){void run(async()=>{await api('/'+device.id,'PATCH',{label:name});await refresh();setNotice('Kiosk renamed.');});}
  return <section className="staff" aria-label="Kiosk devices" data-reload-busy={busy} data-reload-dirty={!!code || !!label}>
    <div className="staff-audit stark-panel">
      <button className="staff-audit-toggle" onClick={toggle} aria-expanded={expanded} aria-controls={expanded?'kiosk-management':undefined}><span className="staff-audit-label">{expanded?'Hide kiosk devices':'Manage kiosk devices'}</span><span className="staff-audit-chevron" aria-hidden="true"/></button>
      {expanded&&<div className="staff-audit-section" id="kiosk-management">
        <h2>Kiosk devices</h2>
        <p>Pair the same kiosk page on any approved browser. Only one device can be active at a time.</p>
        <div className="staff-workspace">
          <section className="staff-approve">
            <h3>Pair a kiosk</h3>
            <p>Open the kiosk page on the device and generate a pairing code. Enter it here within 10 minutes.</p>
            <form className="staff-form stark-panel" onSubmit={pair}>
              <label className="staff-label">Pairing code<input data-reload-value="" value={code} onChange={e=>setCode(e.target.value.toUpperCase())} maxLength={10} autoCapitalize="characters" autoComplete="off" required/></label>
              <label className="staff-label">Kiosk name<input data-reload-value="" value={label} onChange={e=>setLabel(e.target.value)} maxLength={80} required/></label>
              <button type="submit" disabled={busy||!loaded}>Approve kiosk</button>
            </form>
          </section>
          <section className="staff-accounts">
            <div className="staff-toolbar"><h3>Registered kiosks</h3><button disabled={busy} onClick={()=>void run(refresh)}>Refresh devices</button></div>
            {!loaded?<p>Loading devices…</p>:data.devices.length===0?<p>No registered kiosks.</p>:<ul className="staff-list" aria-label="Registered kiosks">{data.devices.map(device=><KioskRow key={device.id} device={device} busy={busy} command={command} rename={rename}/>)}</ul>}
          </section>
        </div>
        {error&&<p role="alert">{error}</p>}{notice&&<p role="status" className="stark-success">{notice}</p>}
        <button disabled={busy} onClick={()=>logs?setLogs(null):void run(async()=>setLogs((await api<{logs:Audit[]}>('/audit')).logs))}>{logs?'Hide kiosk audit':'View kiosk audit'}</button>
        {logs&&<ul className="staff-list" aria-label="Kiosk audit">{logs.map(log=><li className="staff-audit-row stark-panel" key={log.id}><strong>{log.action.replaceAll('_',' ')}</strong><span>{data.devices.find(d=>d.id===log.deviceId)?.label||log.deviceId}</span><span>{log.detail}</span><small>{new Date(log.occurredAt).toLocaleString()} · {log.actorId}</small></li>)}</ul>}
      </div>}
    </div>
  </section>;
}
