// Shared Admin display formats. Meeting days are Central calendar dates
// (YYYY-MM-DD), so format them as UTC dates, never as local instants.
const centralZone='America/Chicago';
const dayFormat=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',month:'short',day:'numeric',year:'numeric'});
const hoursFormat=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const centralTimeFormat=new Intl.DateTimeFormat('en-US',{timeZone:centralZone,hour:'numeric',minute:'2-digit'});
const centralDateTimeFormat=new Intl.DateTimeFormat('en-US',{timeZone:centralZone,month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});

export const displayReportDay=(iso:string)=>dayFormat.format(new Date(iso+'T00:00:00Z'));
export const displayDayRange=(from:string,to:string)=>displayReportDay(from)+' – '+displayReportDay(to);
export const formatReportHours=(ms:number)=>hoursFormat.format(ms/3_600_000);

// "1 meeting", "3 meetings". Pass the plural when it isn't singular + s.
export const countLabel=(count:number,singular:string,plural=singular+'s')=>count+' '+(count===1?singular:plural);

// Keep section labels stable, including when zero or a filtered count is known.
// Omit the count on loading and error rather than implying an empty list.
export const countedTitle=(title:string,count?:number|string)=>count===undefined?title:title+' · '+count;

// A Central clock time, optionally with its month and day.
export function CentralTime({value,withDate=false}:{value:string;withDate?:boolean}){
  return <time dateTime={value}>{(withDate?centralDateTimeFormat:centralTimeFormat).format(new Date(value))}</time>;
}
