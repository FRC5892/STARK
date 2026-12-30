/** IDs are exactly seven decimal digits, kept as strings; leading zeroes are significant. */
export const studentIdLength=7;
export const studentIdPattern='[0-9]{'+studentIdLength+'}';
export const studentIdMaxLength=studentIdLength;
/** Kiosk draft may retain invalid oversized input so it is rejected whole, never truncated. */
export const kioskEntryMaxLength=64;
export const studentIdMaskPrefix='••••';
export const studentIdVisibleDigits=4;
export const studentIdHiddenMinimum=2;
const validId=new RegExp('^'+studentIdPattern+'$');
const maskedId=new RegExp('^'+studentIdMaskPrefix+'[0-9]{0,'+studentIdVisibleDigits+'}$');

export function isStudentId(value:unknown):value is string {
  return typeof value==='string'&&value.length<=studentIdMaxLength&&validId.test(value);
}

type NameFields={firstName:string|null;lastName:string|null;preferredName?:string|null};
export function officialStudentName(student:NameFields) {
  return [student.firstName?.trim(),student.lastName?.trim()].filter(Boolean).join(' ');
}
export function displayStudentName(student:NameFields) {
  return officialStudentName({...student,firstName:student.preferredName?.trim()||student.firstName});
}

/** Only use the unmasked fallback in already-authorized roster/reports. */
export function adminStudentLabel(student:NameFields&{externalId:string}) {
  return displayStudentName(student)||'ID '+student.externalId;
}

/** Leave at least two digits hidden, including for unusually short IDs. */
export function maskStudentId(id:string) {
  const visible=Math.min(studentIdVisibleDigits,Math.max(0,id.length-studentIdHiddenMinimum));
  return studentIdMaskPrefix+(visible?id.slice(-visible):'');
}

/** The kiosk never substitutes a full ID for an absent name. */
export function kioskStudentLabel(name:string|null|undefined,masked:unknown) {
  return name??(typeof masked==='string'&&maskedId.test(masked)?'ID '+masked:'Name pending');
}

// A graduation year is a verification clue, not an identity by itself.
// Compare official/preferred names conservatively, without case or spacing.
const normalizeName=(value:string)=>value.trim().normalize('NFKC').toLocaleLowerCase('en-US').replace(/\s+/g,' ');
export function similarStudentName(a:NameFields,b:NameFields){
  if(!a.lastName||!b.lastName||normalizeName(a.lastName)!==normalizeName(b.lastName))return false;
  const names=[a.firstName,a.preferredName].filter((v):v is string=>Boolean(v?.trim())).map(normalizeName);
  return [b.firstName,b.preferredName].some(v=>Boolean(v?.trim())&&names.includes(normalizeName(v!)));
}
export function potentialIdReuse(a:NameFields&{graduationYear:number|null},b:NameFields&{graduationYear:number|null}){
  return Boolean(a.firstName&&a.lastName&&b.firstName&&b.lastName&&a.graduationYear!==null&&b.graduationYear!==null&&
    a.graduationYear!==b.graduationYear&&!similarStudentName(a,b));
}
