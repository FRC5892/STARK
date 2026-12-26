import { Box, Dialog, Flex, Theme } from '@radix-ui/themes';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { AdminButton, AdminCloseButton, AdminFormActions, AdminLargeActions, AdminPrimaryButton, adminFormSectionGap } from './admin-controls.js';

// Mobile Safari can preserve the layout viewport when the keyboard opens,
// and can report stale VisualViewport dimensions during a fold/resize.
// Only constrain the stock dialog for a plausible keyboard-reduced viewport.
type VisibleViewport={height:number;top:number};
function readKeyboardViewport(dialog:HTMLDivElement|null,wasConstrained:boolean):VisibleViewport|null{
  const viewport=window.visualViewport;
  if(!viewport)return null;
  const layoutHeight=Math.max(window.innerHeight,document.documentElement.clientHeight);
  const height=Math.floor(viewport.height);
  const top=Math.floor(viewport.offsetTop);
  // A sliver cannot contain a usable dialog. Fall back to the native
  // scrollable modal instead of clipping its header to stale dimensions.
  if(!Number.isFinite(height)||!Number.isFinite(top)||height<160||layoutHeight-height<64)return null;
  const active=document.activeElement;
  const editing=!!active&&!!dialog?.contains(active)&&(
    active instanceof HTMLInputElement&&!active.readOnly&&!active.disabled&&
      ['text','search','number','email','tel','url','password'].includes(active.type)||
    active instanceof HTMLTextAreaElement&&!active.readOnly&&!active.disabled||
    active instanceof HTMLElement&&active.isContentEditable
  );
  // Preserve the bound while tapping an action/selector until the viewport
  // expands. Releasing on blur alone could move the button mid-tap.
  if(!editing&&!wasConstrained)return null;
  return {height,top:Math.max(0,Math.min(top,layoutHeight-height))};
}
function useKeyboardDialogViewport(enabled:boolean,dialog:RefObject<HTMLDivElement|null>){
  const [visible,setVisible]=useState<VisibleViewport|null>(null);
  useEffect(()=>{
    if(!enabled){setVisible(null);return;}
    let previous:VisibleViewport|null=null;
    const sync=()=>{
      const next=readKeyboardViewport(dialog.current,previous!==null);
      if(next?.height===previous?.height&&next?.top===previous?.top)return;
      previous=next;
      setVisible(next);
    };
    const viewport=window.visualViewport;
    sync();
    viewport?.addEventListener('resize',sync);
    viewport?.addEventListener('scroll',sync);
    window.addEventListener('resize',sync);
    document.addEventListener('focusin',sync);
    return ()=>{
      viewport?.removeEventListener('resize',sync);
      viewport?.removeEventListener('scroll',sync);
      window.removeEventListener('resize',sync);
      document.removeEventListener('focusin',sync);
    };
  },[enabled,dialog]);
  return enabled&&visible?{maxHeight:'calc('+visible.height+'px - var(--space-6) - var(--space-6))',marginTop:visible.top}:null;
}

// Radix's dialog overlay supplies top/bottom gutters; subtract those and
// its own content padding from the inner flex layout. The header stays
// outside the scrolling records region, without overriding library CSS.
const historyLayoutHeight=(unit:'vh'|'dvh')=>
  `max(8rem, calc(100${unit} - var(--space-6) - max(var(--space-6), 6${unit}) - var(--dialog-content-padding) - var(--dialog-content-padding)))`;

export function AdminDialog({id,title,description,onDismiss,children,light=false,restoreFocus,titleActions,closeButtonLabel,keyboardSafe=false,formLayout=false,fixedHeader=false}:{id:string;title:string;description?:string;onDismiss:()=>void;children:ReactNode;light?:boolean;restoreFocus?:()=>HTMLElement|null|undefined;titleActions?:ReactNode;closeButtonLabel?:string;keyboardSafe?:boolean;formLayout?:boolean;fixedHeader?:boolean}){
  const trigger=useRef(document.activeElement);
  const titleRef=useRef<HTMLHeadingElement>(null);
  const dialogRef=useRef<HTMLDivElement>(null);
  const viewport=useKeyboardDialogViewport(keyboardSafe,dialogRef);
  const headerGap=fixedHeader&&!description?'0':formLayout&&!description?adminFormSectionGap:'3';
  // The shared X opt-in also enables Radix's normal outside-pointer dismissal.
  // A title menu alone does not opt a guarded form into outside dismissal.
  const closeButton=closeButtonLabel?<AdminCloseButton label={closeButtonLabel} onClick={onDismiss}/>:null;
  const headerActions=titleActions&&closeButton?<Flex gap="2">{titleActions}{closeButton}</Flex>:titleActions||closeButton;
  const heading=<>
    {headerActions?<Flex align="center" justify="between" gap="2" mb={headerGap}><Dialog.Title id={id+'-title'} ref={titleRef} tabIndex={keyboardSafe?-1:undefined} mb="0">{title}</Dialog.Title>{headerActions}</Flex>:<Dialog.Title id={id+'-title'} ref={titleRef} tabIndex={keyboardSafe?-1:undefined} mb={headerGap}>{title}</Dialog.Title>}
    {description&&<Dialog.Description id={id+'-description'} size="2" mb={fixedHeader?'0':formLayout?adminFormSectionGap:'4'}>{description}</Dialog.Description>}
  </>;
  const content=<Dialog.Root open onOpenChange={open=>{if(!open)onDismiss();}}>
    <Dialog.Content ref={dialogRef} id={id} data-stark-radix maxWidth="520px" size={keyboardSafe?{initial:'2',xs:'3'}:undefined} align={keyboardSafe?'start':'center'} maxHeight={viewport?.maxHeight} style={viewport?{marginTop:viewport.marginTop}:undefined} aria-labelledby={id+'-title'}
      aria-describedby={description?id+'-description':undefined}
      onInteractOutside={closeButtonLabel?undefined:event=>event.preventDefault()}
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
      {fixedHeader?<Flex direction="column" gap="3" maxHeight={historyLayoutHeight('vh')} style={{maxHeight:historyLayoutHeight('dvh')}}>
        <Box flexShrink="0">{heading}</Box>
        <Box role="region" aria-label={title+' records'} tabIndex={0} minHeight="0" flexShrink="1" overflowY="auto">
          <AdminLargeActions><Flex direction="column" gap="3">{children}</Flex></AdminLargeActions>
        </Box>
      </Flex>:<>{heading}<AdminLargeActions><Flex direction="column" gap="3">{children}</Flex></AdminLargeActions></>}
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
