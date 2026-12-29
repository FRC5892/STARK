import { csvTextCell, decodeCsvText } from './csv.js';

const names = ['Student ID','First name','Last name','Preferred name','Graduation year','Active'] as const;
const MAX_ROWS=250;

export class RosterCsvValidationError extends Error {}

/**
 * Comparison key for IDs that differ only by leading zeros. Spreadsheet apps
 * such as Excel turn 001234 into 1234 when a roster export is opened and saved.
 * Identity still uses the exact string; this only flags likely accidents.
 */
export function leadingZeroKey(id:string){
  return id.replace(/^0+(?=[0-9])/u,'');
}

// Strict comma-separated quoting, LF/CRLF, optional UTF-8 BOM.
function parse(source:string) {
  const rows:string[][]=[];
  let row:string[]=[], value='', state:'start'|'plain'|'quoted'|'closed'='start';
  const field=()=>{row.push(value);value='';state='start';};
  const line=()=>{field();if(row.some(Boolean))rows.push(row);row=[];};
  for(let i=0;i<source.length;i++){
    const c=source[i];
    if(state==='quoted'){
      if(c!=='"') value+=c;
      else if(source[i+1]==='"'){value+='"';i++;}
      else state='closed';
    }else if(c===',') field();
    else if(c==='\r'||c==='\n'){
      if(c==='\r'&&source[i+1]==='\n')i++;
      line();
      if(rows.length>MAX_ROWS+1) throw new RosterCsvValidationError('Choose a CSV with no more than 250 student rows');
    }else if(c==='"'&&state==='start')state='quoted';
    else if(c==='"'||state==='closed')throw new RosterCsvValidationError('Check the quotation marks in the CSV file');
    else {value+=c;state='plain';}
  }
  if(state==='quoted')throw new RosterCsvValidationError('A quotation mark is missing in the CSV file');
  if(row.length||state!=='start')line();
  return rows;
}

export function parseRosterCsv(source:string){
  const rows=parse(source.replace(/^\uFEFF/u,''));
  const header=rows.shift()?.map(cell=>cell.trim().toLowerCase())??[];
  if(header.length<3||new Set(header).size!==header.length||header.some(h=>!names.some(n=>n.toLowerCase()===h))||
    names.slice(0,3).some(n=>!header.includes(n.toLowerCase())))throw new RosterCsvValidationError('Use Student ID, First name, Last name, and optionally Preferred name, Graduation year, Active as headers');
  if(!rows.length||rows.length>MAX_ROWS)throw new RosterCsvValidationError('Use between 1 and 250 student rows');
  return rows.map((row,index)=>{
    const get=(column:typeof names[number])=>row[header.indexOf(column.toLowerCase())]?.trim()??'';
    const active=get('Active').toLowerCase();
    const year=get('Graduation year');
    const safeName=(key:typeof names[number])=>decodeCsvText(get(key));
    return {row:index+1, malformed:row.length!==header.length||
      [get('First name'),get('Last name'),get('Preferred name')].some(v=>[...v].some(char=>char.charCodeAt(0)<32||char.charCodeAt(0)===127)),
      data:{externalId:get('Student ID'),firstName:safeName('First name'),lastName:safeName('Last name'),
        preferredName:safeName('Preferred name')||null,graduationYear:year?(/^[0-9]{4}$/.test(year)?Number(year):NaN):null,
        active:!active||active==='true'?true:active==='false'?false:null}};
  });
}

export function rosterCsv(students:readonly {externalId:string;firstName:string|null;lastName:string|null;preferredName:string|null;graduationYear:number|null;active:boolean}[]){
  return [names.join(','),...students.map(s=>[s.externalId,s.firstName??'',s.lastName??'',s.preferredName??'',
    s.graduationYear?.toString()??'',String(s.active)].map(csvTextCell).join(','))].join('\r\n')+'\r\n';
}
