import {Flex,SegmentedControl} from '@radix-ui/themes';
import {AdminPendingCountBadge,AdminSectionNavigation} from './admin-controls.js';
import {AttendanceReviews} from './attendance-reviews.js';
import {EnrollmentReviews} from './enrollment.js';
import {useAdminFilter} from './admin-filters.js';
import {canLeaveDraft} from '../../../packages/shared/src/browser-update.js';

type PendingView='attendance'|'enrollment';
const isPendingView=(value:unknown):value is PendingView=>value==='attendance'||value==='enrollment';

export function PendingWorkspace({accountId,attendanceCount,enrollmentCount}:{
  accountId:string;attendanceCount:number;enrollmentCount:number;
}){
  const [view,setView]=useAdminFilter<PendingView>(accountId,'pending.view',()=>'attendance',isPendingView);
  const tabs=[['attendance','Attendance',attendanceCount],['enrollment','Enrollment',enrollmentCount]] as const;
  return <>
    <AdminSectionNavigation compactAtNarrow label="Pending" value={view} onValueChange={next=>{
      if(isPendingView(next)&&canLeaveDraft())setView(next);
    }}>
      {tabs.map(([value,label,count])=><SegmentedControl.Item key={value} value={value}
        aria-label={count?label+', '+count+' pending '+(count===1?'review':'reviews'):label}>
        <Flex align="center" gap="1">{label}{count>0&&<AdminPendingCountBadge>{count}</AdminPendingCountBadge>}</Flex>
      </SegmentedControl.Item>)}
    </AdminSectionNavigation>
    {view==='attendance'?<AttendanceReviews/>:<EnrollmentReviews/>}
  </>;
}
