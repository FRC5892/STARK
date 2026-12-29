import { type ComponentProps } from 'react';
import { FormTextField } from './radix-form.js';
import { studentIdPattern, studentIdLength } from '../src/student-identity.js';

const identityFields={
  externalId:{label:'Student ID',required:true,inputMode:'numeric',pattern:studentIdPattern,minLength:studentIdLength,maxLength:studentIdLength,title:'7 digits',autoComplete:'off'},
  firstName:{label:'First name',required:true,maxLength:100,autoComplete:'given-name'},
  lastName:{label:'Last name',required:true,maxLength:100,autoComplete:'family-name'},
  preferredName:{label:'Preferred first name (optional)',maxLength:100,autoComplete:'nickname'},
} as const;
export type StudentIdentityField=keyof typeof identityFields;
export const studentIdentityFields=['externalId','firstName','lastName','preferredName'] as const;

// One identity field contract for roster editing, enrollment review and public
// enrollment. Staff editing can deliberately override browser autofill.
export function StudentIdentityTextField({field,autoComplete,...props}:Omit<ComponentProps<typeof FormTextField>,'label'|'required'|'pattern'|'minLength'|'maxLength'|'inputMode'|'title'>&{field:StudentIdentityField}) {
  return <FormTextField {...identityFields[field]} {...props} autoComplete={autoComplete}/>;
}
export function EnrollmentIdentityTextField({field,...props}:ComponentProps<typeof StudentIdentityTextField>) {
  return <StudentIdentityTextField field={field} autoComplete={identityFields[field].autoComplete} {...props}/>;
}
