import {SegmentedControl} from '@radix-ui/themes';
import {type Dispatch,type SetStateAction} from 'react';
import {AdminSectionNavigation} from './admin-controls.js';
import {StudentManagement} from './students.js';
import {EnrollmentManagement} from './enrollment.js';

export type StudentView='students'|'enrollment';

export function StudentWorkspace({accountId,view,navigate,tokens,setTokens}:{
  accountId:string;view:StudentView;navigate:(view:StudentView)=>void;
  tokens:Record<string,string>;setTokens:Dispatch<SetStateAction<Record<string,string>>>;
}){
  return <>
    <AdminSectionNavigation label="Students" value={view} onValueChange={value=>{if(value==='students'||value==='enrollment')navigate(value);}}>
      <SegmentedControl.Item value="students">Roster</SegmentedControl.Item>
      <SegmentedControl.Item value="enrollment">Enrollment</SegmentedControl.Item>
    </AdminSectionNavigation>
    {view==='students'?<StudentManagement accountId={accountId}/>:<EnrollmentManagement tokens={tokens} setTokens={setTokens}/>}
  </>;
}
