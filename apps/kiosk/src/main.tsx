import { StarkPageTitle, RefreshIcon } from '../../../packages/shared/ui/brand-components.js';
import { useCallback,useEffect,useRef,useState,useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { currentUpdate,subscribeToUpdate,onResume,reloadApp } from '../../../packages/shared/src/browser-update.js';
import { ensureServerClock,invalidateServerClock,kioskFetch,serverClockSynced,serverNow } from './server-time.js';
import { CheckedInRoster,type RosterScope } from './checked-in-roster.js';
import { BarcodePilot } from './barcode-pilot.js';
import './style.css';

type KioskTest={id:string;expiresAt:string};
type Status={status:'unpaired'}|{status:'active'|'standby';barcodePilot?:boolean;attendanceAvailable?:boolean;rosterAvailable?:boolean;device:{id?:string;label:string;activation:{id:string}|null;test?:KioskTest|null}};
type Pair={code:string;expiresAt:string};
type Connection='checking'|'online'|'offline'|'unavailable';
class ApiError extends Error {
  constructor(message:string,readonly status:number,readonly connection:'offline'|'unavailable'='unavailable'){super(message);}
}
const offlineError=()=>new ApiError('Cannot reach STARK. Check your connection',0,'offline');
function isRecord(value:unknown):value is Record<string,unknown>{
  return typeof value==='object'&&value!==null;
}
function isStatus(value:unknown):value is Status {
  if(!isRecord(value))return false;
  if(value.status==='unpaired')return true;
  if((value.status!=='active'&&value.status!=='standby')||!isRecord(value.device)||typeof value.device.label!=='string')return false;
  const test=value.device.test;
  if(test!==null&&test!==undefined&&(!isRecord(test)||typeof test.id!=='string'||typeof test.expiresAt!=='string'||!Number.isFinite(Date.parse(test.expiresAt))))return false;
  return value.status==='active'?isRecord(value.device.activation)&&typeof value.device.activation.id==='string':value.device.activation===null;
}
function isPair(value:unknown):value is Pair {
  return isRecord(value)&&typeof value.code==='string'&&typeof value.expiresAt==='string'&&Number.isFinite(Date.parse(value.expiresAt));
}
function isClaim(value:unknown):value is {pending:boolean} {
  return isRecord(value)&&typeof value.pending==='boolean';
}
async function api<T>(path:string,signal:AbortSignal,validate:(value:unknown)=>value is T,method='GET'):Promise<T>{
  let res:Response;
  try{res=await kioskFetch('/api/v1/kiosk/'+path,{method,cache:'no-store',credentials:'same-origin',redirect:'error',signal});}
  catch{throw offlineError();}
  // A captive portal or proxy may return HTML with 200. Only a valid JSON
  // response from the expected API can establish that STARK is reachable.
  if(!res.headers.get('content-type')?.includes('application/json')) {
    if(res.headers.has('x-stark-version'))throw new ApiError('Cannot load kiosk status. Try again',res.status);
    throw offlineError();
  }
  const data:unknown=await res.json().catch(()=>null);
  if(res.status===421)throw new ApiError('Open the official STARK kiosk at app.energy-stark.com/kiosk/',res.status);
  if(res.status===409)throw new ApiError('Pairing code expired or is unavailable. Generate a new code',res.status);
  if(res.status===429)throw new ApiError('Too many attempts. Wait a minute, then try again',res.status);
  if(!res.ok)throw new ApiError('STARK is unavailable. Check your connection and try again',res.status);
  if(!validate(data))throw new ApiError('Cannot load kiosk status. Try again',res.status,res.headers.has('x-stark-version')?'unavailable':'offline');
  try{await ensureServerClock(signal);}catch{throw new ApiError('Clock not ready · Try again',res.status);}
  return data;
}
function Kiosk(){
  const [status,setStatus]=useState<Status|null>(null);
  const [lastRegisteredDevice,setLastRegisteredDevice]=useState<string|null>(null);
  const [pair,setPair]=useState<Pair|null>(null),[error,setError]=useState('');
  const [fastStandby,setFastStandby]=useState(false);
  const [busy,setBusy]=useState(false),[connection,setConnection]=useState<Connection>(()=>navigator.onLine?'checking':'offline');
  const update=useSyncExternalStore(subscribeToUpdate,currentUpdate);
  const scanRetry=useRef<HTMLButtonElement|null>(null);
  const keypadAction=useRef<HTMLButtonElement|null>(null),reloadButton=useRef<HTMLButtonElement|null>(null);
  useEffect(()=>{
    function onKeyDown(event:KeyboardEvent){
      if(event.defaultPrevented||event.isComposing||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||document.hidden)return;
      const target=event.target instanceof Element?event.target:null;
      // Keep future attendance entry and native editing in control of their own keys.
      if(target?.closest('input, textarea, select, [contenteditable], [role="textbox"]'))return;
      const fromPad=event.location===KeyboardEvent.DOM_KEY_LOCATION_NUMPAD;
      const enter=event.code==='NumpadEnter'||(fromPad&&event.key==='Enter');
      const plus=event.code==='NumpadAdd'||(fromPad&&event.key==='+');
      if(!enter&&!plus)return;
      if(event.repeat){event.preventDefault();return;}
      // Enter on a focused control keeps its ordinary keyboard behavior.
      if(enter&&target?.closest('button, a, summary'))return;
      event.preventDefault();
      const button=enter?(scanRetry.current&&!scanRetry.current.disabled?scanRetry.current:keypadAction.current):reloadButton.current;
      if(button&&!button.disabled)button.click();
    }
    window.addEventListener('keydown',onKeyDown);
    return()=>window.removeEventListener('keydown',onKeyDown);
  },[]);
  const pairRef=useRef<Pair|null>(null),inFlight=useRef<AbortController|null>(null),pendingReconnect=useRef(false);
  const rememberPair=useCallback((value:Pair|null)=>{pairRef.current=value;setPair(value);},[]);
  const run=useCallback(async(action:(signal:AbortSignal)=>Promise<void>)=>{
    if(inFlight.current)return;
    if(!navigator.onLine){setConnection('offline');return;}
    const controller=new AbortController();
    inFlight.current=controller;setBusy(true);setError('');
    const timeout=window.setTimeout(()=>controller.abort(),10_000);
    try{
      await action(controller.signal);
      if(!controller.signal.aborted&&navigator.onLine)setConnection('online');
    }catch(e){
      setConnection(controller.signal.aborted?'offline':e instanceof ApiError?e.connection:'unavailable');
      setError(e instanceof ApiError?e.message:'Cannot check kiosk status. Try again');
    }finally{
      clearTimeout(timeout);
      inFlight.current=null;setBusy(false);
      if(!navigator.onLine)setConnection('offline');
    }
  },[]);
  const refresh=useCallback(()=>run(async(signal)=>{
    const pairing=pairRef.current;
    let expired=false;
    if(pairing){
      if(!serverClockSynced()){
        try{await ensureServerClock(signal);}catch{throw new ApiError('Clock not ready · Try again',0);}
      }
      if(Date.parse(pairing.expiresAt)<=serverNow()){rememberPair(null);expired=true;}
      else {
        try{
          const result=await api('pair/claim',signal,isClaim,'POST');
          if(result.pending)return;
          rememberPair(null);
        }catch(e){
          if(e instanceof ApiError&&e.status===409){rememberPair(null);expired=true;}
          else throw e;
        }
      }
    }
    try{
      const result=await api('status',signal,isStatus);
      setStatus(result);
      if(result.status!=='unpaired'&&typeof result.device.id==='string')setLastRegisteredDevice(result.device.id);
      if(result.status!=='unpaired')rememberPair(null);
      else if(expired)setError('Pairing code expired or is unavailable. Generate a new code');
    }catch(e){setStatus(null);throw e;}
  }),[run,rememberPair]);
  useEffect(()=>{
    const offline=()=>{
      invalidateServerClock();pendingReconnect.current=false;
      setConnection('offline');
      setError('Cannot reach STARK. Check your connection');
      inFlight.current?.abort();
    };
    const online=()=>{
      // Browser connectivity is only a hint. Stay non-green until STARK replies.
      invalidateServerClock();setConnection('checking');
      if(document.hidden)return;
      if(inFlight.current)pendingReconnect.current=true;
      else void refresh();
    };
    window.addEventListener('offline',offline);
    window.addEventListener('online',online);
    void refresh();
    const hidden=()=>{if(document.hidden)invalidateServerClock();};
    document.addEventListener('visibilitychange',hidden);
    const unsubscribe=onResume(event=>{
      if(event.type==='online')return; // The dedicated reconnect handler already invalidated and started the check.
      // A foregrounded page must obtain a fresh sample before the next
      // scan, even if performance.now stopped during sleep.
      invalidateServerClock();
      if(inFlight.current)pendingReconnect.current=true;
      else void refresh();
    });
    return ()=>{
      unsubscribe();document.removeEventListener('visibilitychange',hidden);
      window.removeEventListener('offline',offline);
      window.removeEventListener('online',online);
      inFlight.current?.abort();
    };
  },[refresh]);
  useEffect(()=>{
    if(!busy&&pendingReconnect.current){
      pendingReconnect.current=false;
      if(navigator.onLine&&!document.hidden){setConnection('checking');void refresh();}
    }
  },[busy,refresh]);
  const deviceStatus=status?.status;
  useEffect(()=>{
    if(deviceStatus!=='standby'){setFastStandby(false);return;}
    // Fast feedback when activating a just-paired or newly standby kiosk,
    // without keeping a long-running standby device at the faster rate.
    setFastStandby(true);
    const timer=window.setTimeout(()=>setFastStandby(false),120_000);
    return()=>clearTimeout(timer);
  },[deviceStatus]);
  const retryStep=useRef(0);
  const reconnecting=connection==='offline'||connection==='unavailable';
  useEffect(()=>{
    if(connection==='online')retryStep.current=0;
    if(!reconnecting||busy||!navigator.onLine||document.hidden)return;
    // A cellular link can be broken while the browser still reports online.
    // Retry with a cap; healthy kiosks keep their normal polling cadence.
    const delay=[2000,5000,10000,30000][Math.min(retryStep.current,3)]!;
    const timer=window.setTimeout(()=>{
      if(document.hidden||!navigator.onLine)return;
      retryStep.current++;
      void refresh();
    },delay);
    return()=>clearTimeout(timer);
  },[connection,reconnecting,busy,refresh]);
  const pollInterval=pair||(deviceStatus==='standby'&&fastStandby)?5_000:5*60_000;
  useEffect(()=>{
    const timer=window.setInterval(()=>{if(!document.hidden&&!reconnecting)void refresh();},pollInterval);
    return()=>clearInterval(timer);
  },[refresh,pollInterval,reconnecting]);
  const [rosterRevision,setRosterRevision]=useState(0);
  const invalidateRoster=useCallback(()=>setRosterRevision(n=>n+1),[]);
  const paired=status&&status.status!=='unpaired'?status:null;
  const [expiredTestId,setExpiredTestId]=useState<string|null>(null);
  const test=paired?.device.test&&paired.device.test.id!==expiredTestId?paired.device.test:null;
  useEffect(()=>{
    if(!test||!serverClockSynced())return;
    const timer=window.setTimeout(()=>{
      setExpiredTestId(test.id);
      void refresh();
    },Math.max(0,Date.parse(test.expiresAt)-serverNow()));
    return()=>clearTimeout(timer);
  },[test,refresh]);
  const destination=test?{id:test.id,kind:'test' as const}:
    paired?.device.activation&&paired.attendanceAvailable===true?{id:paired.device.activation.id,kind:'live' as const}:
    paired?.barcodePilot===true&&paired.device.activation?{id:paired.device.activation.id,kind:'local' as const}:null;
  const rosterScope:RosterScope|null=connection==='online'&&paired?.rosterAvailable===true?
    test?{kind:'test',id:test.id}:
      !paired.device.test&&paired.status==='active'&&paired.device.activation?{kind:'live',id:paired.device.activation.id}:null:null;
  const displayOnly=rosterScope?.kind==='live'&&!destination;
  const showPrelaunchMessage=connection==='online'&&status?.status==='active'&&!displayOnly&&!destination;
  const badgeState=connection!=='online'?connection:pair?'pairing':test?'test':displayOnly?'view-only':showPrelaunchMessage?'closed':destination?.kind==='local'?'test':deviceStatus??'unavailable';
  const badgeLabel={test:'Test mode','view-only':'View only',active:'Active',standby:'Disabled',closed:'Check-in closed',unpaired:'Needs setup',checking:'Checking',pairing:'Pairing',offline:'Offline',unavailable:'Unavailable'}[badgeState];
  const canRefresh=connection==='online'&&!!paired;
  const canReload=!busy&&!pair&&connection!=='offline';
  const refreshStatus=canRefresh&&!update;
  const headerAction=update?'Update':canRefresh?'Refresh kiosk status and roster':'Reload app';
  return <main className="stark-ui kiosk-shell" data-reload-busy={busy||!!pair}><header className="stark-heading stark-heading-grid">
    <div className="kiosk-title-row">
      <StarkPageTitle app="Kiosk"/>
    </div>
    <div className="kiosk-header-actions">
    <button ref={refreshStatus?keypadAction:reloadButton} type="button" className="stark-icon-button" data-update-ready={update?true:undefined}
      aria-label={headerAction} title={refreshStatus?'Refresh status and roster':headerAction}
      disabled={refreshStatus?busy:!canReload}
      onMouseDown={event=>{if(refreshStatus&&document.activeElement?.matches('[data-reload-idle-focus]'))event.preventDefault();}}
      onClick={()=>{if(refreshStatus){void refresh();invalidateRoster();}else reloadApp();}}>
      <RefreshIcon/>
    </button>
    {refreshStatus&&<button ref={reloadButton} type="button" className="stark-icon-button kiosk-header-reset" aria-label="Reset screen" title="Reset screen"
      disabled={!canReload} onClick={()=>reloadApp()}>Reset</button>}
    </div>
    <div className="kiosk-header-meta">
      {paired&&connection==='online'&&<p className="stark-header-subheading kiosk-header-name">{paired.device.label}</p>}
      <span className="stark-header-pill kiosk-status-badge" data-state={badgeState} role="status" aria-label="Kiosk activation status">{badgeLabel}</span>
    </div>
    </header>
    <div data-scanner={!!destination} className={displayOnly?'kiosk-workspace kiosk-workspace-view-only':rosterScope?'kiosk-workspace kiosk-workspace-with-roster':'kiosk-workspace'}>
    <CheckedInRoster scope={rosterScope} revision={rosterRevision} onAuthorizationChange={refresh} viewOnly={displayOnly} scanner={connection==='online'&&!!destination}>
    <section>{connection==='online'&&!displayOnly&&!destination&&!showPrelaunchMessage&&<h2 className="kiosk-task-title">Attendance kiosk</h2>}
      {connection==='checking'?<p role="status" className="stark-pending"><span className="stark-spinner" aria-hidden="true"/>Checking kiosk status…</p>:connection!=='online'?<>
        {connection==='unavailable'&&<p className="stark-error">STARK isn’t available right now</p>}
        <p className="stark-pending stark-muted" role="status"><span className="stark-spinner" aria-hidden="true"/>Trying to reconnect</p>
        <button ref={keypadAction} className="stark-primary" disabled={busy||!navigator.onLine} onClick={()=>void refresh()}>Retry connection</button>
      </>:status?.status==='active'||status?.status==='standby'?<>
        {status.status==='standby'&&!test&&<p role="status" className="stark-warning stark-pending"><span className="stark-spinner" aria-hidden="true"/>Waiting for a System Admin to activate this kiosk</p>}
        {!displayOnly&&!destination&&(status.status==='active'?<p>Check-in isn’t open yet</p>:<p>Ask a System Admin to activate this kiosk. This screen updates automatically</p>)}
      </>:<>
        {status?.status==='unpaired'&&<>
          <p>Ask a System Admin to set up this kiosk. You don’t need to sign in here</p>
          {pair&&<div className="pair-code stark-panel"><p>Pairing code</p><strong>{pair.code}</strong><small>Expires at {new Date(pair.expiresAt).toLocaleTimeString()}</small><p className="stark-pending stark-warning" role="status"><span className="stark-spinner" aria-hidden="true"/>{error?'Trying to check approval again':'Waiting for approval'}</p><small>A System Admin can activate this kiosk after pairing</small></div>}
          <div className="pair-actions">{pair?<button ref={keypadAction} disabled={busy} onClick={()=>void refresh()}>Check approval</button>:<button ref={keypadAction} className="stark-primary" disabled={busy} onClick={()=>void run(async(signal)=>rememberPair(await api('pair/start',signal,isPair,'POST')))}>Generate pairing code</button>}</div>
        </>}
        {!status&&<button className="stark-primary" disabled={busy} onClick={()=>void refresh()}>Retry connection</button>}
      </>}
      {(lastRegisteredDevice||status?.status==='unpaired')&&<BarcodePilot deviceId={lastRegisteredDevice} destination={destination}
        confirmedDeviceId={connection==='online'?(status?.status==='unpaired'?null:paired?.device.id):undefined}
        online={connection==='online'&&paired?.device.id===lastRegisteredDevice} refreshStatus={refresh} onAttendanceChanged={invalidateRoster} retryRef={scanRetry}/>}
      {!displayOnly&&connection!=='checking'&&!destination&&!showPrelaunchMessage&&
        <small className="kiosk-keypad-hint stark-muted">Keypad: Enter for the main action{!pair&&connection!=='offline'?' · + to reload':''}</small>}
      {error&&<p role="alert">{error}</p>}
    </section>
    </CheckedInRoster>
    </div>
    </main>;
}
const root=document.getElementById('root');if(!root)throw new Error('Missing root');
createRoot(root).render(<Kiosk/>);
if('serviceWorker' in navigator&&window.isSecureContext){
  // Unsupported browsers, storage restrictions, and failed installs are safe:
  // the online kiosk still runs even without an offline copy.
  void navigator.serviceWorker.register('/kiosk/sw.js',{scope:'/kiosk/',updateViaCache:'none'}).catch(()=>{});
}
