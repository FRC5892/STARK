import { useEffect,useEffectEvent,useLayoutEffect,useRef,useState, type FormEvent, type RefObject } from 'react';
import { appFetch,onResume,reloadApp } from '../../../packages/shared/src/browser-update.js';
import { kioskStudentLabel,maskKioskStudentId } from './student-label.js';
import { isPilotId,isTestStudentId,pilotIds,pilotPrefix,pilotStudentNames } from '../../../packages/shared/src/barcode-pilot.js';

type Payload={requestId:string;externalId:string;capturedAt:string}&({activationId:string}|{testId:string;confirmation?:string});
type Destination={kind:'local'|'test'|'live';id:string};
type Pending={deviceId:string;payload:Payload};
type Outcome='checked_in'|'checked_out'|'duplicate_scan'|'inactive_student'|'review_required'|'test_ended'|'test_scan_expired'|'test_manual_expired'|'test_manual_changed';
type ManualReview={requestId:string;action:'checked_in'|'checked_out';expiresAt:string;confirmation:string};
function isManualReview(value:unknown):value is ManualReview{
  if(!value||typeof value!=='object')return false;
  const p=value as Partial<ManualReview>;
  return typeof p.requestId==='string'&&typeof p.confirmation==='string'&&
    (p.action==='checked_in'||p.action==='checked_out')&&typeof p.expiresAt==='string'&&Number.isFinite(Date.parse(p.expiresAt));
}
type Receipt={outcome:Outcome;detailsPending?:boolean;studentName?:string};
type Feedback=Receipt&{studentLabel?:string};
type ScanPanelProps={deviceId:string|null;confirmedDeviceId:string|null|undefined;destination:Destination|null;online:boolean;refreshStatus:()=>void;onAttendanceChanged:()=>void;retryRef:RefObject<HTMLButtonElement|null>};
// Buffer a line of students without waiting for individual network round trips.
const maximumPending=32;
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
  return data.outcome==='duplicate_scan'||data.outcome==='inactive_student'||data.outcome==='review_required'||data.outcome==='test_ended'||data.outcome==='test_scan_expired'||data.outcome==='test_manual_expired'||data.outcome==='test_manual_changed';
}
const copy:Record<Outcome,string>={
  checked_in:'Checked In',checked_out:'Checked Out',duplicate_scan:'Already scanned',
  inactive_student:'Student inactive',review_required:'Scan needs review',
  test_ended:'Test ended · Nothing recorded',test_scan_expired:'Request expired · Try again',
  test_manual_expired:'Confirmation expired · Enter the ID again',test_manual_changed:'Attendance changed · Enter the ID again',
};

export function BarcodePilot({deviceId,confirmedDeviceId,destination,online,refreshStatus,onAttendanceChanged,retryRef}:ScanPanelProps){
  const input=useRef<HTMLInputElement>(null);
  const [items,setItems]=useState<Pending[]|null>(null);
  const reservations=useRef(new Set<string>());
  const [writes,setWrites]=useState(0);
  const scan=useRef({value:'',lastKey:0,terminatorUntil:0});
  const [sending,setSending]=useState(false);
  const [storageError,setStorageError]=useState(false);
  const [clearing,setClearing]=useState(false);
  const [cleared,setCleared]=useState(()=>{try{return localStorage.getItem(clearedMarker)==='true';}catch{return false;}});
  const clearingRef=useRef(false);
  const [unconfirmed,setUnconfirmed]=useState<string|null>(null);
  const [message,setMessage]=useState('');
  const [result,setResult]=useState<Feedback|null>(null);
  const [leaving,setLeaving]=useState(false);
  const [manual,setManual]=useState(false);
  const [digits,setDigits]=useState('');
  const [review,setReview]=useState<ManualReview|null>(null);
  const [liveReview,setLiveReview]=useState<string|null>(null);
  const manualAvailable=destination?.kind==='test'||destination?.kind==='live';
  const [looking,setLooking]=useState(false);
  const lookup=useRef<AbortController|null>(null);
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
  const ready=online&&!!deviceId&&!!destination&&items!==null&&!obsolete&&!clearing&&!storageError&&!unconfirmed;
  const retry=()=>{setUnconfirmed(null);setMessage('');};
  function resetLookup(){
    const current=lookup.current;
    lookup.current=null;
    current?.abort();
    setLooking(false);setReview(null);setLiveReview(null);
  }
  function cancelManual(){
    resetLookup();
    if(input.current)input.current.value='';
    setManual(false);setDigits('');setMessage('');
  }
  function beginManual(digit=''){
    if(!ready||!manualAvailable)return;
    resetLookup();setManual(true);setDigits(digit);setResult(null);setMessage('');
  }

  useEffect(()=>{
    alive.current=true;
    void stored().then(value=>{if(alive.current)setItems(value);},()=>{if(alive.current)setStorageError(true);});
    return()=>{alive.current=false;lookup.current?.abort();clearTimeout(timer.current);clearTimeout(exitTimer.current);};
  },[]);
  useEffect(()=>{
    if(confirmedDeviceId===undefined||!items||writes||sending||inFlight.current||clearingRef.current||storageError)return;
    const old=items.filter(item=>item.deviceId!==confirmedDeviceId);
    if(!old.length)return;
    const ids=new Set(old.map(item=>item.payload.requestId));
    clearingRef.current=true;setClearing(true);
    // Only a successful status response establishes that the old binding
    // is gone. A temporary outage or a different activation/test on the
    // same registration must never discard recoverable idempotent requests.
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
  },[confirmedDeviceId,items,writes,sending,storageError,clearing]);
  function dismissCleared(){
    try{localStorage.removeItem(clearedMarker);}catch{/* Storage unavailable. */}
    setCleared(false);
  }
  useEffect(()=>onResume(()=>setUnconfirmed(null)),[]);
  useEffect(()=>{
    activeScope.current={deviceId,modeId};
    clearTimeout(timer.current);clearTimeout(exitTimer.current);setLeaving(false);
    lookup.current?.abort();lookup.current=null;
    setManual(false);setDigits('');setLooking(false);setReview(null);setLiveReview(null);
    if(input.current)input.current.value='';
    setResult(null);setMessage('');setUnconfirmed(null);
  },[deviceId,modeId]);
  useEffect(()=>{
    if(!ready||!manualAvailable){
      lookup.current?.abort();lookup.current=null;
      setManual(false);setDigits('');setLooking(false);setReview(null);setLiveReview(null);
      if(input.current)input.current.value='';
    }
  },[ready,modeId,manualAvailable]);
  useEffect(()=>{
    if(!manual)return;
    const delay=review?Math.max(0,Date.parse(review.expiresAt)-Date.now()):45_000;
    const expiry=window.setTimeout(()=>{
      lookup.current?.abort();lookup.current=null;
      setManual(false);setDigits('');setLooking(false);setReview(null);setLiveReview(null);
      if(input.current)input.current.value='';
      setMessage((review||liveReview)?'Confirmation expired · Enter the ID again':'Entry cleared · Type the ID again');
    },delay);
    return()=>clearTimeout(expiry);
  },[manual,review,liveReview,digits]);
  useLayoutEffect(()=>{
    if(manual)input.current?.focus();
  },[manual]);

  useEffect(()=>{
    if(!online||!navigator.onLine||!items||obsolete||clearing||storageError||unconfirmed||inFlight.current)return;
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
        const endpoint=path==='test'&&'confirmation' in next!.payload?'test/manual/confirm':path;
        const response=await appFetch('/api/v1/kiosk/attendance/'+endpoint,{
          method:'POST',cache:'no-store',redirect:'error',credentials:'same-origin',
          headers:{'Content-Type':'application/json'},body:JSON.stringify(next!.payload),signal:controller.signal,
        });
        if(response.status===401){
          if(alive.current){setUnconfirmed('Saved scan needs the original kiosk registration');refreshStatus();}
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
          const name=path==='test'?(id===pilotIds[0]?pilotStudentNames[0]:id===pilotIds[1]?pilotStudentNames[1]:undefined):data.studentName;
          setResult({...data,studentLabel:kioskStudentLabel(name,maskKioskStudentId(id))});
          clearTimeout(timer.current);clearTimeout(exitTimer.current);setLeaving(false);
          if(confirmed)exitTimer.current=window.setTimeout(()=>setLeaving(true),2600);
          timer.current=window.setTimeout(()=>setResult(null),confirmed?3000:5000);
        }
      }catch{
        if(alive.current)setUnconfirmed('confirmation' in next!.payload?'Request not confirmed · Retry when connected':'Scan not confirmed · Retry when connected');
      }finally{
        clearTimeout(timeout);inFlight.current=false;
        if(alive.current)setSending(false);
      }
    }
    void send();
  },[deviceId,items,online,refreshStatus,onAttendanceChanged,sending,storageError,unconfirmed,obsolete,clearing]);

  async function enqueue(id:string,confirmation?:ManualReview){
    if(!ready||!deviceId||!destination||!navigator.onLine)return;
    if(reservations.current.has(id)||local.some(x=>x.payload.externalId===id)){
      if(confirmation)setMessage('That ID already has a request in progress');
      return;
    }
    if(local.length+reservations.current.size>=maximumPending){
      setMessage('Wait for saved requests to finish before trying again');return;
    }
    reservations.current.add(id);
    setWrites(n=>n+1);setMessage('');nextScan.current++;
    try {
      const scope=destination.kind==='test'?{testId:destination.id,...(confirmation?{confirmation:confirmation.confirmation}:{})}:{activationId:destination.id};
      const next={deviceId,payload:{requestId:confirmation?.requestId??requestId(),...scope,externalId:id,capturedAt:new Date().toISOString()}};
      await persist(store=>{store.add(next);});
      if(alive.current)setItems(old=>[...(old??[]),next]);
    }catch{
      if(alive.current)setStorageError(true);
    }finally{
      reservations.current.delete(id);
      if(alive.current)setWrites(n=>n-1);
    }
  }
  async function submitManual(){
    if(!ready||!destination||!manualAvailable||!navigator.onLine||lookup.current)return;
    const id=input.current?.value??'';
    if(!id)return;
    if(!isTestStudentId(id)){
      setMessage('Enter a numeric student ID');
      return;
    }
    if(destination.kind==='live'){
      if(liveReview!==id){setLiveReview(id);setMessage('');return;}
      cancelManual();
      await enqueue(id);
      return;
    }
    if(review){
      if(Date.parse(review.expiresAt)<=Date.now()){
        resetLookup();setMessage('Confirmation expired · Review the ID again');return;
      }
      cancelManual();
      await enqueue(id,review);
      return;
    }
    if(reservations.current.has(id)||local.some(x=>x.payload.externalId===id)){
      setMessage('Wait for this ID’s saved request to finish');return;
    }
    const controller=new AbortController();
    lookup.current=controller;setLooking(true);setMessage('');
    const timeout=window.setTimeout(()=>controller.abort(),8000);
    try{
      const response=await appFetch('/api/v1/kiosk/attendance/test/manual/preview',{
        method:'POST',cache:'no-store',redirect:'error',credentials:'same-origin',
        headers:{'Content-Type':'application/json'},body:JSON.stringify({testId:destination.id,externalId:id}),signal:controller.signal,
      });
      if(lookup.current!==controller)return;
      if(response.status===401||response.status===409)refreshStatus();
      if(!response.ok)throw new Error('Unable to review ID');
      const data:unknown=await response.json();
      if(lookup.current!==controller)return;
      if(!isManualReview(data)||Date.parse(data.expiresAt)<=Date.now())throw new Error('Invalid or expired review');
      setReview(data);
    }catch{
      if(lookup.current===controller)setMessage('Could not review the ID · Press Enter to retry');
    }finally{
      clearTimeout(timeout);
      if(lookup.current===controller){lookup.current=null;setLooking(false);}
    }
  }
  function submitScan(value:string){
    const prefixed=value.slice(0,pilotPrefix.length).toUpperCase()===pilotPrefix;
    const id=prefixed?value.slice(pilotPrefix.length):value;
    if((prefixed&&destination?.kind!=='live'&&isPilotId(id))||(!prefixed&&manualAvailable&&isTestStudentId(id))){
      if(manual)cancelManual();
      void enqueue(id);
    }else{
      setResult(null);setMessage(destination?.kind==='test'?'Scan a numeric student badge or STARK test barcode':destination?.kind==='live'?'Scan a numeric student badge':'Use a STARK test barcode · Real student IDs are off');
    }
  }
  function capture(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const value=input.current?.value??'';
    if(value.toUpperCase().startsWith(pilotPrefix)){submitScan(value);return;}
    void submitManual();
  }
  function manualInput(value:string){
    resetLookup();setMessage('');setDigits(value);
    if(/[^0-9]/.test(value))setMessage('IDs contain digits only');
  }

  // HID scanners send key events followed by Enter. Capture the short
  // sequence on the page, not in a field. Numeric badges are accepted in Test mode and regular attendance.
  const onKioskKey=useEffectEvent((event:KeyboardEvent)=>{
    if(!ready||!navigator.onLine||document.hidden||event.defaultPrevented||event.isComposing||
      event.metaKey||event.ctrlKey||event.altKey)return;
    const target=event.target instanceof Element?event.target:null;
    const editor=target?.closest('input, textarea, select, [contenteditable], [role="textbox"]');
    const frame=scan.current;
    if(target?.closest('dialog, [role="dialog"]')||(editor&&editor!==input.current)){
      frame.value='';return;
    }
    const now=performance.now();
    if(now-frame.lastKey>1000)frame.value='';
    const keypadDigit=/^Numpad[0-9]$/.test(event.code);
    const keypadEnter=event.key==='Enter'&&(event.code==='NumpadEnter'||event.location===3);
    if(event.key==='Enter'){
      if(frame.value||now<frame.terminatorUntil){
        event.preventDefault();
        if(event.repeat||!frame.value)return;
        const value=frame.value;
        frame.value='';frame.terminatorUntil=now+150;
        submitScan(value);return;
      }
      if(manual&&(keypadEnter||event.repeat)){
        event.preventDefault();
        if(!event.repeat)void submitManual();
      }
      return;
    }
    if(manual&&(event.key==='Escape'||['NumpadDecimal','NumpadMultiply','NumpadSubtract','NumpadAdd'].includes(event.code))){
      event.preventDefault();frame.value='';
      if(event.repeat)return;
      if(event.code==='NumpadAdd'){reloadApp();return;}
      if(event.code==='NumpadSubtract'&&input.current){
        input.current.value=input.current.value.slice(0,-1);
        manualInput(input.current.value);input.current.focus();return;
      }
      cancelManual();return;
    }
    if(event.key.length!==1&&!keypadDigit){
      if(event.key!=='Shift')frame.value='';
      return;
    }
    const key=keypadDigit?event.code.slice(-1):event.key;
    if(frame.value||key.toUpperCase()===pilotPrefix[0]||(!manual&&!keypadDigit&&/^[0-9]$/.test(key))){
      event.preventDefault();
      if(!event.repeat){
        // Bound an incomplete or unrecognized scan. It never leaves memory.
        if(frame.value.length<97)frame.value+=key;
        frame.lastKey=now;frame.terminatorUntil=0;
      }
      return;
    }
    if(keypadDigit&&manualAvailable){
      event.preventDefault();
      if(event.repeat)return;
      // An intentional keypad entry starts a new interaction, not a scanner terminator.
      frame.terminatorUntil=0;
      if(!manual){beginManual(key);return;}
      const field=input.current;
      if(!field)return;
      const start=field.selectionStart??field.value.length,end=field.selectionEnd??start;
      if(field.value.length-end+start<field.maxLength){
        field.setRangeText(key,start,end,'end');manualInput(field.value);
      }
      field.focus();
    }
  });
  useEffect(()=>{
    function resetScan(){scan.current={value:'',lastKey:0,terminatorUntil:0};}
    function handleKey(event:KeyboardEvent){onKioskKey(event);}
    resetScan();
    window.addEventListener('keydown',handleKey,true);
    window.addEventListener('blur',resetScan);
    document.addEventListener('visibilitychange',resetScan);
    return()=>{
      resetScan();
      window.removeEventListener('keydown',handleKey,true);
      window.removeEventListener('blur',resetScan);
      document.removeEventListener('visibilitychange',resetScan);
    };
  },[deviceId,modeId,ready]);
  const manualLabel=review?.action==='checked_out'?'Check out':'Check in';
  const confirmed=!!result&&['checked_in','checked_out'].includes(result.outcome);
  if(!destination&&!local.length&&!foreign&&!unconfirmed&&!writes&&!sending&&!cleared&&!clearing&&!storageError)return null;
  return <div className="barcode-pilot" data-scan-ready={ready} data-reload-busy={writes>0||sending||looking||clearing} data-reload-dirty={manual&&!!digits}>
    {destination&&(manual?<form onSubmit={capture} className="barcode-pilot-form">
        <input ref={input} className="barcode-pilot-input" id="barcode-pilot-input" type="text"
          inputMode={review||liveReview?'none':'numeric'} defaultValue={digits} autoComplete="off" autoCapitalize="off" spellCheck={false}
          maxLength={64}
          placeholder="Student ID" aria-label="Student ID" aria-describedby="barcode-pilot-hint"
          disabled={!ready} data-reload-value="" data-reload-idle-focus
          onChange={event=>manualInput(event.currentTarget.value)}/>
        <small className="stark-muted barcode-manual-hint" id="barcode-pilot-hint">
          <span className="barcode-manual-legend">
            <span>
              <svg className="barcode-manual-symbol" viewBox="0 0 16 16" role="img" aria-label="Minus">
                <path d="M2 8h12" fill="none" stroke="currentColor" strokeWidth="3"/>
              </svg>{' '}<span>Backspace</span>
            </span>
            <span>
              <svg className="barcode-manual-symbol" viewBox="0 0 16 16" role="img" aria-label="Multiply">
                <path d="m3 3 10 10M13 3 3 13" fill="none" stroke="currentColor" strokeWidth="3"/>
              </svg>{' '}<span>Cancel</span>
            </span>
            <span><strong>Enter</strong>{' '}<span>{review||liveReview?'Confirm':'Review'}</span></span>
          </span>
        </small>
        <div className="barcode-manual-review" role="status" aria-live="polite" aria-atomic="true">
          {review?<div className="stark-panel">
            <strong>Confirm {review.action==='checked_out'?'checkout':'check-in'}</strong>
            <span>{digits===pilotIds[0]?pilotStudentNames[0]:digits===pilotIds[1]?pilotStudentNames[1]:'Test badge'}</span>
          </div>:liveReview?<div className="stark-panel"><strong>Confirm attendance</strong><span>Student ID {liveReview.length>4?'••••'+liveReview.slice(-4):'••••'}</span></div>:looking?<span>Checking test ID…</span>:null}
        </div><div className="barcode-manual-actions">
          <button type="button" onClick={cancelManual}>Cancel</button>
          <button className="stark-primary" type="submit" disabled={looking}>{review?manualLabel:liveReview?'Confirm':'Review ID'}</button>
        </div>
      </form>:<div className="barcode-scanner-ready">
        {manualAvailable?<>
          <button className="barcode-manual-start" type="button" disabled={!ready}
            onClick={()=>beginManual()}>Scan or use keypad</button>
          <p className="barcode-keypad-hint">Scan a badge or type your student ID</p>
        </>:<p className="barcode-pilot-title barcode-scan-instruction">Scan a badge</p>}
      </div>)}
    <div className="barcode-pilot-feedback" aria-live="polite" aria-atomic="true">
      {result&&destination?(confirmed?<button key={result.outcome} type="button" className="kiosk-attendance-toast"
        data-leaving={leaving||undefined} data-outcome={result.outcome} onClick={()=>setResult(null)}>
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 4v15m-7-7 7 7 7-7"/>
        </svg>
        <span className="kiosk-attendance-toast-copy">
          <strong>{copy[result.outcome]}</strong>
          {result.studentLabel&&<small>{result.studentLabel}</small>}
          {result.detailsPending&&<small>Details pending</small>}</span>
      </button>:<div className="stark-panel barcode-pilot-result"><strong>{copy[result.outcome]}</strong></div>):!message&&!storageError&&!unconfirmed&&destination&&(writes>0||local.length>0||items===null||!online)&&
        <span className="stark-muted">{writes||local.length?'Sending…':items===null?'Preparing scanner…':'Scanner offline'}</span>}
      {message&&<p className="stark-warning">{message}</p>}
      {storageError&&<p className="stark-error">Scanner storage unavailable · No new scans accepted</p>}
      {unconfirmed&&<p className="stark-warning">{unconfirmed}</p>}
      {!online&&local.length>0&&!unconfirmed&&<p className="stark-warning">Saved scans are waiting for the original kiosk connection</p>}
      {foreign&&!obsolete&&<p className="stark-warning">Saved scans belong to another kiosk registration</p>}
      {cleared&&<><p className="stark-warning">Saved scans from a previous kiosk registration could not be confirmed and were cleared</p>
        <button ref={!unconfirmed?retryRef:undefined} type="button" onClick={dismissCleared}>Dismiss warning</button></>}
    </div>
    {unconfirmed&&<button ref={retryRef} type="button" disabled={!online||sending} onClick={retry}>Retry saved scan</button>}
  </div>;
}
