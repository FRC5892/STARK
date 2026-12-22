import * as Collapsible from '@radix-ui/react-collapsible';
import { useQuery } from '@tanstack/react-query';
import { Button, Card, DataList, Flex, Separator, Text } from '@radix-ui/themes';
import { useState, type ReactNode } from 'react';
import { AdminEmptyState, AdminError } from './admin-controls.js';

export const auditKeys={kiosk:['admin','kiosk-audit'],security:['admin','security-audit']} as const;
type Kind=keyof typeof auditKeys;
type Props<T>={kind:Kind;read:(signal:AbortSignal)=>Promise<T[]>;listClassName:string;renderEntry:(entry:T)=>ReactNode};

export function AuditRecordDetails({fields}:{fields:ReadonlyArray<readonly [string,ReactNode]>}){
  return <DataList.Root size="1">
    {fields.map(([label,value])=><DataList.Item key={label}>
      <DataList.Label minWidth="0">{label}</DataList.Label><DataList.Value>{value}</DataList.Value>
    </DataList.Item>)}
  </DataList.Root>;
}

function AuditEntries<T extends {id:string}>({kind,read,listClassName,renderEntry}:Props<T>){
  const audit=useQuery({
    queryKey:auditKeys[kind],
    queryFn:({signal})=>read(signal),
    retry:false,
    gcTime:0,
    refetchOnWindowFocus:false,
    refetchOnReconnect:false,
  });
  const title=kind==='kiosk'?'Kiosk audit':'Security audit';
  return <Flex asChild direction="column" gap="3"><section aria-label={'Recent '+kind+' activity'}>
    <Separator size="4"/>
    {audit.isFetching||audit.isPending?<Text role="status" color="gray" size="2">Loading {kind} activity…</Text>:
      audit.isError?<Flex direction="column" gap="2" align="start">
        <AdminError>Could not load {kind} activity</AdminError>
        <Button type="button" size="2" variant="soft" color="gray" onClick={()=>void audit.refetch()}>Retry</Button>
      </Flex>:
      !audit.data.length?<AdminEmptyState>{kind==='kiosk'?'No kiosk activity yet':'No account activity yet'}</AdminEmptyState>:
      <Flex asChild direction="column" gap="3"><ul className={listClassName} aria-label={title}>
        {audit.data.map((entry,index)=><Flex asChild key={entry.id} direction="column" gap="3"><li>
          {index>0&&<Separator size="4"/>}
          {renderEntry(entry)}
        </li></Flex>)}
      </ul></Flex>}
  </section></Flex>;
}

export function AdminAuditDisclosure({title,children}:{title:string;children:ReactNode}){
  const [open,setOpen]=useState(false);
  return <Collapsible.Root open={open} onOpenChange={setOpen}>
    <Card size="2" variant="surface">
      <Flex direction="column" gap="3">
        <Collapsible.Trigger asChild>
          <Button type="button" size="2" variant="ghost" color="gray">
            <Flex asChild width="100%" align="center" justify="between" gap="3"><span>
              <Text weight="medium">{title}</Text>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                <path d={open?'m4 10 4-4 4 4':'m4 6 4 4 4-4'}/>
              </svg>
            </span></Flex>
          </Button>
        </Collapsible.Trigger>
        <Collapsible.Content>{open&&children}</Collapsible.Content>
      </Flex>
    </Card>
  </Collapsible.Root>;
}

export function AdminAudit<T extends {id:string}>(props:Props<T>){
  return <AdminAuditDisclosure title={props.kind==='kiosk'?'Kiosk audit':'Security audit'}>
    <AuditEntries {...props}/>
  </AdminAuditDisclosure>;
}
