import { Flex, Text } from '@radix-ui/themes';
import { useId, useState, useRef } from 'react';
import { AdminButton, AdminDetails, AdminRecordTitle } from './admin-controls.js';
import { AdminDialog } from './admin-dialog.js';
import { AdminHistoryContent, AdminHistoryList, HistoryPagination, useAdminHistoryPage, type HistoryPage } from './admin-audit.js';
import { adminJson } from './admin-api.js';
import type { ReportRange } from './admin-date.js';
import { CentralTime, displayDayRange, displayReportDay, formatReportHours } from './admin-format.js';

type Session={
  id:string;meetingDay:string;checkInAt:string;checkOutAt:string|null;totalMs:number;
  status:'completed'|'approved'|'dismissed'|'missed_checkout'|'checked_in';
};
const status:Record<Session['status'],string>={
  completed:'Completed',approved:'Approved',dismissed:'Dismissed',missed_checkout:'Missed checkout',checked_in:'Checked in',
};
const displayTime=(value:string|null)=>value?<CentralTime value={value}/>:'Not recorded';

function AttendanceHistory({studentId,range}:{studentId:string;range:ReportRange}){
  const {history,page,setPage}=useAdminHistoryPage(['admin','attendance-history',studentId,range.from,range.to],
    (p,signal)=>adminJson<HistoryPage<Session>>('/api/v1/admin/attendance/reports/students/'+encodeURIComponent(studentId)+'/history?'+
      new URLSearchParams({from:range.from,to:range.to,page:String(p)}),{signal}));
  return <>
    <AdminHistoryContent history={history} subject="attendance" empty="No attendance for these dates">
      {entries=><AdminHistoryList entries={entries} label="Attendance sessions" renderEntry={entry=><Flex direction="column" gap="2">
        <AdminRecordTitle title={displayReportDay(entry.meetingDay)} aside={<Text size="2" color="gray">{status[entry.status]}</Text>}/>
        <AdminDetails compactLabels fields={[
          ['Check-in',displayTime(entry.checkInAt)],['Checkout',displayTime(entry.checkOutAt)],
          ['Total hours',formatReportHours(entry.totalMs)],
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
    <AdminButton ref={trigger} aria-label={'Attendance history for '+studentName} onClick={()=>setOpen(true)}><Text wrap="nowrap">History</Text></AdminButton>
    {open&&<AdminDialog id={id} title={studentName} description={'Attendance history · '+displayDayRange(range.from,range.to)+' (Central)'}
      fixedHeader closeButtonLabel="Close" onDismiss={()=>setOpen(false)} restoreFocus={()=>trigger.current}>
      <AttendanceHistory studentId={studentId} range={range}/>
    </AdminDialog>}
  </>;
}
