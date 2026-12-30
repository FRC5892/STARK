import { useState,type ComponentProps,type RefObject } from 'react';

/** A single real input (keyboard, autofill, selection and assistive technology)
 * with visually separate boxes. Never truncate a longer value into a valid ID. */
export function DigitCodeField({digits,length,inputRef,...props}:Omit<ComponentProps<'input'>,'ref'|'value'|'defaultValue'|'type'> & {
  digits:string;length:number;inputRef:RefObject<HTMLInputElement|null>;
}){
  const [selection,setSelection]=useState<number|null>(null);
  const invalid=digits.length>length||/[^0-9]/.test(digits);
  const active=Math.min(selection??digits.length,length-1);
  return <div className="stark-digit-code" data-invalid={invalid||undefined}>
    <div className="stark-digit-code-boxes" aria-hidden="true">
      {Array.from({length},(_,i)=><span key={i} className="stark-digit-code-box" data-current={i===active||undefined}>
        {digits[i]??''}
      </span>)}
    </div>
    <input {...props} ref={inputRef} type="text" className="stark-digit-code-input" defaultValue={digits}
      aria-invalid={invalid||undefined}
      onChange={event=>{setSelection(event.currentTarget.selectionStart);props.onChange?.(event);}}
      onSelect={event=>{setSelection(event.currentTarget.selectionStart);props.onSelect?.(event);}}/>
  </div>;
}
