import {useId,useRef,useState} from 'react';
import {Flex,Text} from '@radix-ui/themes';
import {CalendarIcon,MonthCalendar} from '../../../packages/shared/ui/month-calendar.js';
import {AdminButton,AdminError,AdminLoading} from './admin-controls.js';
import {AdminDialog} from './admin-dialog.js';
import {displayReportDay} from './admin-format.js';
import {useAttendanceCalendar} from './data-provider.js';

function CalendarDialog({id,selected,onDismiss,onSelect,trigger}:{id:string;selected:string;onDismiss:()=>void;onSelect:(day:string)=>void;trigger:()=>HTMLElement|null}){
  const [month,setMonth]=useState(selected.slice(0,7));
  const calendar=useAttendanceCalendar(month);
  const marked=new Set(calendar.error?[]:(calendar.data??[]).map(row=>row.day));
  return <AdminDialog id={id} title="Choose date" closeButtonLabel="Close" onDismiss={onDismiss} restoreFocus={trigger} keyboardSafe fixedHeader>
    <MonthCalendar month={month} selected={selected} marked={marked} onMonthChange={setMonth}
      onSelect={day=>{onSelect(day);onDismiss();}}/>
    {calendar.isPending&&!calendar.error?<AdminLoading>Loading attendance dates…</AdminLoading>:
      calendar.error?<AdminError>Could not load attendance dates. You can still choose a date</AdminError>:
        <Text size="2" color="gray">Orange dates have recorded attendance</Text>}
  </AdminDialog>;
}
export function AttendanceCalendarPicker({day,onChange}:{day:string;onChange:(day:string)=>void}){
  const [open,setOpen]=useState(false),id=useId(),trigger=useRef<HTMLButtonElement>(null);
  return <>
    <AdminButton ref={trigger} size="3" aria-label={'Choose date, '+displayReportDay(day)} aria-haspopup="dialog" onClick={()=>setOpen(true)}>
      <Flex align="center" gap="2"><CalendarIcon/>{displayReportDay(day)}</Flex>
    </AdminButton>
    {open&&<CalendarDialog id={id} selected={day} onDismiss={()=>setOpen(false)} onSelect={onChange} trigger={()=>trigger.current}/>}
  </>;
}
