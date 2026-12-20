import { Flex, Text } from '@radix-ui/themes';
import { AdminIconButton } from './admin-controls.js';
export function RefreshIcon() {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 1 0-2.34 6.66M20 4v7h-7"/></svg>;
}

export function TabRefreshButton({disabled,onClick,updatedAt}:{disabled:boolean;onClick:()=>void;updatedAt?:number}) {
  const updated=updatedAt===undefined?undefined:new Date(updatedAt);
  const today=updated?.toDateString()===new Date().toDateString();
  return <Flex align="center" justify="end" gap="1" className="admin-list-refresh">
    {updated&&<Text size="2" color="gray" className="admin-list-updated">Last updated <time dateTime={updated.toISOString()} title={updated.toLocaleString()}>
      {!today&&<>{updated.toLocaleDateString(undefined,{month:'short',day:'numeric'})}{' '}</>}
      <span className="admin-list-clock">{updated.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'})}</span>
    </time></Text>}
    <AdminIconButton aria-label="Refresh" title="Refresh this tab" disabled={disabled} onClick={onClick}>
      <RefreshIcon />
    </AdminIconButton>
  </Flex>;
}
