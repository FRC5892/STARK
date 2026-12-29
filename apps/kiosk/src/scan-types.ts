export type Payload={requestId:string;externalId:string;capturedAt:string;confirmation?:string}&({activationId:string}|{testId:string});
export type Destination={kind:'local'|'test'|'live';id:string};
export type Pending={deviceId:string;payload:Payload};
export type Outcome='checked_in'|'checked_out'|'duplicate_scan'|'inactive_student'|'review_required'|'test_ended'|'test_scan_expired'|'manual_expired'|'manual_changed'|'test_manual_expired'|'test_manual_changed';
// newStudent is optional so a review from an older server still works.
export type ManualReview={requestId:string;studentName:string|null;newStudent?:boolean;expiresAt:string;confirmation:string};
export type Receipt={outcome:Outcome;detailsPending?:boolean;studentName?:string;creditedTodayMs?:number};
export type Feedback=Receipt&{studentLabel?:string};
export type ScanPanelProps={deviceId:string|null;confirmedDeviceId:string|null|undefined;destination:Destination|null;online:boolean;refreshStatus:()=>void;onAttendanceChanged:()=>void;retryRef:import('react').RefObject<HTMLButtonElement|null>};
