import {Flex,Table,Text} from '@radix-ui/themes';
import {AdminBadge,AdminCardActions,AdminDataBadge,AdminDataBadgeGroup,AdminDataTable,AdminLeadingColumnHeader,AdminRowHeaderCell,AdminActionsColumnHeader,AdminDetails,AdminRecordCard,AdminRecordList,AdminRecordTitle,AdminTableRow} from './admin-controls.js';
import {AttendanceHistoryButton} from './attendance-history.js';
import {countLabel,displayReportDay,formatReportHours} from './admin-format.js';

type DayStatus='checked_in'|'missed_checkout'|'recorded';
export type DayAttendanceRow={id:string;studentId:string;studentName:string;meetingDay:string;totalMs:number;sessionCount:number;attendeeCount:number;checkedInCount:number;status:DayStatus};
const dayStatus={
  checked_in:{label:'Checked in',color:'jade'},
  missed_checkout:{label:'Missed checkout',color:'amber'},
  recorded:{label:'Hours recorded',color:'gray'},
} as const;
function AttendanceDayStatus({status}:{status:DayStatus}){
  return <AdminBadge color={dayStatus[status].color}>{dayStatus[status].label}</AdminBadge>;
}
const history=(row:DayAttendanceRow)=><AttendanceHistoryButton studentId={row.studentId} studentName={row.studentName} range={{from:row.meetingDay,to:row.meetingDay}}/>;

function DayTable({rows,label}:{rows:DayAttendanceRow[];label:string}){
  return <AdminDataTable caption={label}>
    <Table.Header><AdminTableRow>
      <AdminLeadingColumnHeader>Student</AdminLeadingColumnHeader>
      <Table.ColumnHeaderCell>Status</Table.ColumnHeaderCell>
      <Table.ColumnHeaderCell justify="end">Total hours</Table.ColumnHeaderCell>
      <Table.ColumnHeaderCell justify="end">Sessions</Table.ColumnHeaderCell>
      <AdminActionsColumnHeader/>
    </AdminTableRow></Table.Header>
    <Table.Body>{rows.map(row=><AdminTableRow key={row.id}>
      <AdminRowHeaderCell><Text weight="bold">{row.studentName}</Text></AdminRowHeaderCell>
      <Table.Cell><AttendanceDayStatus status={row.status}/></Table.Cell>
      <Table.Cell justify="end"><Text weight="bold">{formatReportHours(row.totalMs)}</Text></Table.Cell>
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
export function AttendanceDayGroups({rows,wide}:{rows:DayAttendanceRow[];wide:boolean}){
  const days=new Map<string,[DayAttendanceRow,...DayAttendanceRow[]]>();
  for(const row of rows){
    const group=days.get(row.meetingDay);
    if(group)group.push(row);else days.set(row.meetingDay,[row]);
  }
  return <Flex direction="column" gap="5">{[...days].map(([date,entries])=>{
    const label=displayReportDay(date);
    return <Flex asChild direction="column" gap="3" key={date}><section aria-label={label}>
      <AdminDataBadgeGroup label="Attendance counts">
        <AdminDataBadge>{countLabel(entries[0].attendeeCount,'attendee')}</AdminDataBadge>
        {entries[0].checkedInCount>0&&<AdminDataBadge>{entries[0].checkedInCount} checked in</AdminDataBadge>}
      </AdminDataBadgeGroup>
      {wide?<DayTable rows={entries} label={'Attendees on '+label}/>:<DayCards rows={entries} label={'Attendees on '+label}/>}
    </section></Flex>;
  })}</Flex>;
}
