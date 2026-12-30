import { useLayoutEffect,useRef,type ReactNode } from 'react';

/** Lightweight full-screen modal for native kiosk surfaces. The dialog top
 * layer makes the page behind it inert without loading a component library. */
export function NativeFullScreenDialog({titleId,onCancel,children}:{titleId:string;onCancel:()=>void;children:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{
    const dialog=ref.current;
    if(!dialog)return;
    const previous=document.activeElement instanceof HTMLElement?document.activeElement:null;
    const viewport=window.visualViewport;
    const size=()=>{
      if(!viewport)return;
      dialog.style.setProperty('--stark-dialog-viewport-height',viewport.height+'px');
      dialog.style.setProperty('--stark-dialog-viewport-top',viewport.offsetTop+'px');
    };
    viewport?.addEventListener('resize',size);viewport?.addEventListener('scroll',size);size();
    const stopSize=()=>{viewport?.removeEventListener('resize',size);viewport?.removeEventListener('scroll',size);};

    if(typeof dialog.showModal==='function'){
      dialog.showModal();
      return()=>{stopSize();if(dialog.open)dialog.close();if(previous?.isConnected)previous.focus();};
    }
    // Older kiosk browsers still get a full-window overlay and focus trap.
    dialog.setAttribute('open','');
    const focusables=()=>Array.from(dialog.querySelectorAll<HTMLElement>('input:not(:disabled),button:not(:disabled),[tabindex="0"]'));
    const focus=()=>focusables()[0]?.focus();
    const contain=(event:FocusEvent)=>{if(event.target instanceof Node&&!dialog.contains(event.target))focus();};
    const tab=(event:KeyboardEvent)=>{
      if(event.key!=='Tab')return;
      const items=focusables(),first=items[0],last=items[items.length-1];
      if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
      if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
    };
    document.addEventListener('focusin',contain);dialog.addEventListener('keydown',tab);focus();
    return()=>{stopSize();document.removeEventListener('focusin',contain);dialog.removeEventListener('keydown',tab);
      dialog.removeAttribute('open');if(previous?.isConnected)previous.focus();};
  },[]);
  return <dialog ref={ref} className="stark-native-fullscreen-dialog" aria-modal="true" aria-labelledby={titleId}
    onCancel={event=>{event.preventDefault();onCancel();}}>
    <div className="stark-native-dialog-content">{children}</div>
  </dialog>;
}
