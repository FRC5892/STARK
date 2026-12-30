import { NativeFullScreenDialog } from '../../../packages/shared/ui/native-full-screen-dialog.js';
import { DigitCodeField } from '../../../packages/shared/ui/digit-code-field.js';
import {kioskEntryMaxLength,studentIdLength} from '../../../packages/shared/src/student-identity.js';
import { kioskStudentLabel,maskKioskStudentId } from './student-label.js';
import type { useScanInput } from './scan-input.js';

export function ScanEntry({entry,ready}:{entry:ReturnType<typeof useScanInput>;ready:boolean}){
  const {input,manual,manualAvailable,digits,review,looking,message,beginManual,cancelManual,capture,manualInput}=entry;
  return <>
      <div className="barcode-scanner-ready">
        {manualAvailable?<>
          <button className="barcode-manual-start stark-primary" type="button" disabled={!ready}
            onClick={()=>beginManual()}>Scan or use keypad</button>
          <p className="barcode-keypad-hint">Scan a badge or type your student ID</p>
        </>:<p className="barcode-pilot-title barcode-scan-instruction">Scan a badge</p>}
      </div>
      {manual&&<NativeFullScreenDialog titleId="barcode-manual-title" onCancel={cancelManual}>
      <form onSubmit={capture} className="barcode-pilot-form stark-native-dialog-form">
        <h2 id="barcode-manual-title">Student ID</h2>
        <DigitCodeField inputRef={input} digits={digits} length={studentIdLength} id="barcode-pilot-input"
          inputMode={review?'none':'numeric'} autoComplete="off" autoCapitalize="off" spellCheck={false}
          maxLength={kioskEntryMaxLength}
          aria-label="Student ID" aria-describedby="barcode-pilot-hint"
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
            <span><strong>Enter</strong>{' '}<span>{review?'Confirm':'Review'}</span></span>
          </span>
        </small>
        <div className="barcode-manual-review" role="status" aria-live="polite" aria-atomic="true">
          {review?<div className="stark-panel">
            <strong>Confirm student</strong>
            <span>{kioskStudentLabel(review.studentName,maskKioskStudentId(digits))}</span>
          </div>:looking?<span>Checking student ID…</span>:null}
        </div>{message&&<p className="stark-warning barcode-manual-message" role="alert">{message}</p>}<div className="barcode-manual-actions stark-native-dialog-actions">
          <button type="button" onClick={cancelManual}>Cancel</button>
          <button className="stark-primary" type="submit" disabled={looking}>{review?'Confirm':'Review ID'}</button>
        </div>
      </form></NativeFullScreenDialog>}</>
}
