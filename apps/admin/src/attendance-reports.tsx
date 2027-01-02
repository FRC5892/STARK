import {countedTitle} from './admin-format.js';
import {defaultRange,validDate} from './admin-date.js';
import {useAdminFilter} from './admin-filters.js';
import {Flex} from '@radix-ui/themes';
import {useState} from 'react';
import {AdminEmptyState,AdminLoading,AdminButton,AdminError,AdminPageSection,useWideRecords} from './admin-controls.js';
import {HistoryPagination} from './admin-audit.js';
import {AttendanceCalendarPicker} from './attendance-calendar.js';
import {AttendanceDayGroups,AttendanceDaySortField,type DayAttendanceRow} from './attendance-days.js';
import {useAttendanceDayPage} from './data-provider.js';
import {useMediaQuery} from './use-media-query.js';
import {isDayReportSort,type DayReportSort} from '@stark/shared';

export function AttendanceReports({accountId}:{accountId:string}){
  const wide=useWideRecords();
  const roomForBars=useMediaQuery('(min-width: 1100px)');
  const [day,setDay]=useAdminFilter(accountId,'attendance.day',()=>defaultRange().to,validDate);
  const [sort,setSort]=useAdminFilter<DayReportSort>(accountId,'attendance.day.sort',()=> 'name',isDayReportSort);
  const [page,setPage]=useState(1);
  const list=useAttendanceDayPage<DayAttendanceRow>({from:day,to:day,sort},page);
  function selectDay(value:string){setDay(value);setPage(1);}
  function sortDay(value:DayReportSort){setSort(value);setPage(1);}
  return <Flex asChild direction="column" gap="4"><section aria-label="Attendance by day">
    <Flex align="center" gap="2" wrap="wrap">
      <AttendanceCalendarPicker day={day} onChange={selectDay}/>
      <AdminButton size="3" disabled={day===defaultRange().to} onClick={()=>selectDay(defaultRange().to)}>Today</AdminButton>
    </Flex>
    {!wide&&<AttendanceDaySortField sort={sort} onSort={sortDay}/>}
    {list.error?<AdminError page>Could not load attendance. Try reloading the app.</AdminError>:
      list.isPending&&!wide?<AdminLoading page>Loading attendance…</AdminLoading>:
      list.isPending||list.data?.length?<AttendanceDayGroups rows={list.isPending?[]:list.data??[]} day={day} wide={wide}
        roomForBars={roomForBars} sort={sort} onSort={sortDay} loading={list.isPending}/>:
        <AdminPageSection label="Attendance results" title={page===1?countedTitle("Attendees",0):undefined}><AdminEmptyState page>No attendance on this date</AdminEmptyState></AdminPageSection>}
    <HistoryPagination page={page} busy={list.isFetching} hasNext={list.pageInfo?.hasNextPage} onPage={setPage}/>
  </section></Flex>;
}
