import { Badge, Flex, Heading, Table, Text } from '@radix-ui/themes';
import { useState } from 'react';
import { AdminButton, AdminDataTable, AdminError, AdminLoading, AdminPageText, AdminRecordCard, AdminRecordList, AdminTableRow } from './admin-controls.js';
import { HistoryPagination } from './admin-audit.js';
import { useKioskScanReviewPage } from './data-provider.js';
import { useMediaQuery } from './use-media-query.js';

type ScanReason='activation_closed'|'scan_time'|'meeting_day_changed'|'state_changed'|'id_retired';
type ScanReviewRow={
  id:string;
  studentName:string;
  kiosk:string;
  reason:ScanReason;
  capturedAt:string;
  receivedAt:string;
  attendedThatDay:boolean|null;
};
const reasons:Record<ScanReason,string>={
  activation_closed:'Kiosk turned off',
  scan_time:'Arrived late or clock wrong',
  meeting_day_changed:'Crossed midnight',
  state_changed:'Changed while sending',
  id_retired:'Student ID no longer assigned',
};
const scannedFormat=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZone:'America/Chicago'});

function Scanned({row}:{row:ScanReviewRow}) {
  return <time dateTime={row.capturedAt}>{scannedFormat.format(new Date(row.capturedAt))}</time>;
}
function DayStatus({row}:{row:ScanReviewRow}) {
  return <Badge color={row.attendedThatDay===null?'gray':row.attendedThatDay?'jade':'amber'} radius="full">{row.attendedThatDay===null?'Unknown':row.attendedThatDay?'Attended':'No attendance'}</Badge>;
}
const reasonText=(row:ScanReviewRow)=>reasons[row.reason]??'Needs review';

/**
 * Read-only list of kiosk scans the server recorded as review required.
 * No session exists for these, so they never appear as missed checkouts.
 * v1 has no administrative attendance creation; this only makes them visible.
 */
export function KioskScanReviews() {
  const wide=useMediaQuery('(min-width: 900px)');
  const [page,setPage]=useState(1);
  const list=useKioskScanReviewPage<ScanReviewRow>(page);
  const rows=list.data??[];
  const total=typeof list.meta?.total==='number'?list.meta.total:rows.length;
  const days=typeof list.meta?.windowDays==='number'?list.meta.windowDays:14;
  if(list.isPending&&!list.error)return <AdminLoading page>Loading scans…</AdminLoading>;
  if(list.error)return <Flex direction="column" gap="2" align="start">
    <AdminError page>Could not load scans</AdminError>
    <AdminButton size="2" onClick={()=>void list.refetch()}>Retry</AdminButton>
  </Flex>;
  if(!rows.length&&page===1)return null;
  return <Flex asChild direction="column" gap="3"><section aria-label="Scans not recorded">
    <Heading as="h3" size="3" className="admin-page-copy">Scans not recorded · {total}</Heading>
    <AdminPageText color="gray" size="2">Last {days} days. No hours. Ask the student to scan again</AdminPageText>
    {wide?<AdminDataTable caption="Scans not recorded">
      <Table.Header><Table.Row>
        <Table.ColumnHeaderCell>Student</Table.ColumnHeaderCell>
        <Table.ColumnHeaderCell>Scanned</Table.ColumnHeaderCell>
        <Table.ColumnHeaderCell>Kiosk</Table.ColumnHeaderCell>
        <Table.ColumnHeaderCell>Reason</Table.ColumnHeaderCell>
        <Table.ColumnHeaderCell>That day</Table.ColumnHeaderCell>
      </Table.Row></Table.Header>
      <Table.Body>{rows.map(row=><AdminTableRow key={row.id} aria-label={row.studentName+' scan'}>
        <Table.RowHeaderCell><Text weight="bold">{row.studentName}</Text></Table.RowHeaderCell>
        <Table.Cell><Text wrap="nowrap"><Scanned row={row}/></Text></Table.Cell>
        <Table.Cell>{row.kiosk}</Table.Cell>
        <Table.Cell>{reasonText(row)}</Table.Cell>
        <Table.Cell><DayStatus row={row}/></Table.Cell>
      </AdminTableRow>)}</Table.Body>
    </AdminDataTable>:<AdminRecordList label="Scans not recorded">
      {rows.map(row=><AdminRecordCard key={row.id} aria-label={row.studentName+' scan'}>
        <Flex direction="column" gap="2">
          <Text weight="bold">{row.studentName}</Text>
          <Text size="2"><Scanned row={row}/> · {row.kiosk}</Text>
          <Text size="2" color="gray">{reasonText(row)}</Text>
          <Flex><DayStatus row={row}/></Flex>
        </Flex>
      </AdminRecordCard>)}
    </AdminRecordList>}
    <HistoryPagination page={page} busy={list.isFetching} hasNext={list.pageInfo?.hasNextPage} onPage={setPage}/>
  </section></Flex>;
}
