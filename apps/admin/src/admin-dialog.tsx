import { Dialog, Flex, Theme } from '@radix-ui/themes';
import { useRef, type ReactNode } from 'react';

export function AdminDialog({id,title,description,onDismiss,children,light=false,restoreFocus}:{id:string;title:string;description?:string;onDismiss:()=>void;children:ReactNode;light?:boolean;restoreFocus?:()=>HTMLElement|null|undefined}){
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
      <Dialog.Title id={id+'-title'}>{title}</Dialog.Title>
      {description&&<Dialog.Description id={id+'-description'} size="2" mb="4">{description}</Dialog.Description>}
      <Flex direction="column" gap="3">{children}</Flex>
    </Dialog.Content>
  </Dialog.Root>;
  return light?<Theme appearance="light" hasBackground={false}>{content}</Theme>:content;
}
