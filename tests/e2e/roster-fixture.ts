import type {Route} from '@playwright/test';
import {maskStudentId} from '../../packages/shared/src/student-identity.js';
type Student={id:string;externalId:string;firstName:string|null;lastName:string|null;preferredName:string|null;graduationYear:number|null;active:boolean;updatedAt?:string;completedMs?:number;approvedMs?:number;totalMs?:number;pendingCount?:number;meetingCount?:number;sessionCount?:number;lastAttendedDay?:string|null};
// Model the bounded, masked search contract (not the unrestricted old list).
export function rosterPage(route:Route,records:readonly unknown[]){
  const students=records as readonly Student[];
  const {search='',status='all',sort='name',page=1,attendance}=route.request().postDataJSON()??{};
  const q=String(search).toLowerCase();
  const result=students.filter(s=>(status==='all'||s.active===(status==='active'))&&
    [s.externalId,[s.firstName,s.lastName].join(' '),[s.lastName,s.firstName].join(' '),
      [s.preferredName||s.firstName,s.lastName].join(' '),String(s.graduationYear??'')].some(v=>v.toLowerCase().includes(q)))
    .filter(s=>!attendance||((s.totalMs??0)>=Number(attendance.minHours??0)*3600000&&(attendance.maxHours===undefined||(s.totalMs??0)<=Number(attendance.maxHours)*3600000)))
    .sort((a,b)=>{
      const name=(a.lastName??'').localeCompare(b.lastName??'')||(a.firstName??'').localeCompare(b.firstName??'');
      const direction=sort.endsWith('-desc')?-1:1;
      if(sort.startsWith('id'))return direction*a.externalId.localeCompare(b.externalId)||name;
      if(sort.startsWith('year'))return a.graduationYear===null?b.graduationYear===null?name:1:b.graduationYear===null?-1:direction*(a.graduationYear-b.graduationYear)||name;
      if(sort.startsWith('status'))return direction*(Number(b.active)-Number(a.active))||name;
      if(sort.startsWith('total'))return direction*((a.totalMs??0)-(b.totalMs??0))||name;
      if(sort.startsWith('recorded'))return direction*((a.completedMs??0)-(b.completedMs??0))||name;
      if(sort.startsWith('approved'))return direction*((a.approvedMs??0)-(b.approvedMs??0))||name;
      if(sort.startsWith('pending'))return direction*((a.pendingCount??0)-(b.pendingCount??0))||name;
      if(sort.startsWith('participation'))return direction*((a.meetingCount??0)-(b.meetingCount??0))||direction*((a.sessionCount??0)-(b.sessionCount??0))||name;
      if(sort.startsWith('date'))return direction*(a.lastAttendedDay??'').localeCompare(b.lastAttendedDay??'')||name;
      return direction*name;
    });
  return route.fulfill({json:{students:result.slice((page-1)*25,page*25).map(s=>({...s,externalId:maskStudentId(s.externalId),...(attendance?{completedMs:s.completedMs??0,approvedMs:s.approvedMs??0,totalMs:s.totalMs??0,pendingCount:s.pendingCount??0,meetingCount:s.meetingCount??0,sessionCount:s.sessionCount??0,lastAttendedDay:s.lastAttendedDay??null}:{})})),total:students.length,matched:result.length,hasMore:result.length>page*25,...(attendance?{maxTotalMs:Math.max(0,...result.map(s=>s.totalMs??0))}:{})}});
}
