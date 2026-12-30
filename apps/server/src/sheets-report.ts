import {createHash} from 'node:crypto';
import type {PublishTarget} from './sheets-publisher.js';
import type {SeasonalSnapshot} from './sheets-snapshot.js';

type Value=string|number|{formula:string};
export type ReportSeason={label:string;from:string;to:string;rosterTitle:string;dailyTitle:string;state:'Sample'|'Active'|'Archived'};
export const sampleTabTitles={roster:'Read only - Sample roster',daily:'Read only - Sample daily hours',index:'Read only - Sample seasons',report:'Sample Hours report'};
export type ReportPlan={stable?:boolean;live?:boolean;reportId:number;reportTitle:string;indexId:number;indexTitle:string;ownership:string;seasons:ReportSeason[];defaultSeason:string};
export const liveSeasonTitles=(label:string)=>({roster:'Read only - '+label+' Roster',daily:'Read only - '+label+' Daily hours'});
const digest=(value:string)=>createHash('sha256').update(value).digest('hex');
const serial=(day:string)=>Date.parse(day+'T00:00:00Z')/86_400_000+25569;
const quote=(s:string)=>"'"+s.replaceAll("'","''")+"'";
const formula=(s:string)=>({formula:s});
const cell=(v:Value)=>({userEnteredValue:typeof v==='object'?{formulaValue:v.formula}:typeof v==='number'?{numberValue:v}:{stringValue:v}});

// Stable and separate from both live tabs and the previous synthetic pair.
// A sample revision gets its own report/index, so older rehearsals are intact.
export function sampleReportPlan(t:PublishTarget,s:SeasonalSnapshot):ReportPlan{
  const used=new Set([t.rosterTabId,t.dailyHoursTabId]);
  const next=(kind:string)=>{
    let id=(parseInt(digest('stark-sample-report-v1:'+t.seasonId+':'+kind).slice(0,8),16)&0x7fffffff)||1;
    while(used.has(id))id=id===2147483647?1:id+1;
    used.add(id);return id;
  };
  const stable=t.layout==='stable-sample';
  return {...(stable?{stable:true}:{}),reportId:next('report'),reportTitle:stable?sampleTabTitles.report:t.seasonLabel+' Hours report',indexId:next('index'),indexTitle:stable?sampleTabTitles.index:t.seasonLabel+' Seasons',
    ownership:t.seasonId+':report-v1',defaultSeason:t.seasonLabel,
    seasons:[{label:t.seasonLabel,from:s.from,to:s.to,rosterTitle:stable?sampleTabTitles.roster:t.seasonLabel+' Roster',dailyTitle:stable?sampleTabTitles.daily:t.seasonLabel+' Daily hours',state:'Sample'}]};
}
// The real workbook has one persistent, staff-editable report and one
// protected season index, independent of season names and dates. A different
// connection never adopts an existing report or archive by title.
export function liveReportPlan(connectionId:string,seasons:ReportSeason[],defaultSeason:string):ReportPlan{
  const makeId=(kind:string)=>(parseInt(digest('stark-live-report-v1:'+connectionId+':'+kind).slice(0,8),16)&0x7fffffff)||1;
  const reportId=makeId('report'),indexId=makeId('index');
  if(reportId===indexId)throw new Error('Report identity collision');
  const ordered=[...seasons].sort((a,b)=>a.from.localeCompare(b.from)||a.label.localeCompare(b.label,'en'));
  return {stable:true,live:true,reportId,indexId,reportTitle:'Hours report',indexTitle:'Read only - Seasons',
    ownership:connectionId+':live-report-v1',seasons:ordered,defaultSeason};
}
export function reportIndex(plan:ReportPlan){
  const rows: (string|number)[][]=[...(plan.stable?[['Read only: STARK updates season dates and tab references. Enter reporting dates on '+(plan.live?'Hours report':'Sample Hours report')+'.']]:[]),['Season','From','To','Roster tab','Daily hours tab','State'],
    ...plan.seasons.map(s=>[s.label,serial(s.from),serial(s.to),s.rosterTitle,s.dailyTitle,s.state])];
  return {id:plan.indexId,title:plan.indexTitle,ownership:plan.ownership+':index',columns:6,rows,
    marker:digest(JSON.stringify([plan.ownership,plan.indexId,plan.indexTitle,plan.stable&&!plan.live?'stable-sample-index-v1':rows]))};
}
const dateFormat={numberFormat:{type:'DATE',pattern:'yyyy-mm-dd'}};
const numberFormat={numberFormat:{type:'NUMBER',pattern:'0.00'}};
const textFormat={numberFormat:{type:'TEXT',pattern:'@'}};
const range=(sheetId:number,startRowIndex:number,endRowIndex:number,startColumnIndex:number,endColumnIndex:number)=>
  ({sheetId,startRowIndex,endRowIndex,startColumnIndex,endColumnIndex});
const format=(r:ReturnType<typeof range>,userEnteredFormat:unknown,fields:string)=>({repeatCell:{range:r,cell:{userEnteredFormat},fields}});
const rowsRequest=(sheetId:number,rows:Value[][])=>({updateCells:{start:{sheetId,rowIndex:0,columnIndex:0},
  rows:rows.map(row=>({values:row.map(cell)})),fields:'userEnteredValue'}});
const addSheet=(sheetId:number,title:string,rowCount:number,columnCount:number,frozenRowCount:number)=>({addSheet:{properties:{sheetId,title,gridProperties:{rowCount,columnCount,frozenRowCount}}}});
const metadata=(sheetId:number,key:string,value:string)=>({createDeveloperMetadata:{developerMetadata:{metadataKey:key,metadataValue:value,visibility:'PROJECT',location:{sheetId}}}});
const dateValidation=(id:number)=>({setDataValidation:{range:range(id,2,4,1,2),rule:{condition:{type:'DATE_IS_VALID'},strict:true}}});

// The report is initially populated once. All student IDs and tab aliases
// come from literal cells; only application-owned formula strings can execute.
export function starterReportRequests(plan:ReportPlan,email:string,includeIndex=true){
  const index=reportIndex(plan),ir=quote(index.title),id=plan.reportId;
  const firstIndexRow=plan.stable?3:2,firstDataRow=plan.stable?6:5;
  const lookup=(column:number)=>`VLOOKUP($B$2,${ir}!$A$${firstIndexRow}:$F${plan.stable&&!plan.live?'$'+firstIndexRow:''},${column},FALSE)`;
  const indirect=(column:number,ref:string)=>`INDIRECT("'"&SUBSTITUTE(${lookup(column)},"'","''")&"'!${ref}")`;
  const roster=indirect(4,`A${firstDataRow}:${plan.live?'G':'F'}`),daily=indirect(5,`A${firstDataRow}:${plan.live?'D':'C'}`),dailyDates=indirect(5,`B${firstDataRow}:B`);
  const status=`=IF(OR($B$2="",IFERROR(ISNA(${lookup(2)}),TRUE)),"Choose a listed season",IFERROR(IF(AND(ISNUMBER($B$3),ISNUMBER($B$4),$B$3=INT($B$3),$B$4=INT($B$4),$B$3<=$B$4,$B$3>=${lookup(2)},$B$4<=${lookup(3)}),"Ready","Choose valid dates within the season"),"Choose valid dates within the season"))`;
  // Count numeric dates, not the height of a FILTER result. With no match
  // FILTER returns a single error cell, which ROWS may count as one.
  const out=`=IF($B$6<>"Ready","",IFERROR(LET(rosterRows,${roster},dailyRows,${daily},IF(COUNTA(INDEX(rosterRows,0,1))=0,"No students for these dates",LET(selectedRoster,FILTER(rosterRows,INDEX(rosterRows,0,1)<>""),studentIDs,INDEX(selectedRoster,0,${plan.live?7:1}),dailyIDs,INDEX(dailyRows,0,${plan.live?4:1}),meetingDates,INDEX(dailyRows,0,2),creditedHours,INDEX(dailyRows,0,3),matches,MAP(studentIDs,LAMBDA(studentID,IFNA(COUNT(FILTER(meetingDates,ARRAYFORMULA(EXACT(dailyIDs,studentID)),meetingDates>=$B$3,meetingDates<=$B$4)),0))),totals,MAP(studentIDs,LAMBDA(studentID,IFNA(SUM(FILTER(creditedHours,ARRAYFORMULA(EXACT(dailyIDs,studentID)),meetingDates>=$B$3,meetingDates<=$B$4)),0))),IFNA(FILTER(HSTACK(${plan.live?'CHOOSECOLS(selectedRoster,1,2,3,4,5,6)':'selectedRoster'},totals),(INDEX(selectedRoster,0,6)="Active")+(matches>0)),"No students for these dates")))),"Report unavailable; check the selected season tabs"))`;
  const reportRows:Value[][]=[
    ['Hours report',...(plan.stable?['Choose a season, then enter From and To dates directly in B3 and B4. Replace the default formulas to choose a range.']:[])],['Season',plan.defaultSeason],['From',formula(`=IFERROR(${lookup(2)},"")`)],
    ['To',formula(`=IFERROR(MAX(${lookup(2)},MIN(${lookup(3)},MAX(${dailyDates}))),"")`)],
    ['Last synced (Central)',formula(`=IFERROR(${lookup(6)}&" • "&${indirect(4,plan.stable?'B4':'B3')},"Not available")`)],
    ['Range',formula(status)],[plan.stable?'Change dates here, not on the read-only tabs':'Change Season, From and To to calculate totals'],
    ['Student ID','First name','Last name','Preferred name','Graduation year','Status','Total hours'],
    [formula(out)]
  ];
  const indexRows=Math.max(100,index.rows.length);
  return [
    ...(includeIndex?[addSheet(index.id,index.title,indexRows,index.columns,plan.stable?2:1),
    metadata(index.id,'stark.season.dataset',index.ownership),
    metadata(index.id,'stark.snapshot',index.marker),
    {addProtectedRange:{protectedRange:{range:{sheetId:index.id},description:'STARK managed season lookup',warningOnly:false,editors:{users:[email]}}}},
    rowsRequest(index.id,index.rows),
    format(range(index.id,firstIndexRow-1,indexRows,1,3),dateFormat,'userEnteredFormat.numberFormat'),
    format(range(index.id,firstIndexRow-2,firstIndexRow-1,0,6),{textFormat:{bold:true}},'userEnteredFormat.textFormat.bold'),
    ...(plan.stable?[format(range(index.id,0,1,0,1),{textFormat:{bold:true},wrapStrategy:'WRAP'},'userEnteredFormat.textFormat.bold,userEnteredFormat.wrapStrategy'),
      {updateDimensionProperties:{range:{sheetId:index.id,dimension:'COLUMNS',startIndex:0,endIndex:1},properties:{pixelSize:260},fields:'pixelSize'}},
      {updateDimensionProperties:{range:{sheetId:index.id,dimension:'ROWS',startIndex:0,endIndex:1},properties:{pixelSize:76},fields:'pixelSize'}}]:[])]:[]),
    addSheet(id,plan.reportTitle,1000,7,8),
    metadata(id,'stark.season.dataset',plan.ownership+':report'),
    rowsRequest(id,reportRows),
    {setDataValidation:{range:range(id,1,2,1,2),rule:{condition:{type:'ONE_OF_RANGE',values:[{userEnteredValue:`=${ir}!$A$${firstIndexRow}:$A${plan.stable&&!plan.live?'$'+firstIndexRow:''}`}]},strict:true,showCustomUi:true}}},
    dateValidation(id),
    format(range(id,2,4,1,2),dateFormat,'userEnteredFormat.numberFormat'),
    format(range(id,8,1000,0,1),textFormat,'userEnteredFormat.numberFormat'),
    format(range(id,8,1000,6,7),numberFormat,'userEnteredFormat.numberFormat'),
    format(range(id,7,8,0,7),{textFormat:{bold:true}},'userEnteredFormat.textFormat.bold'),
    format(range(id,0,1,0,2),{textFormat:{bold:true,fontSize:14}},'userEnteredFormat.textFormat'),
    ...(plan.stable?[format(range(id,0,1,1,2),{wrapStrategy:'WRAP'},'userEnteredFormat.wrapStrategy'),{updateDimensionProperties:{range:{sheetId:id,dimension:'ROWS',startIndex:0,endIndex:1},properties:{pixelSize:80},fields:'pixelSize'}}]:[]),
    {updateDimensionProperties:{range:{sheetId:id,dimension:'COLUMNS',startIndex:0,endIndex:1},properties:{pixelSize:190},fields:'pixelSize'}},
    {updateDimensionProperties:{range:{sheetId:id,dimension:'COLUMNS',startIndex:1,endIndex:2},properties:{pixelSize:250},fields:'pixelSize'}},
    {updateDimensionProperties:{range:{sheetId:id,dimension:'COLUMNS',startIndex:2,endIndex:7},properties:{pixelSize:135},fields:'pixelSize'}},
  ];
}

// The stable sample index is management-only and always has one season.
export function refreshSampleIndexRequests(plan:ReportPlan){
  const index=reportIndex(plan);
  return [rowsRequest(index.id,index.rows)];
}

// Rewrite only the owned protected lookup, clearing obsolete rows. Keep the
// staff-authored report, selected season, dates and custom formulas untouched.
export function refreshLiveIndexRequests(plan:ReportPlan,rowCount:number,markerMetadataId:number){
  const index=reportIndex(plan);
  const nextRows=Math.max(rowCount,index.rows.length);
  return [
    ...(nextRows!==rowCount?[{updateSheetProperties:{properties:{sheetId:index.id,gridProperties:{rowCount:nextRows}},fields:'gridProperties.rowCount'}}]:[]),
    {updateCells:{range:range(index.id,0,nextRows,0,index.columns),rows:index.rows.map(row=>({values:row.map(cell)})),fields:'userEnteredValue'}},
    {updateDeveloperMetadata:{dataFilters:[{developerMetadataLookup:{metadataId:markerMetadataId}}],developerMetadata:{metadataValue:index.marker},fields:'metadataValue'}},
    format(range(index.id,2,nextRows,1,3),dateFormat,'userEnteredFormat.numberFormat'),
  ];
}
