import { type ReportRange, defaultRange, validDate, validStoredRange, ReportDateField } from './admin-date.js';
import { countLabel, displayDayRange, displayReportDay as displayDay, formatReportHours as formatHours } from './admin-format.js';
import { RelativeValueBar } from '../../../packages/shared/ui/relative-value-bar.js';
import { AttendanceHistoryButton } from './attendance-history.js';
import { useAdminFilter } from './admin-filters.js';
import { Flex, Grid, SegmentedControl, Table, Text } from '@radix-ui/themes';
import { useState, type FormEvent } from 'react';
import { AdminCardActions, AdminDetails, AdminPageText, AdminEmptyState, AdminLoading, AdminPrimaryButton, AdminButton, AdminError, AdminRecordTitle, AdminTableRow, adminFilterLayoutProps, AdminDataTable, AdminRowHeaderCell, AdminActionsColumnHeader, AdminSortColumnHeader, AdminRecordList, AdminRecordCard, AdminSectionNavigation, useWideRecords } from './admin-controls.js';
import { HistoryPagination } from './admin-audit.js';
import {AttendanceCalendarPicker} from './attendance-calendar.js';
import { AttendanceDayGroups,type DayAttendanceRow } from './attendance-days.js';
import { useAttendanceReportPage,useAttendanceDayPage } from './data-provider.js';
import { useMediaQuery } from './use-media-query.js';
import { isReportSort,type ReportSort } from '@stark/shared';
import { HoursFilterMenu,HoursFilterBadges,defaultHoursBounds,validHoursBounds,validHoursSearch,hasHoursFilters,type HoursFilters } from './hours-report-filters.js';

type ReportRow={
  id:string;studentName:string;completedMs:number;approvedMs:number;pendingCount:number;
  totalMs:number;meetingCount:number;sessionCount:number;lastAttendedDay:string|null;
};

function Participation({row}:{row:ReportRow}) {
  return <>{countLabel(row.meetingCount,'meeting')} · {countLabel(row.sessionCount,'session')}</>;
}

// Use the Central calendar day supplied by the report, never a device-local
// date conversion. Older cached API responses may not yet include this field.
const lastAttendedLabel=(row:ReportRow)=>validDate(row.lastAttendedDay)?displayDay(row.lastAttendedDay):'No attendance for these dates';

function ReportsTable({rows,range,maxTotalMs,sort,onSort,loading=false}:{rows:ReportRow[];range:ReportRange;maxTotalMs:number|null;sort:ReportSort;onSort:(sort:ReportSort)=>void;loading?:boolean}) {
  const sortable={sort,onSort};
  return <AdminDataTable caption="Attendance totals by student">
    <Table.Header><AdminTableRow>
      <AdminSortColumnHeader {...sortable} leading label="Student" ascending="name" descending="name-desc"/>
      <AdminSortColumnHeader {...sortable} label="Recorded" ascending="recorded-asc" descending="recorded-desc" first="descending" justify="end"/>
      <AdminSortColumnHeader {...sortable} label="Approved" ascending="approved-asc" descending="approved-desc" first="descending" justify="end"/>
      <AdminSortColumnHeader {...sortable} label="Total" ascending="total-asc" descending="total-desc" first="descending" justify="end"/>
      {maxTotalMs!==null&&<Table.ColumnHeaderCell><Text color="gray" size="1" weight="regular" wrap="nowrap">Scale: 0–{formatHours(maxTotalMs)} h</Text></Table.ColumnHeaderCell>}
      <AdminSortColumnHeader {...sortable} label="Missed checkouts" ascending="pending-asc" descending="pending-desc" first="descending" justify="end"/>
      <AdminSortColumnHeader {...sortable} label="Meetings & sessions" ascending="participation-asc" descending="participation-desc" first="descending"/>
      <AdminSortColumnHeader {...sortable} label="Last attended" ascending="date-asc" descending="date-desc" first="descending"/>
      <AdminActionsColumnHeader/>
    </AdminTableRow></Table.Header>
    <Table.Body>{loading&&<AdminTableRow><Table.Cell colSpan={maxTotalMs===null?8:9}><AdminLoading>Loading attendance…</AdminLoading></Table.Cell></AdminTableRow>}{rows.map(row=><AdminTableRow key={row.id}>
      <AdminRowHeaderCell><Text weight="bold">{row.studentName}</Text></AdminRowHeaderCell>
      <Table.Cell justify="end"><Text wrap="nowrap">{formatHours(row.completedMs)}</Text></Table.Cell>
      <Table.Cell justify="end"><Text wrap="nowrap">{formatHours(row.approvedMs)}</Text></Table.Cell>
      <Table.Cell justify="end"><Text weight="bold" wrap="nowrap">{formatHours(row.totalMs)}</Text></Table.Cell>
      {maxTotalMs!==null&&<Table.Cell><RelativeValueBar value={row.totalMs} max={maxTotalMs}/></Table.Cell>}
      <Table.Cell justify="end">{row.pendingCount}</Table.Cell>
      <Table.Cell><Participation row={row}/></Table.Cell>
      <Table.Cell><Text wrap="nowrap" title={validDate(row.lastAttendedDay)?undefined:'No attendance for these dates'}>{validDate(row.lastAttendedDay)?lastAttendedLabel(row):'—'}</Text></Table.Cell>
      <Table.Cell justify="end"><AttendanceHistoryButton studentId={row.id} studentName={row.studentName} range={range}/></Table.Cell>
    </AdminTableRow>)}</Table.Body>
  </AdminDataTable>;
}

function ReportCards({rows,showLastAttended,range}:{rows:ReportRow[];showLastAttended:boolean;range:ReportRange}) {
  return <AdminRecordList label="Attendance totals by student">
    {rows.map(row=><AdminRecordCard key={row.id} aria-label={row.studentName}>
      <Flex direction="column" gap="3">
        <AdminRecordTitle title={row.studentName} aside={<Text weight="bold" wrap="nowrap">{formatHours(row.totalMs)} hours</Text>}/>
        <AdminDetails orientation="horizontal" fields={[
          ['Recorded hours',formatHours(row.completedMs)],
          ['Approved hours',formatHours(row.approvedMs)],
          ['Missed checkouts',row.pendingCount],
          ['Meetings & sessions',<Participation row={row}/>],
          showLastAttended&&['Last attended',lastAttendedLabel(row)],
        ]}/>
        <AdminCardActions><AttendanceHistoryButton studentId={row.id} studentName={row.studentName} range={range}/></AdminCardActions>
      </Flex>
    </AdminRecordCard>)}
  </AdminRecordList>;
}

export function AttendanceReports({accountId}:{accountId:string}) {
  const wide=useWideRecords();
  const roomForBars=useMediaQuery('(min-width: 1100px)');
  const [view,setView]=useAdminFilter<'students'|'days'>(accountId,'attendance.view',()=> 'students',
    (value):value is 'students'|'days'=>value==='students'||value==='days');
  const byDay=view==='days';
  const [range,setRange]=useAdminFilter(accountId,'hours.range',defaultRange,validStoredRange);
  const [day,setDay]=useAdminFilter(accountId,'attendance.day',()=>defaultRange().to,validDate);
  const [draft,setDraft]=useState(range);
  const [search,setSearch]=useAdminFilter(accountId,'hours.search',()=>'',validHoursSearch);
  const [sort,setSort]=useAdminFilter<ReportSort>(accountId,'hours.sort',()=> 'name',isReportSort);
  const [bounds,setBounds]=useAdminFilter(accountId,'hours.bounds',defaultHoursBounds,validHoursBounds);
  const filters:HoursFilters={...bounds,search,sort};
  const showLastAttended=sort==='date-desc'||sort==='date-asc';
  const [page,setPage]=useState(1);
  const [dateError,setDateError]=useState('');
  const list=useAttendanceReportPage<ReportRow>({...range,search:search||undefined,sort:sort==='name'?undefined:sort,
    minHours:bounds.min||undefined,maxHours:bounds.max||undefined},page,!byDay);
  const daily=useAttendanceDayPage<DayAttendanceRow>({from:day,to:day},page,byDay);
  const current=byDay?daily:list;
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

  function selectDay(value:string){setDay(value);setPage(1);}
  function apply(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(!validDate(draft.from)||!validDate(draft.to)) {
      setDateError('Choose valid From and To dates');
      return;
    }
    if(draft.from>draft.to) {
      setDateError('To must be on or after From');
      return;
    }
    setDateError('');
    if(dirty){setPage(1);setRange(draft);}
  }

  return <>
    <AdminSectionNavigation label="Attendance" value={view} onValueChange={next=>{
      if(next==='students'||next==='days'){setView(next);setPage(1);}
    }}>
      <SegmentedControl.Item value="students">Total hours</SegmentedControl.Item>
      <SegmentedControl.Item value="days">By day</SegmentedControl.Item>
    </AdminSectionNavigation>
    <Flex asChild direction="column" gap="4"><section aria-label={byDay?'Attendance by day':'Attendance hours'}>
    {byDay?<Flex align="center" gap="2" wrap="wrap">
      <AttendanceCalendarPicker day={day} onChange={selectDay}/>
      <AdminButton size="3" disabled={day===defaultRange().to} onClick={()=>selectDay(defaultRange().to)}>Today</AdminButton>
    </Flex>:<Flex asChild direction="column" gap="2"><form className="attendance-report-range" aria-label="Report date range" noValidate onSubmit={apply}>
      {/* This is an inline toolbar, not a dialog footer. Keep wrapped actions close to the dates. */}
      <Flex {...adminFilterLayoutProps} gapY={adminFilterLayoutProps.gap} wrap="wrap">
        <Grid columns="repeat(auto-fit, minmax(min(10.5rem, 100%), 1fr))"
          flexBasis="min(100%, 22rem)" flexGrow={{initial:'1', sm:'0'}} flexShrink="0" gap={adminFilterLayoutProps.gap} gapY={adminFilterLayoutProps.gapY}>
          <ReportDateField label="From" value={draft.from} onChange={event=>{setDateError('');setDraft({...draft,from:event.target.value});}}/>
          <ReportDateField label="To" value={draft.to} onChange={event=>{setDateError('');setDraft({...draft,to:event.target.value});}}/>
        </Grid>
        <AdminPrimaryButton type="submit" size="3" disabled={!dirty}>Apply</AdminPrimaryButton>
        <Flex ml="auto" align="center" gap="2">
          <HoursFilterMenu filters={filters} onApply={applyFilters} showSort={!wide}/>
        </Flex>
      </Flex>
      {dateError&&<AdminError>{dateError}</AdminError>}
    </form></Flex>}
    {!byDay&&<HoursFilterBadges filters={filters} showSort={!wide}/>}
    {!byDay&&dirty&&<AdminPageText weight="medium">Showing {displayDayRange(range.from,range.to)}</AdminPageText>}
    {!byDay&&wide&&!current.error&&(current.isPending||rows.length>0)?
      <ReportsTable rows={current.isPending?[]:rows} range={range} maxTotalMs={maxTotalMs} sort={sort} onSort={next=>{setSort(next);setPage(1);}} loading={current.isPending}/>:current.isPending&&!current.error?<AdminLoading page>Loading attendance…</AdminLoading>:
      current.error?<AdminError page>Could not load attendance. Try reloading the app.</AdminError>:
        byDay?(daily.data?.length?<AttendanceDayGroups rows={daily.data} wide={wide}/>:<AdminEmptyState page>No attendance on this date</AdminEmptyState>):
        rows.length===0?<AdminEmptyState page>{hasHoursFilters(filters)?'No students match your filters':'No students to show for this date range'}</AdminEmptyState>:
          <ReportCards rows={rows} showLastAttended={showLastAttended} range={range}/>}
    <HistoryPagination page={page} busy={current.isFetching} hasNext={current.pageInfo?.hasNextPage} onPage={setPage}/>
  </section></Flex></>;
}
