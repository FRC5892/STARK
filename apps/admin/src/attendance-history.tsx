import { Flex, Text } from '@radix-ui/themes';
import { useId, useState, useRef } from 'react';
import { AdminButton } from './admin-controls.js';
import { AdminDialog } from './admin-dialog.js';
import { AdminHistoryContent, AdminHistoryList, AuditRecordDetails, HistoryPagination, useAdminHistoryPage, type HistoryPage } from './admin-audit.js';
import { adminJson } from './admin-api.js';
import type { ReportRange } from './admin-date.js';

type Session={
  id:string;meetingDay:string;checkInAt:string;checkOutAt:string|null;totalMs:number;
  status:'completed'|'approved'|'dismissed'|'missed_checkout'|'checked_in';
};
const day=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'short',day:'numeric',year:'numeric'});
const time=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',hour:'numeric',minute:'2-digit'});
const hours=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const status:Record<Session['status'],string>={
  completed:'Completed',approved:'Approved',dismissed:'Dismissed',missed_checkout:'Missed checkout',checked_in:'Checked in',
};
const displayDay=(value:string)=>day.format(new Date(value+'T00:00:00Z'));
const displayTime=(value:string|null)=>value?<time dateTime={value}>{time.format(new Date(value))}</time>:'Not recorded';

function AttendanceHistory({studentId,range}:{studentId:string;range:ReportRange}){
  const {history,page,setPage}=useAdminHistoryPage(['admin','attendance-history',studentId,range.from,range.to],
    (p,signal)=>adminJson<HistoryPage<Session>>('/api/v1/admin/attendance/reports/students/'+encodeURIComponent(studentId)+'/history?'+
      new URLSearchParams({from:range.from,to:range.to,page:String(p)}),{signal}));
  return <>
    <AdminHistoryContent history={history} subject="attendance" empty="No attendance for these dates">
      {entries=><AdminHistoryList entries={entries} label="Attendance sessions" renderEntry={entry=><Flex direction="column" gap="2">
        <Flex justify="between" align="baseline" gap="2" wrap="wrap">
          <Text weight="bold">{displayDay(entry.meetingDay)}</Text><Text size="2" color="gray">{status[entry.status]}</Text>
        </Flex>
        <AuditRecordDetails fields={[
          ['Check-in',displayTime(entry.checkInAt)],['Checkout',displayTime(entry.checkOutAt)],
          ['Credited hours',hours.format(entry.totalMs/3_600_000)],
        ]}/>
      </Flex>}/>}
    </AdminHistoryContent>
    <HistoryPagination page={page} busy={history.isFetching} hasNext={history.data?.hasMore} onPage={setPage}/>
  </>;
}

export function AttendanceHistoryButton({studentId,studentName,range}:{studentId:string;studentName:string;range:ReportRange}){
  const id=useId();
  const trigger=useRef<HTMLButtonElement>(null);
  const [open,setOpen]=useState(false);
  return <>
    <AdminButton ref={trigger} aria-label={'Attendance history for '+studentName} onClick={()=>setOpen(true)}>History</AdminButton>
    {open&&<AdminDialog id={id} title={studentName} description={'Attendance history · '+displayDay(range.from)+' – '+displayDay(range.to)+' (Central)'}
      fixedHeader closeButtonLabel="Close" onDismiss={()=>setOpen(false)} restoreFocus={()=>trigger.current}>
      <AttendanceHistory studentId={studentId} range={range}/>
    </AdminDialog>}
  </>;
}
