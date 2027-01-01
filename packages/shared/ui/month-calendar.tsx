import {Box,Button,Flex,Grid,IconButton,Text} from '@radix-ui/themes';
import {calendarMonthBounds,shiftCalendarMonth} from '../src/calendar.js';

const dateLabel=new Intl.DateTimeFormat('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric',timeZone:'UTC'});
const monthLabel=new Intl.DateTimeFormat('en-US',{month:'long',year:'numeric',timeZone:'UTC'});
const weekdays=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];

export function CalendarIcon({size=18,className}:{size?:number;className?:string}={}){
  return <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M7.5 3v4m9-4v4m-13 3h17"/>
  </svg>;
}
function MonthArrow({forward}:{forward:boolean}){
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={forward?'m9 6 6 6-6 6':'m15 6-6 6 6 6'}/></svg>;
}

// A date picker rather than a date range form. The caller supplies optional
// markers; the component owns the grid, navigation and accessible day labels.
export function MonthCalendar({month,selected,marked,onMonthChange,onSelect,markerLabel='Attendance recorded'}:{
  month:string;selected:string;marked:ReadonlySet<string>;onMonthChange:(month:string)=>void;onSelect:(date:string)=>void;markerLabel?:string;
}){
  const {leadingDays,days}=calendarMonthBounds(month);
  const previous=shiftCalendarMonth(month,-1),next=shiftCalendarMonth(month,1);
  return <Flex direction="column" gap="3">
    <Flex align="center" justify="between" gap="2">
      <IconButton variant="soft" color="gray" size="3" type="button" aria-label="Previous month" disabled={!previous} onClick={()=>previous&&onMonthChange(previous)}><MonthArrow forward={false}/></IconButton>
      <Text weight="bold" aria-live="polite">{monthLabel.format(new Date(month+'-01T00:00:00Z'))}</Text>
      <IconButton variant="soft" color="gray" size="3" type="button" aria-label="Next month" disabled={!next} onClick={()=>next&&onMonthChange(next)}><MonthArrow forward/></IconButton>
    </Flex>
    <Grid columns="repeat(7,minmax(0,1fr))" gap="1" role="group" aria-label="Calendar dates">
      {weekdays.map(day=><Text key={day} size="1" color="gray" align="center" aria-hidden="true">{day}</Text>)}
      {Array.from({length:leadingDays},(_,i)=><Box key={'blank-'+i} aria-hidden="true"/>)}
      {Array.from({length:days},(_,i)=>{
        const date=month+'-'+String(i+1).padStart(2,'0');
        const isMarked=marked.has(date),isSelected=date===selected;
        // Selected marked dates use the same orange fill as the other
        // accent controls; outlined markers and selected gray days keep
        // Radix's high-contrast labels.
        return <Button key={date} type="button" size="2" variant={isSelected?'solid':isMarked?'outline':'soft'}
          color={isMarked?'orange':'gray'} highContrast={isMarked!==isSelected}
          aria-label={dateLabel.format(new Date(date+'T00:00:00Z'))+(isMarked?', '+markerLabel:'')}
          aria-pressed={isSelected} onClick={()=>onSelect(date)}>{i+1}</Button>;
      })}
    </Grid>
  </Flex>;
}
