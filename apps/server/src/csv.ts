// Quote CSV text, neutralize formula-like prefixes, and preserve a literal
// leading apostrophe so a STARK roster export can be imported unchanged.
const formulaStart=/^(?:[\t\r\n]|\s*[=+@\-＝＋＠－])/u;
export function csvTextCell(value:string):string {
  const safe=formulaStart.test(value)||value.startsWith("'")?"'"+value:value;
  return '"'+safe.replaceAll('"','""')+'"';
}
export function decodeCsvText(value:string):string {
  return value.startsWith("'")&&(value[1]==="'"||formulaStart.test(value.slice(1)))?value.slice(1):value;
}
