/** The kiosk roster and receipts use the same name-first display. */
export function kioskStudentLabel(name:string|null|undefined,maskedId:unknown) {
  return name??(typeof maskedId==='string'&&/^••••[0-9]{0,4}$/.test(maskedId)?'ID '+maskedId:'Name pending');
}

/** Leave at least two digits hidden, including for unusually short IDs. */
export function maskKioskStudentId(id:string) {
  const visible=Math.min(4,Math.max(0,id.length-2));
  return '••••'+(visible?id.slice(-visible):'');
}
