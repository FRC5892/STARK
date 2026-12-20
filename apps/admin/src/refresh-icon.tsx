import { useId, type ReactNode } from 'react';
import { Flex, Text } from '@radix-ui/themes';
import { AdminButton, useTabActionSize } from './admin-controls.js';
export function RefreshIcon({size=20}:{size?:number}={}) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 1 0-2.34 6.66M20 4v7h-7"/></svg>;
}

function TabRefreshButton({disabled,onClick,updatedAt}:{disabled:boolean;onClick:()=>void;updatedAt?:number}) {
  const stampId=useId();
  const size=useTabActionSize();
  const updated=updatedAt===undefined?undefined:new Date(updatedAt);
  const today=updated?.toDateString()===new Date().toDateString();
  return <Flex flexGrow="1" justify="end"><AdminButton size={size} aria-label="Refresh" aria-describedby={updated?stampId:undefined}
    title="Refresh this tab" disabled={disabled} onClick={onClick}>
    {updated&&<Flex asChild direction={{initial:'column',xs:'row'}} align="center" gap={{initial:'0',xs:'1'}}>
      <span id={stampId}>
        <Text size="1" wrap="nowrap">Last updated</Text>
        <Text asChild size="1" wrap="nowrap"><time dateTime={updated.toISOString()} title={updated.toLocaleString()}>
          {!today&&<>{updated.toLocaleDateString(undefined,{month:'short',day:'numeric'})}{' '}</>}
          <span>{updated.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'})}</span>
        </time></Text>
      </span>
    </Flex>}
    <RefreshIcon size={16} />
  </AdminButton></Flex>;
}

export function TabActions({label,children,...refresh}:Parameters<typeof TabRefreshButton>[0]&{label:string;children?:ReactNode}) {
  return <Flex role="group" aria-label={label} align="center" justify="between" gap="2" wrap="wrap">
    {children}
    <TabRefreshButton {...refresh}/>
  </Flex>;
}
