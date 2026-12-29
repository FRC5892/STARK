import { type ReportRange, defaultRange, validDate, validStoredRange, ReportDateField } from './admin-date.js';
import { RelativeValueBar } from '../../../packages/shared/ui/relative-value-bar.js';
import { AttendanceHistoryButton } from './attendance-history.js';
import { useAdminFilter } from './admin-filters.js';
import { DataList, Flex, Grid, Table, Text } from '@radix-ui/themes';
import { useState, type FormEvent } from 'react';
import { AdminPageText, AdminEmptyState, AdminLoading, AdminPrimaryButton, AdminButton, AdminError, AdminTableRow, adminFilterLayoutProps, AdminDataTable, AdminRecordList, AdminRecordCard } from './admin-controls.js';
import { useAttendanceReportPage } from './data-provider.js';
import { useMediaQuery } from './use-media-query.js';
import { isReportSort,type ReportSort } from '@stark/shared';
import { HoursFilterMenu,HoursFilterBadges,defaultHoursBounds,validHoursBounds,validHoursSearch,hasHoursFilters,type HoursFilters } from './hours-report-filters.js';

type ReportRow={
  id:string;studentName:string;completedMs:number;approvedMs:number;pendingCount:number;
  totalMs:number;meetingCount:number;sessionCount:number;lastAttendedDay:string|null;
};
const dayDisplay=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'short',day:'numeric',year:'numeric'});
const hours=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const formatHours=(ms:number)=>hours.format(ms/3_600_000);
const displayDay=(iso:string)=>dayDisplay.format(new Date(iso+'T00:00:00Z'));

function Participation({row}:{row:ReportRow}) {
  return <>{row.meetingCount} {row.meetingCount===1?'meeting':'meetings'} · {row.sessionCount} {row.sessionCount===1?'session':'sessions'}</>;
}

// Use the Central calendar day supplied by the report, never a device-local
// date conversion. Older cached API responses may not yet include this field.
const lastAttendedLabel=(row:ReportRow)=>validDate(row.lastAttendedDay)?displayDay(row.lastAttendedDay):'No attendance for these dates';

function ReportsTable({rows,showLastAttended,range,maxTotalMs}:{rows:ReportRow[];showLastAttended:boolean;range:ReportRange;maxTotalMs:number|null}) {
  return <AdminDataTable caption="Attendance totals by student">
    <Table.Header><Table.Row>
      <Table.ColumnHeaderCell>Student</Table.ColumnHeaderCell>
      <Table.ColumnHeaderCell justify="end"><Text wrap="nowrap">Hours</Text></Table.ColumnHeaderCell>
      <Table.ColumnHeaderCell justify="end"><Text wrap="nowrap">Approved</Text></Table.ColumnHeaderCell>
      <Table.ColumnHeaderCell justify="end">
        <Flex direction="column" align="end" gap="1">
          <Text wrap="nowrap">Total</Text>
          {maxTotalMs!==null&&<Text color="gray" size="1" weight="regular" wrap="nowrap">Max: {formatHours(maxTotalMs)} h</Text>}
        </Flex>
      </Table.ColumnHeaderCell>
      <Table.ColumnHeaderCell justify="end"><Text wrap="nowrap">Missed checkouts</Text></Table.ColumnHeaderCell>
      <Table.ColumnHeaderCell>Participation</Table.ColumnHeaderCell>
      <Table.ColumnHeaderCell>Actions</Table.ColumnHeaderCell>
    </Table.Row></Table.Header>
    <Table.Body>{rows.map(row=><AdminTableRow key={row.id}>
      <Table.RowHeaderCell>{showLastAttended?<Flex direction="column" gap="1">
        <Text weight="bold">{row.studentName}</Text>
        <Text color="gray" size="2">{validDate(row.lastAttendedDay)?'Last attended: '+lastAttendedLabel(row):lastAttendedLabel(row)}</Text>
      </Flex>:<Text weight="bold">{row.studentName}</Text>}</Table.RowHeaderCell>
      <Table.Cell justify="end"><Text wrap="nowrap">{formatHours(row.completedMs)}</Text></Table.Cell>
      <Table.Cell justify="end"><Text wrap="nowrap">{formatHours(row.approvedMs)}</Text></Table.Cell>
      <Table.Cell justify="end">{maxTotalMs!==null?<Grid columns="auto 1fr" align="center" gap="3">
        <RelativeValueBar value={row.totalMs} max={maxTotalMs}/>
        <Text align="right" weight="bold" wrap="nowrap">{formatHours(row.totalMs)}</Text>
      </Grid>:<Text weight="bold" wrap="nowrap">{formatHours(row.totalMs)}</Text>}</Table.Cell>
      <Table.Cell justify="end">{row.pendingCount}</Table.Cell>
      <Table.Cell><Participation row={row}/></Table.Cell>
      <Table.Cell justify="end"><AttendanceHistoryButton studentId={row.id} studentName={row.studentName} range={range}/></Table.Cell>
    </AdminTableRow>)}</Table.Body>
  </AdminDataTable>;
}

function ReportCards({rows,showLastAttended,range}:{rows:ReportRow[];showLastAttended:boolean;range:ReportRange}) {
  return <AdminRecordList label="Attendance totals by student">
    {rows.map(row=><AdminRecordCard key={row.id} aria-label={row.studentName}>
      <Flex direction="column" gap="3">
        <Flex align="baseline" justify="between" gap="2" wrap="wrap">
          <Text weight="bold">{row.studentName}</Text>
          <Text weight="bold" wrap="nowrap">{formatHours(row.totalMs)} hours</Text>
        </Flex>
        <DataList.Root size="1" orientation="horizontal">
          <DataList.Item><DataList.Label>Hours</DataList.Label><DataList.Value>{formatHours(row.completedMs)}</DataList.Value></DataList.Item>
          <DataList.Item><DataList.Label>Approved</DataList.Label><DataList.Value>{formatHours(row.approvedMs)}</DataList.Value></DataList.Item>
          <DataList.Item><DataList.Label>Missed checkouts</DataList.Label><DataList.Value>{row.pendingCount}</DataList.Value></DataList.Item>
          <DataList.Item><DataList.Label>Participation</DataList.Label><DataList.Value><Participation row={row}/></DataList.Value></DataList.Item>
          {showLastAttended&&<DataList.Item><DataList.Label>Last attended</DataList.Label><DataList.Value>{lastAttendedLabel(row)}</DataList.Value></DataList.Item>}
        </DataList.Root>
        <Flex justify="end"><AttendanceHistoryButton studentId={row.id} studentName={row.studentName} range={range}/></Flex>
      </Flex>
    </AdminRecordCard>)}
  </AdminRecordList>;
}

export function AttendanceReports({accountId}:{accountId:string}) {
  const wide=useMediaQuery('(min-width: 900px)');
  const roomForBars=useMediaQuery('(min-width: 1100px)');
  const [range,setRange]=useAdminFilter(accountId,'hours.range',defaultRange,validStoredRange);
  const [draft,setDraft]=useState(range);
  const [search,setSearch]=useAdminFilter(accountId,'hours.search',()=>'',validHoursSearch);
  const [sort,setSort]=useAdminFilter<ReportSort>(accountId,'hours.sort',()=> 'name',isReportSort);
  const [bounds,setBounds]=useAdminFilter(accountId,'hours.bounds',defaultHoursBounds,validHoursBounds);
  const filters:HoursFilters={...bounds,search,sort};
  const showLastAttended=sort==='date-desc'||sort==='date-asc';
  const [page,setPage]=useState(1);
  const [dateError,setDateError]=useState('');
  const list=useAttendanceReportPage<ReportRow>({...range,search:search||undefined,sort:sort==='name'?undefined:sort,
    minHours:bounds.min||undefined,maxHours:bounds.max||undefined},page);
  const rows=list.data??[];
  // Older cached responses do not have a report-wide maximum. Never rescale
  // only the visible page, because bars would become misleading when paging.
  const maximum=list.meta?.maxTotalMs;
  const maxTotalMs=roomForBars&&typeof maximum==='number'&&Number.isFinite(maximum)&&maximum>=0?maximum:null;
  const dirty=draft.from!==range.from||draft.to!==range.to;

  function applyFilters(next:HoursFilters){
    if(next.search!==search||next.sort!==sort||next.min!==bounds.min||next.max!==bounds.max){
      setSearch(next.search);setSort(next.sort);setBounds({min:next.min,max:next.max});setPage(1);
    }
  }

  function apply(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(!validDate(draft.from)||!validDate(draft.to)) {
      setDateError('Enter valid From and To dates');
      return;
    }
    if(draft.from>draft.to) {
      setDateError('To date must be on or after the From date');
      return;
    }
    setDateError('');
    if(dirty){setPage(1);setRange(draft);}
  }

  return <Flex asChild direction="column" gap="4"><section aria-label="Attendance hours">
    <Flex asChild direction="column" gap="2"><form className="attendance-report-range" aria-label="Report date range" noValidate onSubmit={apply}>
      {/* This is an inline toolbar, not a dialog footer. Keep wrapped actions close to the dates. */}
      <Flex {...adminFilterLayoutProps} gapY={adminFilterLayoutProps.gap} wrap="wrap">
        <Grid columns="repeat(auto-fit, minmax(min(10.5rem, 100%), 1fr))"
          flexBasis="min(100%, 22rem)" flexGrow={{initial:'1', sm:'0'}} flexShrink="0" gap={adminFilterLayoutProps.gap} gapY={adminFilterLayoutProps.gapY}>
          <ReportDateField label="From" value={draft.from} onChange={event=>{setDateError('');setDraft({...draft,from:event.target.value});}}/>
          <ReportDateField label="To" value={draft.to} onChange={event=>{setDateError('');setDraft({...draft,to:event.target.value});}}/>
        </Grid>
        <AdminPrimaryButton type="submit" size="3" disabled={!dirty}>Apply</AdminPrimaryButton>
        <Flex ml="auto" align="center" gap="2">
          <HoursFilterMenu filters={filters} onApply={applyFilters}/>
        </Flex>
      </Flex>
      {dateError&&<AdminError>{dateError}</AdminError>}
    </form></Flex>
    <HoursFilterBadges filters={filters}/>
    {dirty&&<AdminPageText weight="medium">Showing {displayDay(range.from)} – {displayDay(range.to)}</AdminPageText>}
    {list.isPending&&!list.error?<AdminLoading page>Loading attendance hours…</AdminLoading>:
      list.error?<AdminError page>Could not load attendance hours. Try reloading the app</AdminError>:
        rows.length===0?<AdminEmptyState page>{hasHoursFilters(filters)?'No students match your filters':'No students to show for these dates'}</AdminEmptyState>:
          wide?<ReportsTable rows={rows} showLastAttended={showLastAttended} range={range} maxTotalMs={maxTotalMs}/>:<ReportCards rows={rows} showLastAttended={showLastAttended} range={range}/>}
    {(page>1||list.pageInfo?.hasNextPage)&&<Flex justify="between" align="center" gap="2">
      <AdminButton disabled={page===1||list.isFetching} onClick={()=>setPage(page-1)}>Previous</AdminButton>
      <Text size="2">Page {page}</Text>
      <AdminButton disabled={!list.pageInfo?.hasNextPage||list.isFetching} onClick={()=>setPage(page+1)}>Next</AdminButton>
    </Flex>}
  </section></Flex>;
}
