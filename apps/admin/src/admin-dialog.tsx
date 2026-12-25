import { Dialog, Flex, Theme } from '@radix-ui/themes';
import { useRef, useState, type ReactNode } from 'react';
import { AdminButton, AdminFormActions, AdminPrimaryButton } from './admin-controls.js';

export function AdminDialog({id,title,description,onDismiss,children,light=false,restoreFocus,titleActions}:{id:string;title:string;description?:string;onDismiss:()=>void;children:ReactNode;light?:boolean;restoreFocus?:()=>HTMLElement|null|undefined;titleActions?:ReactNode}){
  const trigger=useRef(document.activeElement);
  const content=<Dialog.Root open onOpenChange={open=>{if(!open)onDismiss();}}>
    <Dialog.Content id={id} data-stark-radix maxWidth="520px" aria-labelledby={id+'-title'}
      aria-describedby={description?id+'-description':undefined}
      onInteractOutside={event=>event.preventDefault()}
      onCloseAutoFocus={event=>{
        event.preventDefault();
        const previous=restoreFocus?.()??trigger.current;
        if(previous instanceof HTMLElement&&previous.isConnected)previous.focus({preventScroll:true});
      }}>
      {titleActions?<Flex align="center" justify="between" gap="2"><Dialog.Title id={id+'-title'} mb="0">{title}</Dialog.Title>{titleActions}</Flex>:<Dialog.Title id={id+'-title'}>{title}</Dialog.Title>}
      {description&&<Dialog.Description id={id+'-description'} size="2" mb="4">{description}</Dialog.Description>}
      <Flex direction="column" gap="3">{children}</Flex>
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
