import {Flex,Table,Text} from '@radix-ui/themes';
import {AdminBadge,AdminCardActions,AdminDataBadge,AdminDataTable,AdminPageSection,AdminTableTitleRow,AdminSortColumnHeader,AdminSelectField,AdminLoading,AdminRowHeaderCell,AdminActionsColumnHeader,AdminDetails,AdminRecordCard,AdminRecordList,AdminRecordTitle,AdminTableRow} from './admin-controls.js';
import {isDayReportSort,type DayReportSort} from '@stark/shared';
import {AttendanceHoursScaleHeader,AttendanceHoursBarCell,validHoursMaximum} from './attendance-hours-bar.js';
import {AttendanceHistoryButton} from './attendance-history.js';
import {countLabel,displayReportDay,formatReportHours} from './admin-format.js';

type DayStatus='checked_in'|'missed_checkout'|'recorded';
export type DayAttendanceRow={id:string;studentId:string;studentName:string;meetingDay:string;totalMs:number;maxTotalMs?:number;sessionCount:number;attendeeCount:number;checkedInCount:number;status:DayStatus};
const dayStatus={
  checked_in:{label:'Checked in',color:'jade'},
  missed_checkout:{label:'Missed checkout',color:'amber'},
  recorded:{label:'Hours recorded',color:'gray'},
} as const;
function AttendanceDayStatus({status}:{status:DayStatus}){
  return <AdminBadge color={dayStatus[status].color}>{dayStatus[status].label}</AdminBadge>;
}
const history=(row:DayAttendanceRow)=><AttendanceHistoryButton studentId={row.studentId} studentName={row.studentName} range={{from:row.meetingDay,to:row.meetingDay}}/>;

type DaySorting={sort:DayReportSort;onSort:(sort:DayReportSort)=>void};
const daySortLabels:Record<DayReportSort,string>={
  name:'Last name','name-desc':'Last name: Z to A',
  'status-asc':'Status: A to Z','status-desc':'Status: Z to A',
  'hours-desc':'Hours: high to low','hours-asc':'Hours: low to high',
  'sessions-desc':'Sessions: most first','sessions-asc':'Sessions: fewest first',
};
export function AttendanceDaySortField({sort,onSort}:DaySorting){
  return <AdminSelectField label="Sort by" value={sort} onValueChange={next=>{if(isDayReportSort(next))onSort(next);}}>
    {Object.entries(daySortLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}
  </AdminSelectField>;
}
function DayTable({rows,label,title,checkedIn,maxTotalMs,sort,onSort,loading=false}:{rows:DayAttendanceRow[];label:string;title:string;checkedIn?:number;maxTotalMs:number|null;loading?:boolean}&DaySorting){
  const sortable={sort,onSort};
  return <AdminDataTable caption={label}>
    <Table.Header><AdminTableTitleRow title={title} columns={maxTotalMs===null?5:6} trailing={checkedIn?<AdminDataBadge>{checkedIn} checked in</AdminDataBadge>:undefined}/><AdminTableRow>
      <AdminSortColumnHeader {...sortable} leading label="Student" ascending="name" descending="name-desc"/>
      <AdminSortColumnHeader {...sortable} label="Status" ascending="status-asc" descending="status-desc"/>
      <AdminSortColumnHeader {...sortable} label="Hours" ascending="hours-asc" descending="hours-desc" first="descending" justify="end"/>
      {maxTotalMs!==null&&<AttendanceHoursScaleHeader max={maxTotalMs}/>}
      <AdminSortColumnHeader {...sortable} label="Sessions" ascending="sessions-asc" descending="sessions-desc" first="descending" justify="end"/>
      <AdminActionsColumnHeader/>
    </AdminTableRow></Table.Header>
    <Table.Body>{loading&&<AdminTableRow><Table.Cell colSpan={maxTotalMs===null?5:6}><AdminLoading>Loading attendance…</AdminLoading></Table.Cell></AdminTableRow>}{rows.map(row=><AdminTableRow key={row.id}>
      <AdminRowHeaderCell><Text weight="bold">{row.studentName}</Text></AdminRowHeaderCell>
      <Table.Cell><AttendanceDayStatus status={row.status}/></Table.Cell>
      <Table.Cell justify="end"><Text weight="bold" wrap="nowrap">{formatReportHours(row.totalMs)}</Text></Table.Cell>
      {maxTotalMs!==null&&<AttendanceHoursBarCell value={row.totalMs} max={maxTotalMs}/>}
      <Table.Cell justify="end">{row.sessionCount}</Table.Cell>
      <Table.Cell justify="end">{history(row)}</Table.Cell>
    </AdminTableRow>)}</Table.Body>
  </AdminDataTable>;
}
function DayCards({rows,label}:{rows:DayAttendanceRow[];label:string}){
  return <AdminRecordList label={label}>{rows.map(row=><AdminRecordCard key={row.id} aria-label={row.studentName}>
    <Flex direction="column" gap="3">
      <AdminRecordTitle title={row.studentName} aside={<Text weight="bold" wrap="nowrap">{formatReportHours(row.totalMs)} hours</Text>}/>
      <AdminDetails orientation="horizontal" fields={[
        ['Status',<AttendanceDayStatus status={row.status}/>],
        ['Sessions',row.sessionCount],
      ]}/>
      <AdminCardActions>{history(row)}</AdminCardActions>
    </Flex>
  </AdminRecordCard>)}</AdminRecordList>;
}
export function AttendanceDayGroups({rows,day,wide,roomForBars,sort,onSort,loading=false}:{rows:DayAttendanceRow[];day:string;wide:boolean;roomForBars:boolean;loading?:boolean}&DaySorting){
  const days=new Map<string,DayAttendanceRow[]>();
  if(loading)days.set(day,[]);
  for(const row of rows){
    const group=days.get(row.meetingDay);
    if(group)group.push(row);else days.set(row.meetingDay,[row]);
  }
  return <Flex direction="column" gap="5">{[...days].map(([date,entries])=>{
    const label=displayReportDay(date);
    const first=entries[0];
    const maximum=first?.maxTotalMs;
    const maxTotalMs=roomForBars&&validHoursMaximum(maximum)?maximum:null;
    const title=first?countLabel(first.attendeeCount,'attendee'):'Attendees';
    const checkedIn=first?.checkedInCount;
    return <AdminPageSection key={date} label={label} title={wide?undefined:title} menu={!wide&&checkedIn?<AdminDataBadge>{checkedIn} checked in</AdminDataBadge>:undefined}>
      {wide?<DayTable rows={entries} label={'Attendees on '+label} title={title} checkedIn={checkedIn} maxTotalMs={maxTotalMs} sort={sort} onSort={onSort} loading={loading}/>:<DayCards rows={entries} label={'Attendees on '+label}/>}
    </AdminPageSection>;
  })}</Flex>;
}
