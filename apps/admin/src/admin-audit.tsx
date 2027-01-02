import { useQuery } from '@tanstack/react-query';
import { Flex, Separator, Text } from '@radix-ui/themes';
import { useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { AdminButton, AdminIconButton, AdminHistoryIcon, useTabActionSize, AdminLoading, AdminEmptyState, AdminError, AdminOperationItem, AdminOperationsMenu, AdminRetryError } from './admin-controls.js';
import { AdminDialog } from './admin-dialog.js';

export const auditKeys={kiosk:['admin','kiosk-audit'],security:['admin','security-audit']} as const;
type Kind=keyof typeof auditKeys;
export type HistoryPage<T>={logs:T[];hasMore?:boolean};
type Props<T>={kind:Kind;read:(page:number,signal:AbortSignal)=>Promise<HistoryPage<T>>;renderEntry:(entry:T)=>ReactNode};

export function HistoryPagination({page,busy,hasNext,onPage}:{
  page:number;busy:boolean;hasNext?:boolean;onPage:(page:number)=>void;
}) {
  if(page===1&&!hasNext)return null;
  return <Flex justify="between" align="center" gap="2" wrap="wrap" mt="3">
    <AdminButton disabled={page===1||busy} onClick={()=>onPage(page-1)}>Previous</AdminButton>
    <Text size="2" wrap="nowrap" aria-live="polite">Page {page}</Text>
    <AdminButton disabled={!hasNext||busy} onClick={()=>onPage(page+1)}>Next</AdminButton>
  </Flex>;
}

// Histories load only while open, with bounded pages and no cached private
// data after close. Transfer history retains its existing focus refresh.
export function useAdminHistoryPage<T>(key:readonly unknown[],read:(page:number,signal:AbortSignal)=>Promise<HistoryPage<T>>,refreshOnFocus=false) {
  const [page,setPage]=useState(1);
  const history=useQuery({
    queryKey:[...key,page],queryFn:({signal})=>read(page,signal),
    retry:false,gcTime:0,refetchOnWindowFocus:refreshOnFocus,refetchOnReconnect:refreshOnFocus,
  });
  return {history,page,setPage};
}

export function AdminHistoryContent<T>({history,subject,empty,children,loading,refreshLoading=false,retry=true,error}:{
  history:ReturnType<typeof useAdminHistoryPage<T>>['history'];subject:string;empty?:string;
  children:(entries:T[])=>ReactNode;loading?:string;refreshLoading?:boolean;retry?:boolean;error?:string;
}) {
  if(history.isPending||(refreshLoading&&history.isFetching))return <AdminLoading>{loading??'Loading '+subject+' history…'}</AdminLoading>;
  if(history.isError){
    const message=error??'Could not load '+subject+' history';
    return retry?<AdminRetryError onRetry={()=>void history.refetch()}>{message}</AdminRetryError>:<AdminError>{message}</AdminError>;
  }
  return history.data.logs.length?children(history.data.logs):<AdminEmptyState>{empty??'No '+subject+' history yet'}</AdminEmptyState>;
}

export function AdminHistoryList<T extends {id:string}>({entries,label,renderEntry,native=false,separate=true}:{
  entries:T[];label:string;renderEntry:(entry:T)=>ReactNode;native?:boolean;separate?:boolean;
}) {
  if(native)return <Flex asChild direction="column" gap="3"><ul className="admin-history-list" aria-label={label}>
    {entries.map((entry,index)=>separate?<Flex asChild key={entry.id} direction="column" gap="3"><li>
      {index>0&&<Separator size="4"/>}{renderEntry(entry)}
    </li></Flex>:<li key={entry.id}>{renderEntry(entry)}</li>)}
  </ul></Flex>;
  return <Flex direction="column" gap="3" role="list" aria-label={label}>
    {entries.map((entry,index)=><Flex key={entry.id} direction="column" gap="3" role="listitem">
      {separate&&index>0&&<Separator size="4"/>}{renderEntry(entry)}
    </Flex>)}
  </Flex>;
}

function AuditEntries<T extends {id:string}>({kind,read,renderEntry}:Props<T>){
  const {history:audit,page,setPage}=useAdminHistoryPage(auditKeys[kind],read);
  const title=kind==='kiosk'?'Kiosk history':'User history';
  const subject=kind==='kiosk'?'kiosk':'user';
  return <Flex asChild direction="column" gap="3"><section aria-label={title+' entries'}>
    <AdminHistoryContent history={audit} subject={subject} refreshLoading>
      {entries=><AdminHistoryList entries={entries} label={title} native renderEntry={renderEntry}/>}
    </AdminHistoryContent>
    <HistoryPagination page={page} busy={audit.isFetching} hasNext={audit.data?.hasMore} onPage={setPage}/>
  </section></Flex>;
}

export function AdminHistoryMenu({label,title,description,disabled,children,actions,menuRef,direct=false}:{
  label:string;title:string;description?:string;disabled?:boolean;children:ReactNode;actions?:ReactNode;menuRef?:RefObject<HTMLButtonElement|null>;direct?:boolean;
}){
  const id=useId();
  const size=useTabActionSize();
  const internalTrigger=useRef<HTMLButtonElement>(null);
  const trigger=menuRef??internalTrigger;
  const opening=useRef(false);
  const [open,setOpen]=useState(false);
  return <>
    {direct?<AdminIconButton ref={trigger} aria-label={title} title={title} size={size} disabled={disabled}
      aria-haspopup="dialog" aria-expanded={open} onClick={()=>setOpen(true)}><AdminHistoryIcon/></AdminIconButton>:<AdminOperationsMenu label={label} triggerRef={trigger} onCloseAutoFocus={event=>{
      if(opening.current){event.preventDefault();opening.current=false;}
    }}>
      {actions}
      <AdminOperationItem icon="history" disabled={disabled} onSelect={()=>{opening.current=true;setOpen(true);}}>History</AdminOperationItem>
    </AdminOperationsMenu>}
    {open&&<AdminDialog id={id} title={title} description={description} fixedHeader
      closeButtonLabel="Close"
      onDismiss={()=>setOpen(false)} restoreFocus={()=>trigger.current}>
      {children}
    </AdminDialog>}
  </>;
}

export function AdminAudit<T extends {id:string}>(props:Props<T>){
  const kiosk=props.kind==='kiosk';
  const title=kiosk?'Kiosk history':'User history';
  return <AdminHistoryMenu direct label={title} title={title}>
    <AuditEntries {...props}/>
  </AdminHistoryMenu>;
}
