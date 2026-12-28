import type {Route} from '@playwright/test';
import {maskStudentId} from '../../packages/shared/src/student-identity.js';
type Student={id:string;externalId:string;firstName:string|null;lastName:string|null;preferredName:string|null;graduationYear:number|null;active:boolean;updatedAt?:string};
// Model the bounded, masked search contract (not the unrestricted old list).
export function rosterPage(route:Route,records:readonly unknown[]){
  const students=records as readonly Student[];
  const {search='',status='all',sort='name',page=1}=route.request().postDataJSON()??{};
  const q=String(search).toLowerCase();
  const result=students.filter(s=>(status==='all'||s.active===(status==='active'))&&
    [s.externalId,[s.firstName,s.lastName].join(' '),[s.lastName,s.firstName].join(' '),
      [s.preferredName||s.firstName,s.lastName].join(' '),String(s.graduationYear??'')].some(v=>v.toLowerCase().includes(q)))
    .sort((a,b)=>sort==='id'?a.externalId.localeCompare(b.externalId):sort==='year'?(a.graduationYear??9999)-(b.graduationYear??9999)||(a.lastName??'').localeCompare(b.lastName??''):(a.lastName??'').localeCompare(b.lastName??'')||(a.firstName??'').localeCompare(b.firstName??''));
  return route.fulfill({json:{students:result.slice((page-1)*25,page*25).map(s=>({...s,externalId:maskStudentId(s.externalId)})),total:students.length,matched:result.length,hasMore:result.length>page*25}});
}
