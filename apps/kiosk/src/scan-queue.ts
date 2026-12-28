import { useEffect,useRef,useState } from 'react';
import { appFetch,onResume } from '../../../packages/shared/src/browser-update.js';
import { kioskStudentLabel,maskKioskStudentId } from './student-label.js';
import { pilotStudentName } from '../../../packages/shared/src/barcode-pilot.js';
import type { Pending,Receipt,Feedback,ManualReview,ScanPanelProps } from './scan-types.js';

// Buffer a line of students without waiting for individual network round trips.
const maximumPending=32;
const pendingRetentionMs=24*60*60_000;
const expiredScan=(item:Pending)=>{const at=Date.parse(item.payload.capturedAt);return !Number.isFinite(at)||Date.now()-at>=pendingRetentionMs;};
const storeName='pending-barcode';
// A non-identifying reminder survives reload after irrecoverable requests
// have been removed. No device ID, student ID, request or receipt is retained.
const clearedMarker='stark:kiosk:previous-scans-cleared';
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
function receipt(value:unknown,scope:'test'|'barcode'):value is Receipt{
  if(!value||typeof value!=='object')return false;
  const data=value as Partial<Receipt>;
  if(data.outcome==='checked_in'||data.outcome==='checked_out')return scope==='test'?
    data.detailsPending===undefined&&data.studentName===undefined:
    typeof data.detailsPending==='boolean'&&(data.studentName===undefined||typeof data.studentName==='string');
  return data.outcome==='duplicate_scan'||data.outcome==='inactive_student'||data.outcome==='review_required'||data.outcome==='test_ended'||data.outcome==='test_scan_expired'||data.outcome==='manual_expired'||data.outcome==='manual_changed'||data.outcome==='test_manual_expired'||data.outcome==='test_manual_changed';
}

/** Owns durable requests and dispatch. The browser never acknowledges a scan before its receipt. */
export function useScanQueue({deviceId,confirmedDeviceId,destination,online,refreshStatus,onAttendanceChanged}:ScanPanelProps){
  const [items,setItems]=useState<Pending[]|null>(null);
  const reservations=useRef(new Set<string>());
  const [writes,setWrites]=useState(0);
  const [sending,setSending]=useState(false);
  const [storageError,setStorageError]=useState(false);
  const [clearing,setClearing]=useState(false);
  const [retentionTick,setRetentionTick]=useState(0);
  const [cleared,setCleared]=useState(()=>{try{return localStorage.getItem(clearedMarker)==='true';}catch{return false;}});
  const clearingRef=useRef(false);
  const [unconfirmed,setUnconfirmed]=useState<string|null>(null);
  const [message,setMessage]=useState('');
  const [result,setResult]=useState<Feedback|null>(null);
  const [leaving,setLeaving]=useState(false);
  const alive=useRef(true);
  const inFlight=useRef(false);
  const activeScope=useRef({deviceId,modeId:destination?.id});
  const exitTimer=useRef<number|undefined>(undefined);
  const timer=useRef<number|undefined>(undefined);
  const nextScan=useRef(0);
  const local=items?.filter(x=>x.deviceId===deviceId)??[];
  const foreign=items!==null&&items.length>local.length;
  const obsolete=confirmedDeviceId!==undefined&&items?.some(x=>x.deviceId!==confirmedDeviceId);
  const modeId=destination?.id;
  const ready=online&&!!deviceId&&!!destination&&items!==null&&!items.some(expiredScan)&&!obsolete&&!clearing&&!storageError&&!unconfirmed;
  const retry=()=>{setUnconfirmed(null);setMessage('');};
  useEffect(()=>{
    const timer=window.setInterval(()=>setRetentionTick(n=>n+1),15*60_000);
    const stop=onResume(()=>setRetentionTick(n=>n+1));
    return ()=>{clearInterval(timer);stop();};
  },[]);
  useEffect(()=>{
    alive.current=true;
    void stored().then(value=>{if(alive.current)setItems(value);},()=>{if(alive.current)setStorageError(true);});
    return()=>{alive.current=false;clearTimeout(timer.current);clearTimeout(exitTimer.current);};
  },[]);
  useEffect(()=>{
    if(!items||writes||sending||inFlight.current||clearingRef.current||storageError)return;
    const old=items.filter(item=>expiredScan(item)||(confirmedDeviceId!==undefined&&item.deviceId!==confirmedDeviceId));
    if(!old.length)return;
    const ids=new Set(old.map(item=>item.payload.requestId));
    clearingRef.current=true;setClearing(true);
    // Only a successful status response establishes that the old binding
    // is gone. Independently remove queued records over 24 hours old to
    // avoid retaining student IDs indefinitely; retain a non-identifying
    // warning so a mentor can reconcile any unconfirmed attendance.
    void persist(store=>{for(const id of ids)store.delete(id);}).then(()=>{
      try{localStorage.setItem(clearedMarker,'true');}catch{/* Marker is optional. */}
      if(alive.current){
        setItems(old=>old?.filter(item=>!ids.has(item.payload.requestId))??null);
        setUnconfirmed(null);setCleared(true);
      }
    },()=>{if(alive.current)setStorageError(true);}).finally(()=>{
      clearingRef.current=false;
      if(alive.current)setClearing(false);
    });
  },[confirmedDeviceId,items,writes,sending,storageError,clearing,retentionTick]);
  function dismissCleared(){
    try{localStorage.removeItem(clearedMarker);}catch{/* Storage unavailable. */}
    setCleared(false);
  }
  useEffect(()=>onResume(()=>setUnconfirmed(null)),[]);
  useEffect(()=>{
    activeScope.current={deviceId,modeId};
    clearTimeout(timer.current);clearTimeout(exitTimer.current);setLeaving(false);
    setResult(null);setMessage('');setUnconfirmed(null);
  },[deviceId,modeId]);
  useEffect(()=>{
    if(!online||!navigator.onLine||!items||items.some(expiredScan)||obsolete||clearing||storageError||unconfirmed||inFlight.current)return;
    const next=items.filter(x=>x.deviceId===deviceId)
      .sort((a,b)=>a.payload.capturedAt.localeCompare(b.payload.capturedAt))[0];
    if(!next)return;
    inFlight.current=true;setSending(true);
    const feedback=nextScan.current;
    const controller=new AbortController();
    const timeout=window.setTimeout(()=>controller.abort(),8000);
    async function send(){
      try {
        const path='testId' in next!.payload?'test':'barcode';
        const endpoint=next!.payload.confirmation?'manual/confirm':path;
        const response=await appFetch('/api/v1/kiosk/attendance/'+endpoint,{
          method:'POST',cache:'no-store',redirect:'error',credentials:'same-origin',
          headers:{'Content-Type':'application/json'},body:JSON.stringify(next!.payload),signal:controller.signal,
        });
        if(response.status===401){
          if(alive.current){setUnconfirmed('This saved scan can only be retried with the original kiosk setup');refreshStatus();}
          return;
        }
        if(!response.ok||!response.headers.get('Content-Type')?.includes('application/json'))throw new Error('Unconfirmed scan');
        const data:unknown=await response.json();
        if(!receipt(data,path))throw new Error('Invalid receipt');
        // Do not remove anything on a timeout, rejected credentials, or a
        // response that cannot confirm the stored request's terminal outcome.
        await persist(store=>{store.delete(next!.payload.requestId);});
        if(!alive.current)return;
        setItems(old=>old?.filter(x=>x.payload.requestId!==next!.payload.requestId)??null);
        if(data.outcome==='test_ended')refreshStatus();
        const confirmed=data.outcome==='checked_in'||data.outcome==='checked_out';
        if(confirmed)onAttendanceChanged();
        const requestScope='testId' in next!.payload?next!.payload.testId:next!.payload.activationId;
        // Show confirmations as they arrive, even if the next students are already queued.
        // Never show a receipt from a kiosk or mode the screen has since left.
        if(activeScope.current.deviceId===next!.deviceId&&activeScope.current.modeId===requestScope&&
          (confirmed||feedback===nextScan.current)){
          const id=next!.payload.externalId;
          const name=path==='test'?pilotStudentName(id):data.studentName;
          setResult({...data,studentLabel:kioskStudentLabel(name,maskKioskStudentId(id))});
          clearTimeout(timer.current);clearTimeout(exitTimer.current);setLeaving(false);
          if(confirmed)exitTimer.current=window.setTimeout(()=>setLeaving(true),2600);
          timer.current=window.setTimeout(()=>setResult(null),confirmed?3000:5000);
        }
      }catch{
        if(alive.current)setUnconfirmed('confirmation' in next!.payload?'Attendance not confirmed · Retry saved scan when connected':'Scan not confirmed · Retry saved scan when connected');
      }finally{
        clearTimeout(timeout);inFlight.current=false;
        if(alive.current)setSending(false);
      }
    }
    void send();
  },[deviceId,items,online,refreshStatus,onAttendanceChanged,sending,storageError,unconfirmed,obsolete,clearing]);

  async function enqueue(id:string,confirmation?:ManualReview){
    if(!ready||!deviceId||!destination||!navigator.onLine)return;
    if(hasPendingId(id)){
      if(confirmation)setMessage('A scan for this student ID is already in progress');
      return;
    }
    if(local.length+reservations.current.size>=maximumPending){
      setMessage('Wait for saved scans to finish before trying again');return;
    }
    reservations.current.add(id);
    setWrites(n=>n+1);setMessage('');nextScan.current++;
    try {
      const scope=destination.kind==='test'?{testId:destination.id}:{activationId:destination.id};
      const next={deviceId,payload:{requestId:confirmation?.requestId??requestId(),...scope,externalId:id,capturedAt:new Date().toISOString(),
        ...(confirmation?{confirmation:confirmation.confirmation}:{})}};
      await persist(store=>{store.add(next);});
      if(alive.current)setItems(old=>[...(old??[]),next]);
    }catch{
      if(alive.current)setStorageError(true);
    }finally{
      reservations.current.delete(id);
      if(alive.current)setWrites(n=>n-1);
    }
  }

  function hasPendingId(id:string){
    return reservations.current.has(id)||local.some(x=>x.payload.externalId===id);
  }
  return {items,local,foreign,obsolete,writes,sending,clearing,cleared,storageError,unconfirmed,ready,
    message,setMessage,result,setResult,leaving,retry,dismissCleared,hasPendingId,enqueue};
}
