// Calendar-only dates are never converted through the device timezone.
export function isCalendarMonth(value:unknown):value is string{
  return typeof value==='string'&&/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(value);
}
export function calendarMonthBounds(month:string){
  if(!isCalendarMonth(month))throw new Error('Invalid calendar month');
  const first=new Date(month+'-01T00:00:00Z');
  const last=new Date(first);
  last.setUTCMonth(last.getUTCMonth()+1,0);
  return {from:month+'-01',to:month+'-'+String(last.getUTCDate()).padStart(2,'0'),leadingDays:first.getUTCDay(),days:last.getUTCDate()};
}
export function shiftCalendarMonth(month:string,amount:number):string|null{
  if(!isCalendarMonth(month))return null;
  const date=new Date(month+'-01T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth()+amount);
  const result=date.toISOString().slice(0,7);
  return isCalendarMonth(result)?result:null;
}
