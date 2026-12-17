import { useCallback,useEffect,useRef,useState,useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { appFetch,currentUpdate,subscribeToUpdate,onResume,reloadApp } from '../../../packages/shared/src/browser-update.js';
import './style.css';

type Status={status:'unpaired'}|{status:'active'|'standby';device:{label:string;activation:{id:string}|null}};
type Pair={code:string;expiresAt:string};
class ApiError extends Error {
  constructor(message:string,readonly status:number){super(message);}
}
async function api<T>(path:string,method='GET'):Promise<T>{
  const res=await appFetch('/api/v1/kiosk/'+path,{method,cache:'no-store',credentials:'same-origin'});
  const data=await res.json().catch(()=>({}));
  if(res.status===421)throw new ApiError('Open the official STARK kiosk at app.energy-stark.com/kiosk/.',res.status);
  if(res.status===409)throw new ApiError('Pairing expired or is unavailable. Generate a new code.',res.status);
  if(res.status===429)throw new ApiError('Too many attempts. Wait a minute.',res.status);
  if(!res.ok)throw new ApiError('STARK is unavailable. Check the connection and try again.',res.status);
  return data as T;
}
function Kiosk(){
  const [status,setStatus]=useState<Status|null>(null);
  const [pair,setPair]=useState<Pair|null>(null),[error,setError]=useState('');
  const [fastStandby,setFastStandby]=useState(false);
  const [busy,setBusy]=useState(false),[checking,setChecking]=useState(true);
  const update=useSyncExternalStore(subscribeToUpdate,currentUpdate);
  const pairRef=useRef<Pair|null>(null),inFlight=useRef(false);
  const rememberPair=useCallback((value:Pair|null)=>{pairRef.current=value;setPair(value);},[]);
  const run=useCallback(async(action:()=>Promise<void>)=>{
    if(inFlight.current)return;
    inFlight.current=true;setBusy(true);setError('');
    try{await action();}catch(e){setError(e instanceof Error?e.message:'Request failed.');}
    finally{inFlight.current=false;setBusy(false);setChecking(false);}
  },[]);
  const refresh=useCallback(()=>run(async()=>{
    const pairing=pairRef.current;
    let expired=false;
    if(pairing){
      if(Date.parse(pairing.expiresAt)<=Date.now()){rememberPair(null);expired=true;}
      else {
        try{
          const result=await api<{pending:boolean}>('pair/claim','POST');
          if(result.pending)return;
          rememberPair(null);
        }catch(e){
          if(e instanceof ApiError&&e.status===409){rememberPair(null);expired=true;}
          else throw e;
        }
      }
    }
    try{
      const result=await api<Status>('status');
      setStatus(result);
      if(result.status!=='unpaired')rememberPair(null);
      else if(expired)setError('Pairing expired or is unavailable. Generate a new code.');
    }catch(e){setStatus(null);throw e;}
  }),[run,rememberPair]);
  useEffect(()=>{
    void refresh();
    return onResume(()=>void refresh());
  },[refresh]);
  const deviceStatus=status?.status;
  useEffect(()=>{
    if(deviceStatus!=='standby'){setFastStandby(false);return;}
    // Fast feedback when activating a just-paired or newly standby kiosk,
    // without keeping a long-running standby device at the faster rate.
    setFastStandby(true);
    const timer=window.setTimeout(()=>setFastStandby(false),120_000);
    return()=>clearTimeout(timer);
  },[deviceStatus]);
  const pollInterval=pair||(deviceStatus==='standby'&&fastStandby)?5_000:5*60_000;
  useEffect(()=>{
    const timer=window.setInterval(()=>{if(!document.hidden)void refresh();},pollInterval);
    return()=>clearInterval(timer);
  },[refresh,pollInterval]);
  const badgeState=checking?'checking':pair?'pairing':deviceStatus??'unavailable';
  const badgeLabel={active:'Active',standby:'Standby',unpaired:'Setup',checking:'Checking',pairing:'Pairing',unavailable:'Unavailable'}[badgeState];
  return <main className="stark-ui kiosk-shell" data-reload-busy={busy||!!pair}><header className="stark-heading">
    <div className="kiosk-title-row">
      <h1 className="stark-page-title"><span className="stark-brand">STARK</span> Kiosk</h1>
      <span className="kiosk-status-badge" data-state={badgeState} role="status" aria-label="Kiosk activation status">{badgeLabel}</span>
    </div>
    <button type="button" className="stark-icon-button" aria-label="Reload app" title="Reload app" disabled={busy||!!pair} onClick={()=>reloadApp()}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 1 0-2.34 6.66M20 4v7h-7"/></svg>
    </button>
    {update&&<p className="update-message" role="status">Update available. STARK will reload when idle{pair?' after pairing':''}.</p>}
    </header>
    <section><h2 className="kiosk-task-title">Attendance kiosk</h2>
      {checking?<p role="status" className="stark-pending"><span className="stark-spinner" aria-hidden="true"/>Checking kiosk authorization…</p>:status?.status==='active'||status?.status==='standby'?<>
        <h3 className="kiosk-device-title">{status.device.label}</h3>
        {status.status==='standby'&&<p role="status" className="stark-warning stark-pending"><span className="stark-spinner" aria-hidden="true"/>Standby · waiting for activation</p>}
        {status.status==='active'?<p>Attendance scanning will be enabled in a later release.</p>:<p>Activate this kiosk in STARK Admin. This screen updates automatically.</p>}
        <button disabled={busy} onClick={()=>void refresh()}>Refresh status</button>
      </>:<>
        <p className="stark-warning">Setup required</p>
        {status?.status==='unpaired'&&<>
          <p>Pair this browser with a system administrator. No staff sign-in is needed on the kiosk.</p>
          {pair&&<div className="pair-code stark-panel"><p>Pairing code</p><strong>{pair.code}</strong><small>Expires at {new Date(pair.expiresAt).toLocaleTimeString()}</small><p className="stark-pending stark-warning" role="status"><span className="stark-spinner" aria-hidden="true"/>{error?'Waiting to retry approval.':'Waiting for administrator approval.'}</p><small>Once approved, the kiosk will wait for activation automatically.</small></div>}
          <div className="pair-actions">{pair?<button disabled={busy} onClick={()=>void refresh()}>Check approval</button>:<button className="stark-primary" disabled={busy} onClick={()=>void run(async()=>rememberPair(await api<Pair>('pair/start','POST')))}>Generate pairing code</button>}</div>
        </>}
        {!status&&<button className="stark-primary" disabled={busy} onClick={()=>void refresh()}>Retry connection</button>}
      </>}
      {error&&<p role="alert">{error}</p>}
    </section>
    <footer>Student Time and Attendance Record Keeping</footer></main>;
}
const root=document.getElementById('root');if(!root)throw new Error('Missing root');
createRoot(root).render(<Kiosk/>);
