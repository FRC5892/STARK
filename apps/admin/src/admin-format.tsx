import { Text } from '@radix-ui/themes';

// Shared Admin display formats. Meeting days are Central calendar dates
// (YYYY-MM-DD), so format them as UTC dates, never as local instants.
const centralZone='America/Chicago';
const dayFormat=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'short',day:'numeric',year:'numeric'});
const hoursFormat=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const centralTimeFormat=new Intl.DateTimeFormat('en-US',{timeZone:centralZone,hour:'numeric',minute:'2-digit'});
const localRecentFormat=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const localOlderFormat=new Intl.DateTimeFormat(undefined,{year:'2-digit',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const localFullFormat=new Intl.DateTimeFormat(undefined,{year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric',second:'numeric'});
const centralDateTimeFormat=new Intl.DateTimeFormat('en-US',{timeZone:centralZone,month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});

export const displayReportDay=(iso:string)=>dayFormat.format(new Date(iso+'T00:00:00Z'));
export const displayDayRange=(from:string,to:string)=>displayReportDay(from)+' – '+displayReportDay(to);
export const formatReportHours=(ms:number)=>hoursFormat.format(ms/3_600_000);

// "1 meeting", "3 meetings". Pass the plural when it isn't singular + s.
export const countLabel=(count:number,singular:string,plural=singular+'s')=>count+' '+(count===1?singular:plural);

// Keep section labels stable, including when zero or a filtered count is known.
// Omit the count on loading and error rather than implying an empty list.
export const countedTitle=(title:string,count?:number|string)=>count===undefined?title:title+' · '+count;

// Keep dates and clock times indivisible, with an ordinary break opportunity
// between them. Preserve the existing locale, punctuation, and timezone.
function timestampParts(format:Intl.DateTimeFormat,date:Date){
  const parts=format.formatToParts(date);
  const clockStart=parts.findIndex(part=>part.type==='hour'||part.type==='dayPeriod');
  const hasDate=parts.some(part=>part.type==='day');
  const join=(items:typeof parts)=>items.map(part=>part.value).join('');
  if(!hasDate||clockStart<1)return {date:'',separator:'',clock:join(parts)};
  const boundary=parts[clockStart-1]?.type==='literal'?clockStart-1:clockStart;
  // Keep punctuation with the date instead of starting the next line with it.
  const literal=join(parts.slice(boundary,clockStart));
  const punctuation=/^[,،]+/.exec(literal)?.[0]??'';
  return {date:join(parts.slice(0,boundary))+punctuation,separator:literal.slice(punctuation.length),clock:join(parts.slice(clockStart))};
}

function FormattedTimestamp({value,format}:{value:string;format:Intl.DateTimeFormat}){
  const parts=timestampParts(format,new Date(value));
  return <time dateTime={value}>{parts.date&&<Text wrap="nowrap">{parts.date}</Text>}{parts.separator}<Text wrap="nowrap">{parts.clock}</Text></time>;
}

export function ReportDate({value}:{value:string}){
  return <Text wrap="nowrap">{displayReportDay(value)}</Text>;
}

export function AdminTimestamp({value,full=false}:{value:string;full?:boolean}){
  const date=new Date(value);
  const format=full?localFullFormat:date.getFullYear()===new Date().getFullYear()?localRecentFormat:localOlderFormat;
  return <FormattedTimestamp value={value} format={format}/>;
}

// A Central clock time, optionally with its month and day.
export function CentralTime({value,withDate=false}:{value:string;withDate?:boolean}){
  return <FormattedTimestamp value={value} format={withDate?centralDateTimeFormat:centralTimeFormat}/>;
}
