import {Badge,DataList,Flex,Table,Text} from '@radix-ui/themes';
import {AdminDataBadge,AdminDataTable,AdminRecordCard,AdminRecordList,AdminTableRow} from './admin-controls.js';
import {AttendanceHistoryButton} from './attendance-history.js';
import {displayReportDay,formatReportHours} from './admin-date.js';

type DayStatus='checked_in'|'missed_checkout'|'recorded';
export type DayAttendanceRow={id:string;studentId:string;studentName:string;meetingDay:string;totalMs:number;sessionCount:number;attendeeCount:number;checkedInCount:number;status:DayStatus};
function AttendanceDayStatus({status}:{status:DayStatus}){
  const detail={
    checked_in:{label:'Checked in',color:'jade'},
    missed_checkout:{label:'Missed checkout',color:'amber'},
    recorded:{label:'Complete',color:'gray'},
  } as const;
  const item=detail[status];
  return <Badge color={item.color} radius="full">{item.label}</Badge>;
}
const history=(row:DayAttendanceRow)=><AttendanceHistoryButton studentId={row.studentId} studentName={row.studentName} range={{from:row.meetingDay,to:row.meetingDay}}/>;

function DayTable({rows,label}:{rows:DayAttendanceRow[];label:string}){
  return <AdminDataTable caption={label}>
    <Table.Header><Table.Row>
      <Table.ColumnHeaderCell>Student</Table.ColumnHeaderCell>
      <Table.ColumnHeaderCell>Status</Table.ColumnHeaderCell>
      <Table.ColumnHeaderCell justify="end">Total hours</Table.ColumnHeaderCell>
      <Table.ColumnHeaderCell justify="end">Sessions</Table.ColumnHeaderCell>
      <Table.ColumnHeaderCell>Actions</Table.ColumnHeaderCell>
    </Table.Row></Table.Header>
    <Table.Body>{rows.map(row=><AdminTableRow key={row.id}>
      <Table.RowHeaderCell><Text weight="bold">{row.studentName}</Text></Table.RowHeaderCell>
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
      <Flex align="baseline" justify="between" gap="2" wrap="wrap">
        <Text weight="bold">{row.studentName}</Text><Text weight="bold" wrap="nowrap">{formatReportHours(row.totalMs)} hours</Text>
      </Flex>
      <DataList.Root size="1" orientation="horizontal">
        <DataList.Item><DataList.Label>Status</DataList.Label><DataList.Value><AttendanceDayStatus status={row.status}/></DataList.Value></DataList.Item>
        <DataList.Item><DataList.Label>Sessions</DataList.Label><DataList.Value>{row.sessionCount}</DataList.Value></DataList.Item>
      </DataList.Root>
      <Flex justify="end">{history(row)}</Flex>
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
      <Flex align="center" gap="3" wrap="wrap" px="4">
        <AdminDataBadge>{entries[0].attendeeCount} {entries[0].attendeeCount===1?'attendee':'attendees'}</AdminDataBadge>
        {entries[0].checkedInCount>0&&<AdminDataBadge>{entries[0].checkedInCount} checked in</AdminDataBadge>}
      </Flex>
      {wide?<DayTable rows={entries} label={'Attendees on '+label}/>:<DayCards rows={entries} label={'Attendees on '+label}/>}
    </section></Flex>;
  })}</Flex>;
}
