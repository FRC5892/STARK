import { Dialog, Flex, Theme } from '@radix-ui/themes';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AdminButton, AdminFormActions, AdminLargeActions, AdminPrimaryButton, adminFormSectionGap } from './admin-controls.js';

// Mobile Safari keeps its layout viewport when the keyboard opens. Use the
// visible viewport to bound the stock dialog's scrollable content.
function readVisibleViewport(){
  return {height:Math.floor(window.visualViewport?.height??window.innerHeight),
    top:Math.max(0,Math.floor(window.visualViewport?.offsetTop??0))};
}
function useKeyboardDialogViewport(enabled:boolean){
  const [visible,setVisible]=useState(readVisibleViewport);
  useEffect(()=>{
    if(!enabled)return;
    const resize=()=>{
      const next=readVisibleViewport();
      setVisible(current=>current.height===next.height&&current.top===next.top?current:next);
    };
    const viewport=window.visualViewport;
    resize();
    viewport?.addEventListener('resize',resize);
    viewport?.addEventListener('scroll',resize);
    window.addEventListener('resize',resize);
    return ()=>{
      viewport?.removeEventListener('resize',resize);
      viewport?.removeEventListener('scroll',resize);
      window.removeEventListener('resize',resize);
    };
  },[enabled]);
  return enabled?{maxHeight:'calc('+visible.height+'px - var(--space-6) - var(--space-6))',marginTop:visible.top}:null;
}

export function AdminDialog({id,title,description,onDismiss,children,light=false,restoreFocus,titleActions,keyboardSafe=false,formLayout=false}:{id:string;title:string;description?:string;onDismiss:()=>void;children:ReactNode;light?:boolean;restoreFocus?:()=>HTMLElement|null|undefined;titleActions?:ReactNode;keyboardSafe?:boolean;formLayout?:boolean}){
  const trigger=useRef(document.activeElement);
  const titleRef=useRef<HTMLHeadingElement>(null);
  const viewport=useKeyboardDialogViewport(keyboardSafe);
  const headerGap=formLayout&&!description?adminFormSectionGap:'3';
  const content=<Dialog.Root open onOpenChange={open=>{if(!open)onDismiss();}}>
    <Dialog.Content id={id} data-stark-radix maxWidth="520px" size={keyboardSafe?{initial:'2',xs:'3'}:undefined} align={keyboardSafe?'start':'center'} maxHeight={viewport?.maxHeight} style={viewport?{marginTop:viewport.marginTop}:undefined} aria-labelledby={id+'-title'}
      aria-describedby={description?id+'-description':undefined}
      onInteractOutside={event=>event.preventDefault()}
      onOpenAutoFocus={keyboardSafe?event=>{
        // Focus a non-editable title so the keyboard only opens when requested.
        event.preventDefault();
        titleRef.current?.focus({preventScroll:true});
      }:undefined}
      onCloseAutoFocus={event=>{
        event.preventDefault();
        const previous=restoreFocus?.()??trigger.current;
        if(previous instanceof HTMLElement&&previous.isConnected)previous.focus({preventScroll:true});
      }}>
      {titleActions?<Flex align="center" justify="between" gap="2" mb={headerGap}><Dialog.Title id={id+'-title'} ref={titleRef} tabIndex={keyboardSafe?-1:undefined} mb="0">{title}</Dialog.Title>{titleActions}</Flex>:<Dialog.Title id={id+'-title'} ref={titleRef} tabIndex={keyboardSafe?-1:undefined} mb={headerGap}>{title}</Dialog.Title>}
      {description&&<Dialog.Description id={id+'-description'} size="2" mb={formLayout?adminFormSectionGap:'4'}>{description}</Dialog.Description>}
      <AdminLargeActions><Flex direction="column" gap="3">{children}</Flex></AdminLargeActions>
    </Dialog.Content>
  </Dialog.Root>;
  return light?<Theme appearance="light" hasBackground={false}>{content}</Theme>:content;
}

export type AdminConfirmation={title:string;description:string;action:string;danger?:boolean;onConfirm:()=>void};

// Keep the initiating control focused after Cancel and close the confirmation
// before starting the existing mutation, so failures remain in the parent form.
export function useAdminConfirmation(){
  const [confirmation,setConfirmation]=useState<AdminConfirmation|null>(null);
  return {confirmation,requestConfirmation:setConfirmation,clearConfirmation:()=>setConfirmation(null)};
}

export function AdminConfirmationDialog({id,confirmation,onDismiss,busy=false}:{id:string;confirmation:AdminConfirmation;onDismiss:()=>void;busy?:boolean}){
  const confirm=()=>{if(!busy){onDismiss();confirmation.onConfirm();}};
  return <AdminDialog id={id} title={confirmation.title} description={confirmation.description} onDismiss={onDismiss}>
    <AdminFormActions>
      <AdminButton onClick={onDismiss}>Cancel</AdminButton>
      {confirmation.danger?<AdminButton color="red" variant="solid" disabled={busy} onClick={confirm}>{confirmation.action}</AdminButton>:
        <AdminPrimaryButton disabled={busy} onClick={confirm}>{confirmation.action}</AdminPrimaryButton>}
    </AdminFormActions>
  </AdminDialog>;
}
