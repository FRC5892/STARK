import { Flex, Table, Text } from '@radix-ui/themes';
import { useState } from 'react';
import { AdminBadge, AdminDataTable, AdminLeadingColumnHeader, AdminRowHeaderCell, AdminLoading, AdminPageSection, AdminRecordCard, AdminRecordList, AdminRetryError, AdminTableRow, AdminTableTitleRow, useWideRecords } from './admin-controls.js';
import { HistoryPagination } from './admin-audit.js';
import { useKioskScanReviewPage } from './data-provider.js';
import {countedTitle, CentralTime } from './admin-format.js';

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
  scan_time:'Scan arrived late or clock was wrong',
  meeting_day_changed:'Crossed midnight',
  state_changed:'Attendance changed before saving',
  id_retired:'Student ID no longer in use',
};
function Scanned({row}:{row:ScanReviewRow}) {
  return <CentralTime value={row.capturedAt} withDate/>;
}
function DayStatus({row}:{row:ScanReviewRow}) {
  return <AdminBadge color={row.attendedThatDay===null?'gray':row.attendedThatDay?'jade':'amber'}>{row.attendedThatDay===null?'Unknown':row.attendedThatDay?'Attended':'No attendance'}</AdminBadge>;
}
const reasonText=(row:ScanReviewRow)=>reasons[row.reason]??'Needs review';

/**
 * Read-only list of kiosk scans the server recorded as review required.
 * No session exists for these, so they never appear as missed checkouts.
 * v1 has no administrative attendance creation; this only makes them visible.
 */
export function KioskScanReviews() {
  const wide=useWideRecords();
  const [page,setPage]=useState(1);
  const list=useKioskScanReviewPage<ScanReviewRow>(page);
  const rows=list.data??[];
  const total=typeof list.meta?.total==='number'?list.meta.total:rows.length;
  const days=typeof list.meta?.windowDays==='number'?list.meta.windowDays:14;
  if(list.isPending&&!list.error)return <AdminLoading page>Loading scans…</AdminLoading>;
  if(list.error)return <AdminRetryError page onRetry={()=>void list.refetch()}>Could not load scans</AdminRetryError>;
  if(!rows.length&&page===1)return null;
  const title=countedTitle('Scans not recorded',total);
  const description=<>Last {days} days. These scans earned no hours. For today’s scans, ask the student to scan again.</>;
  return <AdminPageSection label="Scans not recorded" title={wide?undefined:title} followsSection description={wide?undefined:description}>
    {wide?<AdminDataTable caption="Scans not recorded">
      <Table.Header><AdminTableTitleRow title={title} columns={5} description={description}/><AdminTableRow>
        <AdminLeadingColumnHeader>Student</AdminLeadingColumnHeader>
        <Table.ColumnHeaderCell>Scanned</Table.ColumnHeaderCell>
        <Table.ColumnHeaderCell>Kiosk</Table.ColumnHeaderCell>
        <Table.ColumnHeaderCell>Reason</Table.ColumnHeaderCell>
        <Table.ColumnHeaderCell>Attendance that day</Table.ColumnHeaderCell>
      </AdminTableRow></Table.Header>
      <Table.Body>{rows.map(row=><AdminTableRow key={row.id} aria-label={row.studentName+' scan'}>
        <AdminRowHeaderCell><Text weight="bold">{row.studentName}</Text></AdminRowHeaderCell>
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
  </AdminPageSection>;
}
