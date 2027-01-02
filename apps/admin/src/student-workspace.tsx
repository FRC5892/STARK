import {Flex, SegmentedControl} from '@radix-ui/themes';
import {useState} from 'react';
import {AdminPageText,AdminPendingCountBadge,AdminSectionNavigation} from './admin-controls.js';
import {StudentManagement} from './students.js';
import {EnrollmentManagement, useOpenEnrollments} from './enrollment.js';

export type StudentView='students'|'enrollment';

export function StudentWorkspace({accountId,view,navigate}:{
  accountId:string;view:StudentView;navigate:(view:StudentView)=>void;
}){
  const summary=useOpenEnrollments(true);
  const pending=summary.isError?0:summary.data?.pendingReviewCount??0;
  // Session links are only returned on creation/replacement. Keep them in
  // memory within this authorized workspace, even while switching to Roster.
  const [tokens,setTokens]=useState<Record<string,string>>({});
  return <>
    <AdminSectionNavigation label="Students" value={view} onValueChange={value=>{if(value==='students'||value==='enrollment')navigate(value);}}>
      <SegmentedControl.Item value="students">Roster</SegmentedControl.Item>
      <SegmentedControl.Item value="enrollment" aria-label={pending?'Enrollment, '+pending+' pending '+(pending===1?'review':'reviews'):'Enrollment'}>
        <Flex align="center" gap="1">Enrollment{pending>0&&<AdminPendingCountBadge>{pending}</AdminPendingCountBadge>}</Flex>
      </SegmentedControl.Item>
    </AdminSectionNavigation>
    {summary.isError&&<AdminPageText size="2" color="gray">Can’t check enrollment status</AdminPageText>}
    {view==='students'?<StudentManagement accountId={accountId}/>:<EnrollmentManagement tokens={tokens} setTokens={setTokens}/>}
  </>;
}
