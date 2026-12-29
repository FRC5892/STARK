import { Box } from '@radix-ui/themes';
import { type ComponentProps } from 'react';
import {CalendarIcon} from '../../../packages/shared/ui/month-calendar.js';
import { AdminTextField } from './admin-controls.js';

export type ReportRange={from:string;to:string};
const centralDay=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'});
export function defaultRange():ReportRange {
  const parts=centralDay.formatToParts(new Date());
  const value=(kind:string)=>parts.find(part=>part.type===kind)?.value;
  const month=`${value('year')}-${value('month')}`;
  return {from:month+'-01',to:month+'-'+value('day')};
}

export function validDate(value:unknown):value is string {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.startsWith('0000-'))return false;
  const date=new Date(value+'T00:00:00Z');
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
}

export function validStoredRange(value:unknown):value is ReportRange {
  if(!value||typeof value!=='object')return false;
  const range=value as Partial<ReportRange>;
  return validDate(range.from)&&validDate(range.to)&&range.from<=range.to;
}

export function ReportDateField(props:Pick<ComponentProps<typeof AdminTextField>,'label'|'value'|'onChange'|'disabled'>) {
  return <Box position="relative" className="admin-date-field">
    <AdminTextField {...props} type="date" required/>
    <CalendarIcon size={16} className="attendance-report-date-icon"/>
  </Box>;
}

const reportDayDisplay=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'short',day:'numeric',year:'numeric'});
const reportHoursDisplay=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
export const displayReportDay=(iso:string)=>reportDayDisplay.format(new Date(iso+'T00:00:00Z'));
export const formatReportHours=(ms:number)=>reportHoursDisplay.format(ms/3_600_000);
