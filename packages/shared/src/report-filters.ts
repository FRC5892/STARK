export const reportSorts=['name','total-desc','total-asc','participation-desc','participation-asc','date-desc','date-asc'] as const;
export type ReportSort=typeof reportSorts[number];
export const reportSearchMaxLength=201;
// Two decimal places convert to an exact integer count of milliseconds.
export const reportHoursPattern=/^\d{1,6}(?:\.\d{1,2})?$/;
export const reportHoursToMs=(hours:string)=>Math.round(Number(hours)*3_600_000);
export function isReportSort(value:unknown):value is ReportSort {
  return typeof value==='string'&&reportSorts.some(sort=>sort===value);
}
