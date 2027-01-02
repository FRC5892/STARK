import {adminRoleLabels,type AdminRole} from './role-labels.js';

const actions:Record<string,string>={
  ID_RELEASED:'Student ID reassigned',ENROLLMENT_APPROVED:'Student enrolled',ENROLLMENT_UPDATED:'Enrollment details updated',
  CREATED:'Student added',UPDATED:'Student details updated',REACTIVATED:'Student activated',DEACTIVATED:'Student made inactive',
  USER_REACTIVATED:'User activated',USER_DEACTIVATED:'User disabled',
  GOOGLE_IDENTITY_BOUND:'First Google sign-in',INITIAL_ADMIN_BOOTSTRAPPED:'First System Admin added',
  ADMIN_APPROVED:'User approved',ADMIN_INVITED:'User invited',ROLE_UPDATED:'Role updated',
  KIOSK_REGISTERED:'Kiosk added',KIOSK_RENAMED:'Kiosk renamed',
  KIOSK_ACTIVATED:'Kiosk activated',KIOSK_ACTIVATION_CLOSED:'Kiosk disabled',KIOSK_REVOKED:'Kiosk revoked',
  KIOSK_TEST_STARTED:'Test mode started',KIOSK_TEST_ENDED:'Test mode ended',
};

function isRole(value:string):value is AdminRole {
  return Object.hasOwn(adminRoleLabels,value);
}

export function historyActionLabel(action:string):string {
  const code=action.toUpperCase();
  if(Object.hasOwn(actions,code))return actions[code]!;
  const added=/^USER_ADDED_(.+)$/.exec(code);
  if(added&&isRole(added[1]!))return `User added as ${adminRoleLabels[added[1]!]}`;
  const role=/^USER_ROLE_(.+)_TO_(.+)$/.exec(code);
  if(role&&isRole(role[1]!)&&isRole(role[2]!))return `Role changed from ${adminRoleLabels[role[1]!]} to ${adminRoleLabels[role[2]!]}`;
  // Legacy/unknown actions should remain identifiable rather than disappear.
  const words=action.replaceAll('_',' ').toLowerCase();
  return words.charAt(0).toUpperCase()+words.slice(1);
}

export function kioskHistoryDetails(action:string,detail:string|null):string|{expiresAt:string}|null {
  if(!detail)return null;
  switch(action.toUpperCase()){
    case 'KIOSK_ACTIVATED':
      // The activation ID is retained in the audit record, not useful in the UI.
      return null;
    case 'KIOSK_ACTIVATION_CLOSED':
      if(detail.startsWith('maintenance: '))return null;
      if(detail.startsWith('revoked: '))return 'Kiosk access revoked';
      break;
    case 'KIOSK_RENAMED':
      try{
        const names:unknown=JSON.parse(detail);
        if(names&&typeof names==='object'&&'from' in names&&'to' in names&&typeof names.from==='string'&&typeof names.to==='string')
          return `${names.from} → ${names.to}`;
      }catch{/* Keep older details readable below. */}
      break;
    case 'KIOSK_TEST_STARTED':
      if(detail.startsWith('Expires ')){
        const date=new Date(detail.slice(8));
        if(Number.isFinite(date.getTime()))return {expiresAt:date.toISOString()};
      }
      break;
  }
  return detail;
}

export function studentHistoryValue(field:string,value:unknown):string {
  if(field==='active'&&typeof value==='boolean')return value?'Active':'Inactive';
  return value==null?'Not set':String(value);
}
