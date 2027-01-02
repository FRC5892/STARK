export const reportSorts=['name','name-desc','recorded-desc','recorded-asc','approved-desc','approved-asc','total-desc','total-asc','pending-desc','pending-asc','participation-desc','participation-asc','date-desc','date-asc'] as const;
export type ReportSort=typeof reportSorts[number];
export const reportSearchMaxLength=201;
// Two decimal places convert to an exact integer count of milliseconds.
export const reportHoursPattern=/^\d{1,6}(?:\.\d{1,2})?$/;
export const reportHoursToMs=(hours:string)=>Math.round(Number(hours)*3_600_000);
export function isReportSort(value:unknown):value is ReportSort {
  return typeof value==='string'&&reportSorts.some(sort=>sort===value);
}

export const dayReportSorts=['name','name-desc','status-asc','status-desc','hours-asc','hours-desc','sessions-asc','sessions-desc'] as const;
export type DayReportSort=typeof dayReportSorts[number];
export function isDayReportSort(value:unknown):value is DayReportSort {
  return typeof value==='string'&&dayReportSorts.some(sort=>sort===value);
}

export const rosterSorts=['name','name-desc','id','id-desc','year','year-desc','status','status-desc'] as const;
export type RosterSort=typeof rosterSorts[number];
export function isRosterSort(value:unknown):value is RosterSort {
  return typeof value==='string'&&rosterSorts.some(sort=>sort===value);
}

// One sort vocabulary for the combined student roster and hours view.
export const studentSorts=[...rosterSorts,...reportSorts.filter(sort=>sort!=='name'&&sort!=='name-desc')] as const;
export type StudentSort=typeof studentSorts[number];
export function isStudentSort(value:unknown):value is StudentSort {
  return typeof value==='string'&&studentSorts.some(sort=>sort===value);
}
