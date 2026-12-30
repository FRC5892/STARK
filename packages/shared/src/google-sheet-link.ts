// Accept only direct Google Sheets workbook links; ignore query and fragment.
export const googleSheetWorkbookId=(value:string):string|null=>{
  try{
    const url=new URL(value);
    if(url.origin!=='https://docs.google.com'||url.username||url.password)return null;
    return /^\/spreadsheets\/d\/([A-Za-z0-9_-]{1,200})(?:\/edit)?\/?$/.exec(url.pathname)?.[1]??null;
  }catch{return null;}
};
