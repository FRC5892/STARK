import { useAdminFilter } from './admin-filters.js';
import { Box, Card, DataList, Flex, Grid, Table, Text } from '@radix-ui/themes';
import { useState, type ComponentProps, type FormEvent } from 'react';
import { AdminPageText, AdminEmptyState, AdminLoading, AdminPrimaryButton, AdminButton, AdminError, AdminOperationItem, AdminOperationsMenu, AdminTableRow, AdminTextField, adminFilterLayoutProps } from './admin-controls.js';
import { useAttendanceReportPage } from './data-provider.js';
import { useMediaQuery } from './use-media-query.js';
import { downloadAdminCsv } from './admin-csv-download.js';
import { isReportSort,type ReportSort } from '@stark/shared';
import { HoursFilterMenu,HoursFilterBadges,defaultHoursBounds,validHoursBounds,validHoursSearch,hasHoursFilters,type HoursFilters } from './hours-report-filters.js';

type ReportRange={from:string;to:string};
type ReportRow={
  id:string;studentName:string;completedMs:number;approvedMs:number;pendingCount:number;
  totalMs:number;meetingCount:number;sessionCount:number;lastAttendedDay:string|null;
};
const central='America/Chicago';
const centralDay=new Intl.DateTimeFormat('en-US',{timeZone:central,year:'numeric',month:'2-digit',day:'2-digit'});
const dayDisplay=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'short',day:'numeric',year:'numeric'});
const hours=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const formatHours=(ms:number)=>hours.format(ms/3_600_000);
const displayDay=(iso:string)=>dayDisplay.format(new Date(iso+'T00:00:00Z'));

function defaultRange():ReportRange {
  const parts=centralDay.formatToParts(new Date());
  const value=(kind:string)=>parts.find(part=>part.type===kind)?.value;
  const month=`${value('year')}-${value('month')}`;
  return {from:month+'-01',to:month+'-'+value('day')};
}

function validDate(value:unknown):value is string {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.startsWith('0000-'))return false;
  const date=new Date(value+'T00:00:00Z');
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
}

function validStoredRange(value:unknown):value is ReportRange {
  if(!value||typeof value!=='object')return false;
  const range=value as Partial<ReportRange>;
  return validDate(range.from)&&validDate(range.to)&&range.from<=range.to;
}

function ReportDateField(props:Pick<ComponentProps<typeof AdminTextField>,'label'|'value'|'onChange'>) {
  return <Box position="relative">
    <AdminTextField {...props} type="date" required/>
    <svg className="attendance-report-date-icon" width="16" height="16" viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round"
      strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect x="3.5" y="5" width="17" height="15.5" rx="2"/>
      <path d="M7.5 3v4m9-4v4m-13 3h17"/>
    </svg>
  </Box>;
}

function Participation({row}:{row:ReportRow}) {
  return <>{row.meetingCount} {row.meetingCount===1?'meeting':'meetings'} · {row.sessionCount} {row.sessionCount===1?'session':'sessions'}</>;
}

// Use the Central calendar day supplied by the report, never a device-local
// date conversion. Older cached API responses may not yet include this field.
const lastAttendedLabel=(row:ReportRow)=>validDate(row.lastAttendedDay)?displayDay(row.lastAttendedDay):'No attendance in range';

function ReportsTable({rows,showLastAttended}:{rows:ReportRow[];showLastAttended:boolean}) {
  return <Table.Root variant="surface" size="2">
    <caption className="admin-section-heading">Attendance totals by student</caption>
    <Table.Header><Table.Row>
      <Table.ColumnHeaderCell>Student</Table.ColumnHeaderCell>
      <Table.ColumnHeaderCell justify="end"><Text wrap="nowrap">Hours</Text></Table.ColumnHeaderCell>
      <Table.ColumnHeaderCell justify="end"><Text wrap="nowrap">Approved</Text></Table.ColumnHeaderCell>
      <Table.ColumnHeaderCell justify="end"><Text wrap="nowrap">Total</Text></Table.ColumnHeaderCell>
      <Table.ColumnHeaderCell justify="end"><Text wrap="nowrap">Pending checkouts</Text></Table.ColumnHeaderCell>
      <Table.ColumnHeaderCell>Participation</Table.ColumnHeaderCell>
    </Table.Row></Table.Header>
    <Table.Body>{rows.map(row=><AdminTableRow key={row.id}>
      <Table.RowHeaderCell>{showLastAttended?<Flex direction="column" gap="1">
        <Text weight="bold">{row.studentName}</Text>
        <Text color="gray" size="2">{validDate(row.lastAttendedDay)?'Last attended: '+lastAttendedLabel(row):lastAttendedLabel(row)}</Text>
      </Flex>:<Text weight="bold">{row.studentName}</Text>}</Table.RowHeaderCell>
      <Table.Cell justify="end"><Text wrap="nowrap">{formatHours(row.completedMs)}</Text></Table.Cell>
      <Table.Cell justify="end"><Text wrap="nowrap">{formatHours(row.approvedMs)}</Text></Table.Cell>
      <Table.Cell justify="end"><Text weight="bold" wrap="nowrap">{formatHours(row.totalMs)}</Text></Table.Cell>
      <Table.Cell justify="end">{row.pendingCount}</Table.Cell>
      <Table.Cell><Participation row={row}/></Table.Cell>
    </AdminTableRow>)}</Table.Body>
  </Table.Root>;
}

function ReportCards({rows,showLastAttended}:{rows:ReportRow[];showLastAttended:boolean}) {
  return <Flex direction="column" gap="3" role="list" aria-label="Attendance totals by student">
    {rows.map(row=><Card key={row.id} size="2" role="listitem" aria-label={row.studentName}>
      <Flex direction="column" gap="3">
        <Flex align="baseline" justify="between" gap="2" wrap="wrap">
          <Text weight="bold">{row.studentName}</Text>
          <Text weight="bold" wrap="nowrap">{formatHours(row.totalMs)} hours</Text>
        </Flex>
        <DataList.Root size="1" orientation="horizontal">
          <DataList.Item><DataList.Label>Hours</DataList.Label><DataList.Value>{formatHours(row.completedMs)}</DataList.Value></DataList.Item>
          <DataList.Item><DataList.Label>Approved</DataList.Label><DataList.Value>{formatHours(row.approvedMs)}</DataList.Value></DataList.Item>
          <DataList.Item><DataList.Label>Pending checkouts</DataList.Label><DataList.Value>{row.pendingCount}</DataList.Value></DataList.Item>
          <DataList.Item><DataList.Label>Participation</DataList.Label><DataList.Value><Participation row={row}/></DataList.Value></DataList.Item>
          {showLastAttended&&<DataList.Item><DataList.Label>Last attended</DataList.Label><DataList.Value>{lastAttendedLabel(row)}</DataList.Value></DataList.Item>}
        </DataList.Root>
      </Flex>
    </Card>)}
  </Flex>;
}

export function AttendanceReports({accountId}:{accountId:string}) {
  const wide=useMediaQuery('(min-width: 900px)');
  const [range,setRange]=useAdminFilter(accountId,'hours.range',defaultRange,validStoredRange);
  const [draft,setDraft]=useState(range);
  const [search,setSearch]=useAdminFilter(accountId,'hours.search',()=>'',validHoursSearch);
  const [sort,setSort]=useAdminFilter<ReportSort>(accountId,'hours.sort',()=> 'name',isReportSort);
  const [bounds,setBounds]=useAdminFilter(accountId,'hours.bounds',defaultHoursBounds,validHoursBounds);
  const filters:HoursFilters={...bounds,search,sort};
  const showLastAttended=sort==='date-desc'||sort==='date-asc';
  const [page,setPage]=useState(1);
  const [dateError,setDateError]=useState('');
  const [exportError,setExportError]=useState('');
  const [exporting,setExporting]=useState(false);
  const list=useAttendanceReportPage<ReportRow>({...range,search:search||undefined,sort:sort==='name'?undefined:sort,
    minHours:bounds.min||undefined,maxHours:bounds.max||undefined},page);
  const rows=list.data??[];
  const dirty=draft.from!==range.from||draft.to!==range.to;

  function applyFilters(next:HoursFilters){
    if(next.search!==search||next.sort!==sort||next.min!==bounds.min||next.max!==bounds.max){
      setSearch(next.search);setSort(next.sort);setBounds({min:next.min,max:next.max});setPage(1);
    }
  }

  async function exportCsv(){
    if(exporting||dirty)return;
    setExporting(true);setExportError('');
    const params=new URLSearchParams({from:range.from,to:range.to});
    try{
      await downloadAdminCsv('/api/v1/admin/attendance/reports/export?'+params,
        `stark-hours-${range.from}-to-${range.to}.csv`);
    }catch{setExportError('Could not export attendance hours. Try again');}
    finally{setExporting(false);}
  }

  function apply(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(!validDate(draft.from)||!validDate(draft.to)) {
      setDateError('Enter a valid start and end date');
      return;
    }
    if(draft.from>draft.to) {
      setDateError('End date must be on or after the start date');
      return;
    }
    setDateError('');
    if(dirty){setPage(1);setRange(draft);}
  }

  return <Flex asChild direction="column" gap="4"><section aria-label="Attendance hours" data-reload-busy={exporting}>
    <Flex asChild direction="column" gap="2"><form className="attendance-report-range" aria-label="Report date range" noValidate onSubmit={apply}>
      {/* This is an inline toolbar, not a dialog footer. Keep wrapped actions close to the dates. */}
      <Flex {...adminFilterLayoutProps} gapY={adminFilterLayoutProps.gap} wrap="wrap">
        <Grid columns="repeat(auto-fit, minmax(min(10.5rem, 100%), 1fr))"
          flexBasis="min(100%, 22rem)" flexGrow={{initial:'1', sm:'0'}} flexShrink="0" gap={adminFilterLayoutProps.gap} gapY={adminFilterLayoutProps.gapY}>
          <ReportDateField label="From" value={draft.from} onChange={event=>{setDateError('');setDraft({...draft,from:event.target.value});}}/>
          <ReportDateField label="To" value={draft.to} onChange={event=>{setDateError('');setDraft({...draft,to:event.target.value});}}/>
        </Grid>
        <AdminPrimaryButton type="submit" size="3" disabled={!dirty||exporting}>Apply</AdminPrimaryButton>
        <Flex ml="auto" align="center" gap="2">
          <HoursFilterMenu filters={filters} onApply={applyFilters}/>
          <AdminOperationsMenu label="Hours actions">
            <AdminOperationItem icon="export" disabled={dirty||exporting} onSelect={()=>void exportCsv()}>{hasHoursFilters(filters)?'Export CSV (all students)':'Export CSV'}</AdminOperationItem>
          </AdminOperationsMenu>
        </Flex>
      </Flex>
      {dateError&&<AdminError>{dateError}</AdminError>}
    </form></Flex>
    {exporting&&<AdminLoading page>Exporting CSV</AdminLoading>}
    {exportError&&<AdminError page>{exportError}</AdminError>}
    <HoursFilterBadges filters={filters}/>
    {dirty&&<AdminPageText weight="medium">Showing {displayDay(range.from)} – {displayDay(range.to)}</AdminPageText>}
    {list.isPending&&!list.error?<AdminLoading page>Loading attendance hours</AdminLoading>:
      list.error?<AdminError page>Could not load attendance hours. Try reloading the app.</AdminError>:
        rows.length===0?<AdminEmptyState page>{hasHoursFilters(filters)?'No students match your filters':'No students to show for these dates'}</AdminEmptyState>:
          wide?<ReportsTable rows={rows} showLastAttended={showLastAttended}/>:<ReportCards rows={rows} showLastAttended={showLastAttended}/>}
    {(page>1||list.pageInfo?.hasNextPage)&&<Flex justify="between" align="center" gap="2">
      <AdminButton disabled={page===1||list.isFetching} onClick={()=>setPage(page-1)}>Previous</AdminButton>
      <Text size="2">Page {page}</Text>
      <AdminButton disabled={!list.pageInfo?.hasNextPage||list.isFetching} onClick={()=>setPage(page+1)}>Next</AdminButton>
    </Flex>}
  </section></Flex>;
}
