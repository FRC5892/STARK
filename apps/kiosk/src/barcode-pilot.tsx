import { useEffect,useRef,useState, type FormEvent, type RefObject } from 'react';
import { appFetch,onResume,reloadApp } from '../../../packages/shared/src/browser-update.js';
import { isPilotId,pilotPrefix } from '../../../packages/shared/src/barcode-pilot.js';

type Payload={requestId:string;activationId:string;externalId:string;capturedAt:string};
type Pending={deviceId:string;payload:Payload};
type Outcome='checked_in'|'checked_out'|'duplicate_scan'|'inactive_student'|'review_required';
type Receipt={outcome:Outcome;detailsPending?:boolean};
type ScanPanelProps={deviceId:string;activationId:string|null;online:boolean;onUnauthorized:()=>void;retryRef:RefObject<HTMLButtonElement|null>};
const maximumPending=12;
const storeName='pending-barcode';
let database:Promise<IDBDatabase>|undefined;

function openDatabase(){
  if(!database)database=new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('stark-kiosk-pilot',1);
    request.onupgradeneeded=()=>request.result.createObjectStore(storeName,{keyPath:'payload.requestId'});
    request.onerror=()=>reject(request.error);
    request.onblocked=()=>reject(new Error('Kiosk storage blocked'));
    request.onsuccess=()=>{
      const db=request.result;
      db.onversionchange=()=>{db.close();database=undefined;};
      resolve(db);
    };
  }).catch(error=>{database=undefined;throw error;});
  return database;
}
async function stored(){
  const db=await openDatabase();
  return new Promise<Pending[]>((resolve,reject)=>{
    const request=db.transaction(storeName,'readonly').objectStore(storeName).getAll();
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>resolve(request.result as Pending[]);
  });
}
async function persist(action:(store:IDBObjectStore)=>void){
  const db=await openDatabase();
  return new Promise<void>((resolve,reject)=>{
    const tx=db.transaction(storeName,'readwrite');
    tx.oncomplete=()=>resolve();
    tx.onabort=()=>reject(tx.error);
    action(tx.objectStore(storeName));
  });
}
function requestId(){
  // getRandomValues is available on older kiosk browsers without randomUUID.
  const bytes=crypto.getRandomValues(new Uint8Array(16));
  bytes[6]=(bytes[6]!&15)|64; bytes[8]=(bytes[8]!&63)|128;
  const hex=Array.from(bytes,n=>('0'+n.toString(16)).slice(-2)).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}
function receipt(value:unknown):value is Receipt{
  if(!value||typeof value!=='object')return false;
  const data=value as Partial<Receipt>;
  if(data.outcome==='checked_in'||data.outcome==='checked_out')return typeof data.detailsPending==='boolean';
  return data.outcome==='duplicate_scan'||data.outcome==='inactive_student'||data.outcome==='review_required';
}
const copy:Record<Outcome,string>={
  checked_in:'Checked in',checked_out:'Checked out',duplicate_scan:'Already scanned',
  inactive_student:'Student inactive',review_required:'Scan needs review',
};

export function BarcodePilot({deviceId,activationId,online,onUnauthorized,retryRef}:ScanPanelProps){
  const input=useRef<HTMLInputElement>(null);
  const [items,setItems]=useState<Pending[]|null>(null);
  const reservations=useRef(new Set<string>());
  const [writes,setWrites]=useState(0);
  const [focused,setFocused]=useState(false);
  const [sending,setSending]=useState(false);
  const [storageError,setStorageError]=useState(false);
  const [unconfirmed,setUnconfirmed]=useState<string|null>(null);
  const [message,setMessage]=useState('');
  const [result,setResult]=useState<Receipt|null>(null);
  const alive=useRef(true);
  const inFlight=useRef(false);
  const activeDevice=useRef(deviceId);
  const timer=useRef<number|undefined>(undefined);
  const nextScan=useRef(0);
  const local=items?.filter(x=>x.deviceId===deviceId)??[];
  const foreign=items!==null&&items.length>local.length;
  const ready=online&&!!activationId&&items!==null&&!storageError&&!unconfirmed;
  const retry=()=>{setUnconfirmed(null);setMessage('');};

  useEffect(()=>{
    alive.current=true;
    void stored().then(value=>{if(alive.current)setItems(value);},()=>{if(alive.current)setStorageError(true);});
    return()=>{alive.current=false;clearTimeout(timer.current);};
  },[]);
  useEffect(()=>onResume(()=>setUnconfirmed(null)),[]);
  useEffect(()=>{
    activeDevice.current=deviceId;
    setResult(null);setMessage('');setUnconfirmed(null);
  },[deviceId,activationId]);
  useEffect(()=>{
    if(ready&&(!document.activeElement||document.activeElement===document.body))input.current?.focus();
  },[ready]);

  useEffect(()=>{
    if(!online||!navigator.onLine||!items||storageError||unconfirmed||inFlight.current)return;
    const next=items.filter(x=>x.deviceId===deviceId)
      .sort((a,b)=>a.payload.capturedAt.localeCompare(b.payload.capturedAt))[0];
    if(!next)return;
    inFlight.current=true;setSending(true);
    const feedback=nextScan.current;
    const controller=new AbortController();
    const timeout=window.setTimeout(()=>controller.abort(),8000);
    async function send(){
      try {
        const response=await appFetch('/api/v1/kiosk/attendance/barcode',{
          method:'POST',cache:'no-store',redirect:'error',credentials:'same-origin',
          headers:{'Content-Type':'application/json'},body:JSON.stringify(next!.payload),signal:controller.signal,
        });
        if(response.status===401){
          if(alive.current){setUnconfirmed('Saved scan needs the original kiosk registration');onUnauthorized();}
          return;
        }
        if(!response.ok||!response.headers.get('Content-Type')?.includes('application/json'))throw new Error('Unconfirmed scan');
        const data:unknown=await response.json();
        if(!receipt(data))throw new Error('Invalid receipt');
        // Do not remove anything on a timeout, rejected credentials, or a
        // response that cannot confirm the stored request's terminal outcome.
        await persist(store=>{store.delete(next!.payload.requestId);});
        if(!alive.current)return;
        setItems(old=>old?.filter(x=>x.payload.requestId!==next!.payload.requestId)??null);
        if(activeDevice.current===next!.deviceId&&feedback===nextScan.current){
          setResult(data);
          clearTimeout(timer.current);
          timer.current=window.setTimeout(()=>setResult(null),5000);
        }
      }catch{
        if(alive.current)setUnconfirmed('Scan not confirmed · Retry when connected');
      }finally{
        clearTimeout(timeout);inFlight.current=false;
        if(alive.current)setSending(false);
      }
    }
    void send();
  },[deviceId,items,online,onUnauthorized,sending,storageError,unconfirmed]);

  async function capture(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const field=input.current;
    const value=field?.value??'';
    if(field)field.value='';
    if(!value||!ready||!activationId||!navigator.onLine)return;
    const id=value.startsWith(pilotPrefix)?value.slice(pilotPrefix.length):'';
    if(!isPilotId(id)){setResult(null);setMessage('Use a STARK test barcode · Real student IDs are off');return;}
    if(reservations.current.has(id)||local.some(x=>x.payload.externalId===id))return;
    if(local.length+reservations.current.size>=maximumPending){
      setMessage('Wait for saved scans to finish before scanning again');return;
    }
    reservations.current.add(id);
    setWrites(n=>n+1);setMessage('');setResult(null);nextScan.current++;
    try {
      const next={deviceId,payload:{requestId:requestId(),activationId,externalId:id,capturedAt:new Date().toISOString()}};
      await persist(store=>{store.add(next);});
      if(alive.current)setItems(old=>[...(old??[]),next]);
    }catch{
      if(alive.current)setStorageError(true);
    }finally{
      reservations.current.delete(id);
      if(alive.current)setWrites(n=>n-1);
    }
  }
  const confirmed=!!result&&['checked_in','checked_out'].includes(result.outcome);
  return <div className="barcode-pilot" data-reload-busy={writes>0||sending}>
    {activationId&&<><span className="barcode-pilot-tag">Test mode</span>
      <form onSubmit={event=>void capture(event)} className="barcode-pilot-form">
        <h2 className="barcode-pilot-title"><label htmlFor="barcode-pilot-input">Scan a test badge</label></h2>
        <input ref={input} className="barcode-pilot-input" id="barcode-pilot-input" type="text"
          inputMode="none" autoComplete="off" autoCapitalize="off" spellCheck={false}
          maxLength={96} placeholder={focused?'Scanner ready':'Tap here to focus the scanner'} aria-describedby="barcode-pilot-hint"
          onFocus={()=>setFocused(true)} onBlur={()=>setFocused(false)}
          disabled={!ready} data-reload-value="" data-reload-idle-focus
          onKeyDown={event=>{
            if(event.key==='Enter'&&(event.repeat||event.code==='NumpadEnter'||event.location===3)){event.preventDefault();return;}
            if(event.code==='NumpadAdd'){event.preventDefault();reloadApp();}
            if(event.key==='Escape'||event.code==='NumpadDecimal'){event.preventDefault();event.currentTarget.value='';setMessage('');}
          }}/>
        <small className="stark-muted" id="barcode-pilot-hint">Use a STARK test barcode · No real student IDs</small>
      </form></>}
    <div className="barcode-pilot-feedback" aria-live="polite" aria-atomic="true">
      {result&&activationId?<div className="stark-panel barcode-pilot-result" data-outcome={confirmed?'success':'notice'}>
        <strong>{copy[result.outcome]}</strong>{result.detailsPending&&<small>Details pending</small>}
      </div>:!message&&!storageError&&!unconfirmed&&activationId&&<span className="stark-muted">{writes||local.length?'Sending scan…':items===null?'Preparing scanner…':online?'':'Scanner offline'}</span>}
      {message&&<p className="stark-warning">{message}</p>}
      {storageError&&<p className="stark-error">Scanner storage unavailable · No new scans accepted</p>}
      {unconfirmed&&<p className="stark-warning">{unconfirmed}</p>}
      {!online&&local.length>0&&!unconfirmed&&<p className="stark-warning">Saved scans are waiting for the original kiosk connection</p>}
      {foreign&&<p className="stark-warning">Saved scans belong to another kiosk registration</p>}
    </div>
    {unconfirmed&&<button ref={retryRef} type="button" disabled={!online||sending} onClick={retry}>Retry saved scan</button>}
  </div>;
}
