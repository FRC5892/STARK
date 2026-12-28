import { Box } from '@radix-ui/themes';
import { type ComponentProps } from 'react';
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
    <svg className="attendance-report-date-icon" width="16" height="16" viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round"
      strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect x="3.5" y="5" width="17" height="15.5" rx="2"/>
      <path d="M7.5 3v4m9-4v4m-13 3h17"/>
    </svg>
  </Box>;
}
