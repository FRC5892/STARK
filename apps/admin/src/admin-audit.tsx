import { useQuery } from '@tanstack/react-query';
import { Button, DataList, Flex, Separator, Text } from '@radix-ui/themes';
import { useId, useRef, useState, type ReactNode } from 'react';
import { AdminButton, AdminEmptyState, AdminError, AdminFormActions, AdminOperationItem, AdminOperationsMenu } from './admin-controls.js';

import { AdminDialog } from './admin-dialog.js';

export const auditKeys={kiosk:['admin','kiosk-audit'],security:['admin','security-audit']} as const;
type Kind=keyof typeof auditKeys;
export type HistoryPage<T>={logs:T[];hasMore?:boolean};
type Props<T>={kind:Kind;read:(page:number,signal:AbortSignal)=>Promise<HistoryPage<T>>;listClassName:string;renderEntry:(entry:T)=>ReactNode};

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
  return <Flex justify="between" align="center" gap="2">
    <AdminButton disabled={page===1||busy} onClick={()=>onPage(page-1)}>Previous</AdminButton>
    <Text size="2" aria-live="polite">Page {page}</Text>
    <AdminButton disabled={!hasNext||busy} onClick={()=>onPage(page+1)}>Next</AdminButton>
  </Flex>;
}

function AuditEntries<T extends {id:string}>({kind,read,listClassName,renderEntry}:Props<T>){
  const [page,setPage]=useState(1);
  const audit=useQuery({
    queryKey:[...auditKeys[kind],page],
    queryFn:({signal})=>read(page,signal),
    retry:false,
    gcTime:0,
    refetchOnWindowFocus:false,
    refetchOnReconnect:false,
  });
  const title=kind==='kiosk'?'Kiosk history':'User history';
  return <Flex asChild direction="column" gap="3"><section aria-label={'Recent '+kind+' activity'}>
    {audit.isFetching||audit.isPending?<Text role="status" color="gray" size="2">Loading {kind} activity…</Text>:
      audit.isError?<Flex direction="column" gap="2" align="start">
        <AdminError>Could not load {kind} activity</AdminError>
        <Button type="button" size="2" variant="soft" color="gray" onClick={()=>void audit.refetch()}>Retry</Button>
      </Flex>:
      !audit.data.logs.length?<AdminEmptyState>{kind==='kiosk'?'No kiosk activity yet':'No account activity yet'}</AdminEmptyState>:
      <Flex asChild direction="column" gap="3"><ul className={listClassName} aria-label={title}>
        {audit.data.logs.map((entry,index)=><Flex asChild key={entry.id} direction="column" gap="3"><li>
          {index>0&&<Separator size="4"/>}
          {renderEntry(entry)}
        </li></Flex>)}
      </ul></Flex>}
    <HistoryPagination page={page} busy={audit.isFetching} hasNext={audit.data?.hasMore} onPage={setPage}/>
  </section></Flex>;
}

export function AdminHistoryMenu({label,title,description,disabled,children,actions}:{
  label:string;title:string;description?:string;disabled?:boolean;children:ReactNode;actions?:ReactNode;
}){
  const id=useId();
  const trigger=useRef<HTMLButtonElement>(null);
  const opening=useRef(false);
  const [open,setOpen]=useState(false);
  return <>
    <AdminOperationsMenu label={label} triggerRef={trigger} onCloseAutoFocus={event=>{
      if(opening.current){event.preventDefault();opening.current=false;}
    }}>
      {actions}
      <AdminOperationItem icon="history" disabled={disabled} onSelect={()=>{opening.current=true;setOpen(true);}}>History</AdminOperationItem>
    </AdminOperationsMenu>
    {open&&<AdminDialog id={id} title={title} description={description} onDismiss={()=>setOpen(false)} restoreFocus={()=>trigger.current}>
      {children}
      <AdminFormActions><Button type="button" variant="soft" color="gray" onClick={()=>setOpen(false)}>Close</Button></AdminFormActions>
    </AdminDialog>}
  </>;
}

export function AdminAudit<T extends {id:string}>(props:Props<T>){
  const kiosk=props.kind==='kiosk';
  return <AdminHistoryMenu label={kiosk?'Kiosk actions menu':'User actions menu'} title={kiosk?'Kiosk history':'User history'}>
    <AuditEntries {...props}/>
  </AdminHistoryMenu>;
}
