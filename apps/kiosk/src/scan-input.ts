import { useEffect,useEffectEvent,useLayoutEffect,useRef,useState, type FormEvent } from 'react';
import { reloadApp } from '../../../packages/shared/src/browser-update.js';
import { kioskFetch,serverClockSynced,serverNow } from './server-time.js';
import { isPilotId,isTestStudentId,pilotPrefix } from '../../../packages/shared/src/barcode-pilot.js';
import { isStudentId,studentIdLength } from '../../../packages/shared/src/student-identity.js';
import type { ManualReview,ScanPanelProps } from './scan-types.js';
import type { useScanQueue } from './scan-queue.js';

function isManualReview(value:unknown):value is ManualReview{
  if(!value||typeof value!=='object')return false;
  const p=value as Partial<ManualReview>;
  return typeof p.requestId==='string'&&typeof p.confirmation==='string'&&
    (p.studentName===null||typeof p.studentName==='string')&&typeof p.expiresAt==='string'&&Number.isFinite(Date.parse(p.expiresAt));
}

/** Shared keypad review and HID input. The queue is the only path to a committed scan. */
export function useScanInput({deviceId,destination,refreshStatus}:ScanPanelProps,queue:ReturnType<typeof useScanQueue>){
  const {ready,enqueue,hasPendingId,notePendingScan,message,setMessage,setResult,refuse}=queue;
  const modeId=destination?.id;
  const input=useRef<HTMLInputElement>(null);
  const scan=useRef({value:'',lastKey:0,terminatorUntil:0,discard:false});
  const [manual,setManual]=useState(false);
  const [digits,setDigits]=useState('');
  const [review,setReview]=useState<ManualReview|null>(null);
  const manualAvailable=destination?.kind==='test'||destination?.kind==='live';
  const [looking,setLooking]=useState(false);
  const lookup=useRef<AbortController|null>(null);
  function resetLookup(){
    const current=lookup.current;
    lookup.current=null;
    current?.abort();
    setLooking(false);setReview(null);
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

  useEffect(()=>()=>{lookup.current?.abort();lookup.current=null;},[]);
  useEffect(()=>{
    lookup.current?.abort();lookup.current=null;
    setManual(false);setDigits('');setLooking(false);setReview(null);
    if(input.current)input.current.value='';
  },[deviceId,modeId]);
  useEffect(()=>{
    if(!ready||!manualAvailable){
      lookup.current?.abort();lookup.current=null;
      setManual(false);setDigits('');setLooking(false);setReview(null);
      if(input.current)input.current.value='';
    }
  },[ready,modeId,manualAvailable]);
  useEffect(()=>{
    if(!manual)return;
    const delay=review?Math.max(0,Date.parse(review.expiresAt)-serverNow()):45_000;
    const expiry=window.setTimeout(()=>{
      lookup.current?.abort();lookup.current=null;
      setManual(false);setDigits('');setLooking(false);setReview(null);
      if(input.current)input.current.value='';
      setMessage(review?'Confirmation expired · Enter the ID again':'Entry cleared · Type the ID again');
    },delay);
    return()=>clearTimeout(expiry);
  },[manual,review,digits]);
  useLayoutEffect(()=>{
    if(manual&&input.current){input.current.focus();input.current.setSelectionRange(input.current.value.length,input.current.value.length);}
  },[manual]);
  async function submitManual(){
    if(!serverClockSynced()){refreshStatus();refuse();return;}
    if(!ready||!destination||!manualAvailable||!navigator.onLine||lookup.current)return;
    const id=input.current?.value??'';
    if(!id)return;
    // Manual entry always takes seven digits. Longer sample badges are scanner-only.
    if(!isStudentId(id)){
      setMessage('ID must be 7 digits · Try again');
      return;
    }
    if(review){
      if(Date.parse(review.expiresAt)<=serverNow()){
        resetLookup();setMessage('Confirmation expired · Review the ID again');return;
      }
      cancelManual();
      await enqueue(id,review);
      return;
    }
    if(hasPendingId(id)){
      setMessage('Waiting for confirmation');return;
    }
    const controller=new AbortController();
    lookup.current=controller;setLooking(true);setMessage('');
    const timeout=window.setTimeout(()=>controller.abort(),8000);
    try{
      const scope=destination.kind==='test'?{testId:destination.id}:{activationId:destination.id};
      const response=await kioskFetch('/api/v1/kiosk/attendance/manual/preview',{
        method:'POST',cache:'no-store',redirect:'error',credentials:'same-origin',
        headers:{'Content-Type':'application/json'},body:JSON.stringify({...scope,externalId:id}),signal:controller.signal,
      });
      if(lookup.current!==controller)return;
      if(response.status===401||response.status===403||response.status===409)refreshStatus();
      if(!response.ok)throw new Error('Unable to review ID');
      const data:unknown=await response.json();
      if(lookup.current!==controller)return;
      if(!isManualReview(data)||Date.parse(data.expiresAt)<=serverNow())throw new Error('Invalid or expired review');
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
    const validId=destination?.kind==='live'?isStudentId(id):isTestStudentId(id);
    if((prefixed&&destination?.kind!=='live'&&isPilotId(id))||(!prefixed&&manualAvailable&&validId)){
      if(manual)cancelManual();
      void enqueue(id);
    }else{
      setResult(null);setMessage(manualAvailable?'Badge not recognized · Try again':'Use a STARK test barcode · Real student IDs are off');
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
    if(/[^0-9]/.test(value))setMessage('Student IDs contain numbers only');
    else if(value.length>studentIdLength)setMessage('ID must be 7 digits · Try again');
  }

  // HID scanners send key events followed by Enter. Capture the short
  // sequence on the page, not in a field. Numeric badges are accepted in Test mode and regular attendance.
  const onKioskKey=useEffectEvent((event:KeyboardEvent)=>{
    // While attendance is showing but the kiosk can't accept a scan (offline,
    // an earlier scan unconfirmed, or one-at-a-time mode waiting), still read
    // scanner frames so each dropped scan gets feedback. Nothing is queued.
    const accepting=ready&&navigator.onLine&&serverClockSynced();
    if((!accepting&&!destination)||document.hidden||event.defaultPrevented||event.isComposing||
      event.metaKey||event.ctrlKey||event.altKey)return;
    const target=event.target instanceof Element?event.target:null;
    const editor=target?.closest('input, textarea, select, [contenteditable], [role="textbox"]');
    const frame=scan.current;
    const dialog=target?.closest('dialog, [role="dialog"]');
    if((dialog&&dialog!==input.current?.closest('dialog'))||(editor&&editor!==input.current)){
      if(frame.value)frame.discard=true;frame.value='';return;
    }
    const now=performance.now();
    // A stalled partial scan must not turn into a shorter, valid numeric ID.
    // Consume its remainder through Enter and ask for a complete rescan.
    if(frame.value&&now-frame.lastKey>1000){frame.value='';frame.discard=true;}
    const keypadDigit=/^Numpad[0-9]$/.test(event.code);
    const keypadEnter=event.key==='Enter'&&(event.code==='NumpadEnter'||event.location===3);
    if(event.key==='Enter'){
      if(frame.discard||frame.value||now<frame.terminatorUntil){
        event.preventDefault();
        if(event.repeat)return;
        if(frame.discard){frame.value='';frame.discard=false;frame.terminatorUntil=now+150;
          setResult(null);setMessage('Scan interrupted · Scan the badge again');return;}
        if(!frame.value)return;
        const value=frame.value;
        frame.value='';frame.terminatorUntil=now+150;
        if(!accepting){
          const capturedId=value.slice(0,pilotPrefix.length).toUpperCase()===pilotPrefix?value.slice(pilotPrefix.length):value;
          if(!serverClockSynced())refreshStatus();
          if(!notePendingScan(capturedId))refuse();
          return;
        }
        submitScan(value);return;
      }
      if(manual&&(keypadEnter||event.repeat)){
        event.preventDefault();
        if(!event.repeat)void submitManual();
      }
      return;
    }
    if(manual&&(event.key==='Escape'||['NumpadDecimal','NumpadMultiply','NumpadSubtract','NumpadAdd'].includes(event.code))){
      event.preventDefault();frame.value='';frame.discard=false;
      if(event.repeat)return;
      if(event.code==='NumpadAdd'){reloadApp();return;}
      if(event.code==='NumpadSubtract'&&input.current){
        input.current.value=input.current.value.slice(0,-1);
        manualInput(input.current.value);input.current.focus();return;
      }
      cancelManual();return;
    }
    if(event.key.length!==1&&!keypadDigit){
      if(event.key!=='Shift'&&frame.value){frame.value='';frame.discard=true;}
      return;
    }
    const key=keypadDigit?event.code.slice(-1):event.key;
    if(frame.discard||frame.value||key.toUpperCase()===pilotPrefix[0]||(!manual&&!keypadDigit&&/^[0-9]$/.test(key))){
      event.preventDefault();
      if(!event.repeat){
        // Bound an incomplete or unrecognized scan. It never leaves memory.
        if(!frame.discard){if(frame.value.length<97)frame.value+=key;else{frame.value='';frame.discard=true;}}
        frame.lastKey=now;frame.terminatorUntil=0;
      }
      return;
    }
    if(keypadDigit&&manualAvailable){
      event.preventDefault();
      if(event.repeat)return;
      if(!accepting&&!manual){if(!serverClockSynced())refreshStatus();refuse();return;}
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
  // The ready flag and keyboard capture become effective in the same
  // render, rather than permitting events before a passive effect installs.
  useLayoutEffect(()=>{
    function resetScan(){const frame=scan.current;scan.current={value:'',lastKey:0,terminatorUntil:0,discard:frame.discard||!!frame.value};}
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

  return {input,manual,manualAvailable,digits,review,looking,message,beginManual,cancelManual,capture,manualInput};
}
