/** IDs are exactly seven decimal digits, kept as strings; leading zeroes are significant. */
export const studentIdLength=7;
export const studentIdPattern='[0-9]{'+studentIdLength+'}';
export const studentIdMaxLength=studentIdLength;
/** Kiosk entry accepts longer scanner input so a long scan is rejected whole, never truncated. */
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
