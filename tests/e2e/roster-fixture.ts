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
    .sort((a,b)=>{
      const name=(a.lastName??'').localeCompare(b.lastName??'')||(a.firstName??'').localeCompare(b.firstName??'');
      const direction=sort.endsWith('-desc')?-1:1;
      if(sort.startsWith('id'))return direction*a.externalId.localeCompare(b.externalId)||name;
      if(sort.startsWith('year'))return a.graduationYear===null?b.graduationYear===null?name:1:b.graduationYear===null?-1:direction*(a.graduationYear-b.graduationYear)||name;
      if(sort.startsWith('status'))return direction*(Number(b.active)-Number(a.active))||name;
      return direction*name;
    });
  return route.fulfill({json:{students:result.slice((page-1)*25,page*25).map(s=>({...s,externalId:maskStudentId(s.externalId)})),total:students.length,matched:result.length,hasMore:result.length>page*25}});
}
