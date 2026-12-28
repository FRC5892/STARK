import { useQuery } from '@tanstack/react-query';
import { DataList, Flex, Separator, Text } from '@radix-ui/themes';
import { useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { AdminButton, AdminLoading, AdminEmptyState, AdminError, AdminOperationItem, AdminOperationsMenu, type AdminAddAction } from './admin-controls.js';

import { AdminDialog } from './admin-dialog.js';

export const auditKeys={kiosk:['admin','kiosk-audit'],security:['admin','security-audit']} as const;
type Kind=keyof typeof auditKeys;
export type HistoryPage<T>={logs:T[];hasMore?:boolean};
type Props<T>={kind:Kind;read:(page:number,signal:AbortSignal)=>Promise<HistoryPage<T>>;renderEntry:(entry:T)=>ReactNode};

export function AuditRecordDetails({fields}:{fields:ReadonlyArray<readonly [string,ReactNode]>}){
  return <DataList.Root size="1">
    {fields.map(([label,value])=><DataList.Item key={label}>
      <DataList.Label minWidth="0">{label}</DataList.Label><DataList.Value>{value}</DataList.Value>
    </DataList.Item>)}
  </DataList.Root>;
}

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
    const message=<AdminError>{error??'Could not load '+subject+' history'}</AdminError>;
    return retry?<Flex direction="column" gap="2" align="start">{message}<AdminButton onClick={()=>void history.refetch()}>Retry</AdminButton></Flex>:message;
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

export function AdminHistoryMenu({label,title,description,disabled,children,actions,addAction,menuRef}:{
  label:string;title:string;description?:string;disabled?:boolean;children:ReactNode;actions?:ReactNode;addAction?:AdminAddAction;menuRef?:RefObject<HTMLButtonElement|null>;
}){
  const id=useId();
  const internalTrigger=useRef<HTMLButtonElement>(null);
  const trigger=menuRef??internalTrigger;
  const opening=useRef(false);
  const [open,setOpen]=useState(false);
  return <>
    <AdminOperationsMenu label={label} triggerRef={trigger} addAction={addAction} onCloseAutoFocus={event=>{
      if(opening.current){event.preventDefault();opening.current=false;}
    }}>
      {actions}
      <AdminOperationItem icon="history" disabled={disabled} onSelect={()=>{opening.current=true;setOpen(true);}}>History</AdminOperationItem>
    </AdminOperationsMenu>
    {open&&<AdminDialog id={id} title={title} description={description} fixedHeader
      closeButtonLabel="Close"
      onDismiss={()=>setOpen(false)} restoreFocus={()=>trigger.current}>
      {children}
    </AdminDialog>}
  </>;
}

export function AdminAudit<T extends {id:string}>(props:Props<T>&{addAction?:AdminAddAction;menuRef?:RefObject<HTMLButtonElement|null>}){
  const kiosk=props.kind==='kiosk';
  return <AdminHistoryMenu addAction={props.addAction} menuRef={props.menuRef} label={kiosk?'Kiosk actions menu':'User actions menu'} title={kiosk?'Kiosk history':'User history'}>
    <AuditEntries {...props}/>
  </AdminHistoryMenu>;
}
