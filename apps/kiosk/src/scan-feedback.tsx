import type { ScanPanelProps,Outcome } from './scan-types.js';
import { refusedScanMessage,waitingScanMessage,type useScanQueue } from './scan-queue.js';

const hours=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
// A Central meeting date such as "2026-12-22"; format it as a calendar date, not a local instant.
const meetingDate=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'short',day:'numeric'});
const missedCheckout=(day:string)=>meetingDate.format(new Date(day+'T00:00:00Z'))+' · Checkout missed';
const copy:Record<Outcome,string>={
  checked_in:'Checked in',checked_out:'Checked out',duplicate_scan:'Already scanned',
  inactive_student:'Inactive student',review_required:'Scan not recorded · Try again',
  test_ended:'Test ended · Nothing recorded',test_scan_expired:'Scan expired · Try again',
  manual_expired:'Confirmation expired · Enter the ID again',manual_changed:'Student details changed · Enter the ID again',
  test_manual_expired:'Confirmation expired · Enter the ID again',test_manual_changed:'Student details changed · Enter the ID again',
};

export function ScanFeedback({queue,destination,online,retryRef}:Pick<ScanPanelProps,'destination'|'online'|'retryRef'>&{queue:ReturnType<typeof useScanQueue>}){
  const {result,setResult,leaving,message,messageKey,memoryOnly,recoveryWarning,volatilePending,unconfirmed,writes,local,items,foreign,obsolete,cleared,sending,retry,dismissCleared}=queue;
  const confirmed=!!result&&['checked_in','checked_out'].includes(result.outcome);
  // A refused scan is the student's only message for its 5 seconds: the
  // saved-scan warnings and Retry return afterward. The kiosk retries by itself.
  const refusing=message===refusedScanMessage;
  return <>
    <div className="barcode-pilot-feedback" aria-live="polite" aria-atomic="true">
      {!refusing&&message!==waitingScanMessage&&result&&destination?(confirmed?<button key={result.outcome} type="button" className="kiosk-attendance-toast"
        data-leaving={leaving||undefined} data-outcome={result.outcome} onClick={()=>setResult(null)}>
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 4v15m-7-7 7 7 7-7"/>
        </svg>
        <span className="kiosk-attendance-toast-copy">
          {result.studentLabel?<><strong>{result.studentLabel}</strong><small className="kiosk-attendance-toast-status">{copy[result.outcome]}</small></>:<strong>{copy[result.outcome]}</strong>}
          {result.detailsPending&&<small>Details pending</small>}
          {result.outcome==='checked_out'&&result.creditedTodayMs!==undefined&&<small><span>{destination.kind==='test'?'Test hours today':'Hours today'}: </span><b>{hours.format(result.creditedTodayMs/3_600_000)}</b></small>}
          {result.outcome==='checked_out'&&result.missedCheckoutDay&&<small className="kiosk-attendance-toast-warning">{missedCheckout(result.missedCheckoutDay)}</small>}</span>
      </button>:<div className="stark-panel barcode-pilot-result"><strong>{copy[result.outcome]}</strong></div>):!message&&!unconfirmed&&destination&&(writes>0||local.length>0||items===null||!online)&&
        <span className="stark-muted">{writes||local.length?'Sending…':items===null?'Preparing scanner…':'Scanner offline'}</span>}
      {message&&<p key={messageKey} className="stark-warning">{message}</p>}
      {!refusing&&<>{memoryOnly&&destination&&<p className="stark-warning">Scan recovery is unavailable. Wait for confirmation before scanning again</p>}
      {volatilePending&&<p className="stark-warning">Keep this screen open until the scan is confirmed</p>}
      {recoveryWarning&&<p className="stark-warning">Some saved scans may not be recoverable. Ask a mentor to check attendance</p>}
      {unconfirmed&&message!==waitingScanMessage&&<p className="stark-warning">{unconfirmed}</p>}
      {!online&&local.length>0&&!unconfirmed&&<p className="stark-warning">Saved scans are waiting for this kiosk to reconnect</p>}
      {foreign&&!obsolete&&<p className="stark-warning">Saved scans belong to a different kiosk setup</p>}
      {cleared&&<><p className="stark-warning">Older saved scans were cleared. Ask a mentor to check their attendance</p>
        <button ref={!unconfirmed?retryRef:undefined} type="button" onClick={dismissCleared}>Dismiss warning</button></>}</>}
    </div>
    {unconfirmed&&!refusing&&<button ref={retryRef} type="button" disabled={!online||sending} onClick={retry}>Retry saved scan</button>}
  </>;
}
