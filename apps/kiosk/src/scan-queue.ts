import { useEffect,useRef,useState } from 'react';
import { onResume } from '../../../packages/shared/src/browser-update.js';
import { kioskFetch,serverClockSynced,serverNow } from './server-time.js';
import { kioskStudentLabel,maskKioskStudentId } from './student-label.js';
import { pilotStudentName } from '../../../packages/shared/src/barcode-pilot.js';
import type { Pending,Receipt,Feedback,ManualReview,ScanPanelProps } from './scan-types.js';
import {memoryQueue,openPendingQueue,type PendingQueueStorage} from './pending-storage.js';

// Buffer a line of students without waiting for individual network round trips.
const maximumPending=32;
const pendingRetentionMs=24*60*60_000;
// Retry an unconfirmed scan without waiting for someone to press Retry.
// Back off so a long outage sends at most one request a minute.
const firstAutoRetryMs=5_000,maxAutoRetryMs=60_000;
// Every scan the kiosk cannot accept says so. It is never saved or sent.
export const refusedScanMessage='Scan not recorded · Try again';
const refusedScanFeedbackMs=5_000;
export const waitingScanMessage='Waiting for confirmation';
const transientStatus=(status:number)=>status===408||status===425||status===429||status>=500;
const definitiveRejection=(status:number,error:unknown)=>
  (status===400&&(error==='invalid_input'||error==='not_pilot_id'))||(status===409&&error==='request_mismatch');
const expiredScan=(item:Pending)=>{const at=Date.parse(item.payload.capturedAt);return serverClockSynced()&&(!Number.isFinite(at)||serverNow()-at>=pendingRetentionMs);};
// A non-identifying reminder survives reload after irrecoverable requests
// have been removed. No device ID, student ID, request or receipt is retained.
const clearedMarker='stark:kiosk:previous-scans-cleared';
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
  if(data.creditedTodayMs!==undefined&&(data.outcome!=='checked_out'||!Number.isSafeInteger(data.creditedTodayMs)||data.creditedTodayMs<0))return false;
  if(data.missedCheckoutDay!==undefined&&(data.outcome!=='checked_out'||scope==='test'||typeof data.missedCheckoutDay!=='string'||!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(data.missedCheckoutDay)))return false;
  if(data.outcome==='checked_in'||data.outcome==='checked_out')return scope==='test'?
    data.detailsPending===undefined&&data.studentName===undefined:
    typeof data.detailsPending==='boolean'&&(data.studentName===undefined||typeof data.studentName==='string');
  return data.outcome==='duplicate_scan'||data.outcome==='inactive_student'||data.outcome==='review_required'||data.outcome==='test_ended'||data.outcome==='test_scan_expired'||data.outcome==='manual_expired'||data.outcome==='manual_changed'||data.outcome==='test_manual_expired'||data.outcome==='test_manual_changed';
}

/** Owns best-effort durable and memory-only requests. Never acknowledge a scan before its server receipt. */
export function useScanQueue({deviceId,confirmedDeviceId,destination,online,refreshStatus,onAttendanceChanged}:ScanPanelProps){
  const [items,setItems]=useState<Pending[]|null>(null);
  const storage=useRef<PendingQueueStorage>(memoryQueue);
  const memoryOnlyRef=useRef(false);
  const volatileIds=useRef(new Set<string>());
  const reservations=useRef(new Set<string>());
  const [writes,setWrites]=useState(0);
  const [sending,setSending]=useState(false);
  const [memoryOnly,setMemoryOnly]=useState(false);
  const [recoveryWarning,setRecoveryWarning]=useState(false);
  const [clearing,setClearing]=useState(false);
  const [retentionTick,setRetentionTick]=useState(0);
  const [cleared,setCleared]=useState(()=>{try{return localStorage.getItem(clearedMarker)==='true';}catch{return false;}});
  const clearingRef=useRef(false);
  const [unconfirmed,setUnconfirmed]=useState<string|null>(null);
  // Only transport failures retry automatically, never a credential rejection.
  const autoRetry=useRef(false);
  const autoRetryAttempts=useRef(0);
  const [message,setMessage]=useState('');
  // A new key re-announces a repeated refusal to assistive technology.
  const [messageKey,setMessageKey]=useState(0);
  const refusalTimer=useRef<number|undefined>(undefined);
  const waitingTimer=useRef<number|undefined>(undefined);
  const waitingId=useRef<string|null>(null);
  const refusalActive=useRef(false);
  const deferredFeedback=useRef<Feedback|null>(null);
  const [result,setResult]=useState<Feedback|null>(null);
  const [leaving,setLeaving]=useState(false);
  const alive=useRef(true);
  const inFlight=useRef<AbortController|null>(null);
  const activeScope=useRef({deviceId,modeId:destination?.id});
  const exitTimer=useRef<number|undefined>(undefined);
  const timer=useRef<number|undefined>(undefined);
  const nextScan=useRef(0);
  const local=items?.filter(x=>x.deviceId===deviceId)??[];
  const foreign=items!==null&&items.length>local.length;
  const obsolete=confirmedDeviceId!==undefined&&items?.some(x=>x.deviceId!==confirmedDeviceId);
  const modeId=destination?.id;
  const volatilePending=!!items?.some(item=>volatileIds.current.has(item.payload.requestId));
  const clockReady=serverClockSynced();
  const ready=clockReady&&online&&!!deviceId&&!!destination&&items!==null&&!items.some(expiredScan)&&!obsolete&&!clearing&&!unconfirmed&&
    (!memoryOnly||(!items.length&&!writes&&!sending));
  function useMemoryOnly(){
    memoryOnlyRef.current=true;setMemoryOnly(true);
  }
  useEffect(()=>{
    if(!volatilePending)return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',warn);
    return()=>window.removeEventListener('beforeunload',warn);
  },[volatilePending]);
  const retry=()=>{setUnconfirmed(null);setMessage('');};
  useEffect(()=>{
    const timer=window.setInterval(()=>setRetentionTick(n=>n+1),15*60_000);
    const stop=onResume(()=>setRetentionTick(n=>n+1));
    return ()=>{clearInterval(timer);stop();};
  },[]);
  useEffect(()=>{
    alive.current=true;
    void openPendingQueue().then(value=>{
      if(!alive.current)return;
      storage.current=value.storage;
      if(!value.storage.durable)useMemoryOnly();
      if(value.recoveryWarning)setRecoveryWarning(true);
      setItems(value.items);
    },()=>{if(alive.current){storage.current=memoryQueue;useMemoryOnly();setRecoveryWarning(true);setItems([]);}});
    return()=>{alive.current=false;inFlight.current?.abort();inFlight.current=null;clearTimeout(timer.current);clearTimeout(exitTimer.current);clearTimeout(refusalTimer.current);clearTimeout(waitingTimer.current);};
  },[]);
  useEffect(()=>{
    if(!items||writes||sending||inFlight.current||clearingRef.current)return;
    const old=items.filter(item=>expiredScan(item)||(confirmedDeviceId!==undefined&&item.deviceId!==confirmedDeviceId));
    if(!old.length)return;
    const ids=new Set(old.map(item=>item.payload.requestId));
    clearingRef.current=true;setClearing(true);
    // Only a successful status response establishes that the old binding
    // is gone. Independently remove queued records over 24 hours old to
    // avoid retaining student IDs indefinitely; retain a non-identifying
    // warning so a mentor can reconcile any unconfirmed attendance.
    void storage.current.remove([...ids]).catch(()=>{if(alive.current){setRecoveryWarning(true);useMemoryOnly();}}).then(()=>{
      for(const id of ids)volatileIds.current.delete(id);
      try{localStorage.setItem(clearedMarker,'true');}catch{/* Marker is optional. */}
      if(alive.current){
        setItems(old=>old?.filter(item=>!ids.has(item.payload.requestId))??null);
        setUnconfirmed(null);setCleared(true);
      }
    }).finally(()=>{
      clearingRef.current=false;
      if(alive.current)setClearing(false);
    });
  },[confirmedDeviceId,items,writes,sending,clearing,retentionTick,clockReady]);
  function dismissCleared(){
    try{localStorage.removeItem(clearedMarker);}catch{/* Storage unavailable. */}
    setCleared(false);
  }
  useEffect(()=>onResume(()=>{if(autoRetry.current)setUnconfirmed(null);}),[]);
  useEffect(()=>{
    if(!unconfirmed||!autoRetry.current)return;
    const delay=Math.min(maxAutoRetryMs,firstAutoRetryMs*2**autoRetryAttempts.current);
    autoRetryAttempts.current++;
    const timer=window.setTimeout(()=>setUnconfirmed(null),delay);
    return()=>clearTimeout(timer);
  },[unconfirmed]);
  useEffect(()=>{
    activeScope.current={deviceId,modeId};
    clearTimeout(timer.current);clearTimeout(exitTimer.current);setLeaving(false);
    clearTimeout(refusalTimer.current);refusalActive.current=false;deferredFeedback.current=null;
    clearTimeout(waitingTimer.current);waitingId.current=null;
    setResult(null);setMessage('');setUnconfirmed(null);
  },[deviceId,modeId]);
  useEffect(()=>{
    if(!serverClockSynced()||!online||!navigator.onLine||!items||items.some(expiredScan)||obsolete||clearing||unconfirmed||inFlight.current)return;
    const next=items.filter(x=>x.deviceId===deviceId)
      .sort((a,b)=>a.payload.capturedAt.localeCompare(b.payload.capturedAt))[0];
    if(!next)return;
    const controller=new AbortController();
    inFlight.current=controller;setSending(true);
    const feedback=nextScan.current;
    const timeout=window.setTimeout(()=>controller.abort(),8000);
    async function send(){
      try {
        const path='testId' in next!.payload?'test':'barcode';
        const endpoint=next!.payload.confirmation?'manual/confirm':path;
        const response=await kioskFetch('/api/v1/kiosk/attendance/'+endpoint,{
          method:'POST',cache:'no-store',redirect:'error',credentials:'same-origin',
          headers:{'Content-Type':'application/json'},body:JSON.stringify(next!.payload),signal:controller.signal,
        });
        if(response.status===401){
          if(alive.current){autoRetry.current=false;setUnconfirmed('This saved scan can only be retried with the original kiosk setup');refreshStatus();}
          return;
        }
        if(!response.ok){
          // Only retry transport/transient failures automatically. Other HTTP
          // errors may reflect a setup or configuration problem; keep the
          // original request unless STARK definitively rejected this payload.
          if(transientStatus(response.status))throw new Error('Unconfirmed scan');
          const error=response.headers.get('Content-Type')?.includes('application/json')?
            (await response.json().catch(()=>null))?.error:null;
          autoRetry.current=false;
          if(definitiveRejection(response.status,error)){
            await storage.current.remove([next!.payload.requestId]).catch(()=>{if(alive.current){setRecoveryWarning(true);useMemoryOnly();}});
            volatileIds.current.delete(next!.payload.requestId);
            autoRetryAttempts.current=0;
            if(alive.current){setItems(old=>old?.filter(x=>x.payload.requestId!==next!.payload.requestId)??null);refuse();}
          }else if(alive.current){
            setUnconfirmed('Not confirmed · Ask a mentor');
            refreshStatus();
          }
          return;
        }
        if(!response.headers.get('Content-Type')?.includes('application/json'))throw new Error('Unconfirmed scan');
        const data:unknown=await response.json();
        if(!receipt(data,path))throw new Error('Invalid receipt');
        // Do not remove anything on a timeout, rejected credentials, or a
        // response that cannot confirm the stored request's terminal outcome.
        // Attendance is already confirmed by the server; failure to clear a
        // recovery copy must not turn success into an uncertain scan.
        await storage.current.remove([next!.payload.requestId]).catch(()=>{if(alive.current){setRecoveryWarning(true);useMemoryOnly();}});
        volatileIds.current.delete(next!.payload.requestId);
        autoRetry.current=false;autoRetryAttempts.current=0;
        if(!alive.current)return;
        setItems(old=>old?.filter(x=>x.payload.requestId!==next!.payload.requestId)??null);
        if(waitingId.current===next!.payload.externalId){
          clearTimeout(waitingTimer.current);waitingId.current=null;setMessage(current=>current===waitingScanMessage?'':current);
        }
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
          const received={...data,studentLabel:kioskStudentLabel(name,maskKioskStudentId(id))};
          // A refused student sees only their warning. A genuine earlier
          // receipt may follow after it clears, unless a new scan starts first.
          if(refusalActive.current){if(confirmed)deferredFeedback.current=received;}
          else showFeedback(received);
        }
      }catch{
        if(alive.current){
          autoRetry.current=true;
          setUnconfirmed('confirmation' in next!.payload?'Attendance not confirmed · Retry saved scan when connected':'Scan not confirmed · Retry saved scan when connected');
        }
      }finally{
        clearTimeout(timeout);if(inFlight.current===controller)inFlight.current=null;
        if(alive.current)setSending(false);
      }
    }
    void send();
  },[deviceId,items,online,refreshStatus,onAttendanceChanged,sending,unconfirmed,obsolete,clearing,clockReady]);

  function showFeedback(feedback:Feedback){
    const confirmed=feedback.outcome==='checked_in'||feedback.outcome==='checked_out';
    setResult(feedback);
    clearTimeout(timer.current);clearTimeout(exitTimer.current);setLeaving(false);
    if(confirmed)exitTimer.current=window.setTimeout(()=>setLeaving(true),2600);
    timer.current=window.setTimeout(()=>setResult(null),confirmed?3000:5000);
  }

  /** Tell the student a scan was dropped: offline, unconfirmed earlier scan, or one-at-a-time mode. */
  function refuse(){
    clearTimeout(waitingTimer.current);waitingId.current=null;
    clearTimeout(timer.current);clearTimeout(exitTimer.current);setLeaving(false);setResult(null);
    refusalActive.current=true;setMessage(refusedScanMessage);setMessageKey(n=>n+1);
    clearTimeout(refusalTimer.current);
    refusalTimer.current=window.setTimeout(()=>{
      refusalActive.current=false;setMessage(current=>current===refusedScanMessage?'':current);
      const pending=deferredFeedback.current;deferredFeedback.current=null;
      if(pending)showFeedback(pending);
    },refusedScanFeedbackMs);
  }
  async function enqueue(id:string,confirmation?:ManualReview){
    if(!confirmation&&notePendingScan(id))return;
    if(!serverClockSynced()){refreshStatus();refuse();return;}
    if(!ready||!deviceId||!destination||!navigator.onLine){refuse();return;}
    // When durable storage is unavailable, wait for each server receipt.
    // A ref also closes the same-event-loop window before React re-renders.
    if(memoryOnlyRef.current&&(reservations.current.size||volatileIds.current.size||items?.length||inFlight.current)){refuse();return;}
    if(notePendingScan(id)){
      if(confirmation)setMessage(waitingScanMessage);
      return;
    }
    if(local.length+reservations.current.size>=maximumPending){
      setMessage('Wait for saved scans to finish before trying again');return;
    }
    reservations.current.add(id);
    clearTimeout(refusalTimer.current);refusalActive.current=false;deferredFeedback.current=null;
    clearTimeout(waitingTimer.current);waitingId.current=null;
    setWrites(n=>n+1);setMessage('');nextScan.current++;
    try {
      const scope=destination.kind==='test'?{testId:destination.id}:{activationId:destination.id};
      const next={deviceId,payload:{requestId:confirmation?.requestId??requestId(),...scope,externalId:id,capturedAt:new Date(serverNow()).toISOString(),
        ...(confirmation?{confirmation:confirmation.confirmation}:{})}};
      if(memoryOnlyRef.current)volatileIds.current.add(next.payload.requestId);
      else{
        try{await storage.current.add(next);}
        catch{
          // A write may have committed before its error surfaced. Retain the
          // exact UUID in memory and attempt best-effort cleanup on receipt.
          volatileIds.current.add(next.payload.requestId);
          if(alive.current)useMemoryOnly();
        }
      }
      if(alive.current)setItems(old=>[...(old??[]),next]);
    }finally{
      reservations.current.delete(id);
      if(alive.current)setWrites(n=>n-1);
    }
  }

  function hasPendingId(id:string){
    return reservations.current.has(id)||local.some(x=>x.payload.externalId===id);
  }
  // Immediate repeated reads from a badge left on the scanner stay quiet.
  // If the same request is stuck, explain that it is still waiting, not a
  // newly recorded scan or a refusal. Never enqueue a second toggle.
  function notePendingScan(id:string){
    if(!hasPendingId(id))return false;
    const item=local.find(x=>x.payload.externalId===id);
    if(unconfirmed||!online||!serverClockSynced()||(item&&serverNow()-Date.parse(item.payload.capturedAt)>=5_000)){
      clearTimeout(waitingTimer.current);
      clearTimeout(refusalTimer.current);refusalActive.current=false;deferredFeedback.current=null;
      waitingId.current=id;
      clearTimeout(timer.current);clearTimeout(exitTimer.current);setResult(null);setLeaving(false);
      setMessage(waitingScanMessage);setMessageKey(n=>n+1);
      waitingTimer.current=window.setTimeout(()=>{
        waitingId.current=null;setMessage(current=>current===waitingScanMessage?'':current);
      },refusedScanFeedbackMs);
    }
    return true;
  }
  return {items,local,foreign,obsolete,writes,sending,clearing,cleared,memoryOnly,recoveryWarning,volatilePending,unconfirmed,ready,
    message,messageKey,setMessage,result,setResult,leaving,retry,dismissCleared,hasPendingId,notePendingScan,enqueue,refuse};
}
