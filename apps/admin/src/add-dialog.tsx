import { useLayoutEffect, useRef, type ReactNode } from 'react';

export function AddDialog({id,labelledBy,onDismiss,children}:{id:string;labelledBy:string;onDismiss:()=>void;children:ReactNode}) {
  const ref=useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{
    const dialog=ref.current;
    if(!dialog)return;
    const trigger=document.querySelector<HTMLButtonElement>(`button[aria-controls="${id}"]`)??document.activeElement;
    dialog.showModal();
    return ()=>{
      dialog.close();
      if(trigger instanceof HTMLElement && trigger.isConnected)trigger.focus({preventScroll:true});
    };
  },[id]);
  return <dialog ref={ref} id={id} className="stark-panel admin-add-dialog" aria-labelledby={labelledBy}
    onCancel={event=>{event.preventDefault();onDismiss();}}>
    {children}
  </dialog>;
}
