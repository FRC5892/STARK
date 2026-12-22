// Quote text fields and neutralize spreadsheet formulas before producing a CSV.
export function csvTextCell(value:string):string {
  const safe=/^[\s\uFEFF]*[=+\-@]/u.test(value)||/^[\t\r\n]/.test(value)?"'"+value:value;
  return '"'+safe.replaceAll('"','""')+'"';
}
