import { HttpError, useGetList, type CreateParams, type DataProvider, type GetListParams, type Identifier, type RaRecord, type UpdateParams } from 'ra-core';
import { QueryClient } from '@tanstack/react-query';
import { appFetch } from '../../../packages/shared/src/browser-update.js';

export const studentsResource='students';
export const adminAccountsResource='adminAccounts';
export const kiosksResource='kiosks';
export const pendingReviewsResource='pendingReviews';
export const resolvedReviewsResource='resolvedReviews';
export const attendanceReportsResource='attendanceReports';
// This client belongs to the current document. Never persist private lists.
export const adminQueryClient=new QueryClient();
export const adminAccessEndedEvent='stark-admin-access-ended';
const retryableStatuses=new Set([408,502,503,504]);
class AdminListConnectionError extends Error {}

const adminListOptions={
  // Retry safe list reads once; do not resend writes or retry permission errors.
  retry:(failures:number,error:unknown)=>failures===0&&(
    error instanceof AdminListConnectionError||
    (error instanceof HttpError&&retryableStatuses.has(error.status))
  ),
  retryDelay:400,
  refetchOnWindowFocus:false,
  refetchOnReconnect:false,
  staleTime:0,
  gcTime:5*60_000,
};

export function useAdminList<RecordType extends RaRecord>(resource:string) {
  const {data,meta,isFetching,error,refetch}=useGetList<RecordType>(resource,{},adminListOptions);
  const accessDenied=error instanceof HttpError&&(error.status===401||error.status===403);
  // Keep a successful snapshot on network failures, never after access is denied.
  const records=accessDenied?undefined:data;
  return {records,meta,isFetching,error,refetch,accessDenied,loading:data===undefined&&isFetching,updatedAt:records===undefined?undefined:meta?.loadedAt};
}

const studentsPath='/api/v1/admin/students';
const accountsPath='/api/v1/admin/users';
const kiosksPath='/api/v1/admin/kiosks';
const reviewsPath='/api/v1/admin/attendance/reviews';
const reportsPath='/api/v1/admin/attendance/reports';

async function request<T>(url:string,options?:RequestInit,privileged=false):Promise<T> {
  const response=await appFetch(url,{cache:'no-store',credentials:'same-origin',...options});
  if(response.status===401||response.status===403){
    window.dispatchEvent(new Event(adminAccessEndedEvent));
    if(privileged&&response.status===403)location.reload();
  }
  if(!response.ok){
    const body=await response.json().catch(()=>null);
    throw new HttpError(typeof body?.error==='string'?body.error:'request_failed',response.status,body);
  }
  return await response.json() as T;
}

async function readList<T>(url:string,signal:AbortSignal|undefined,privileged=false) {
  try {
    return await request<T>(url,{signal},privileged);
  } catch (error) {
    if (error instanceof TypeError&&!signal?.aborted) {
      throw new AdminListConnectionError('Could not complete the list request',{cause:error});
    }
    throw error;
  }
}

function write<T>(url:string,method:'POST'|'PATCH',data:unknown,privileged=false){
  return request<T>(url,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)},privileged);
}

export async function getReviewCount(signal?:AbortSignal) {
  const {count}=await readList<{count:number}>(reviewsPath+'/count',signal);
  return count;
}

export function resolveReviews(data:{sessionIds:string[];hours:number;kind:'individual'|'bulk'|'stray_scan'}) {
  return write<{resolved:number}>(reviewsPath,'POST',data);
}

export function useReviewPage<RecordType extends RaRecord>(resolved:boolean,page:number) {
  return useGetList<RecordType>(resolved?resolvedReviewsResource:pendingReviewsResource,
    {pagination:{page,perPage:25}},adminListOptions);
}

export function useAttendanceReportPage<RecordType extends RaRecord>(range:{from:string;to:string},page:number) {
  return useGetList<RecordType>(attendanceReportsResource,{filter:range,pagination:{page,perPage:25}},adminListOptions);
}

async function unsupported():Promise<never>{
  throw new Error('This admin data operation is not supported.');
}

export const adminDataProvider:DataProvider={
  supportAbortSignal:true,
  async getList<RecordType extends RaRecord>(resource:string,{signal,pagination,filter}:GetListParams){
    if(resource===studentsResource){
      // STARK returns the small roster in one request. Roster filtering is local.
      const {students}=await readList<{students:RecordType[]}>(studentsPath,signal);
      return {data:students,total:students.length,meta:{loadedAt:Date.now()}};
    }
    if(resource===adminAccountsResource){
      const {users}=await readList<{users:RecordType[]}>(accountsPath,signal,true);
      return {data:users,total:users.length,meta:{loadedAt:Date.now()}};
    }
    if(resource===kiosksResource){
      const {devices,activeActivationId}=await readList<{devices:RecordType[];activeActivationId:string|null}>(kiosksPath,signal,true);
      return {data:devices,total:devices.length,meta:{activeActivationId,loadedAt:Date.now()}};
    }
    if(resource===pendingReviewsResource||resource===resolvedReviewsResource){
      const state=resource===resolvedReviewsResource?'resolved':'pending';
      const page=pagination?.page??1;
      const {reviews,hasMore}=await readList<{reviews:RecordType[];hasMore:boolean}>(reviewsPath+'?state='+state+'&page='+page,signal);
      return {data:reviews,pageInfo:{hasNextPage:hasMore,hasPreviousPage:page>1},meta:{loadedAt:Date.now()}};
    }
    if(resource===attendanceReportsResource){
      const page=pagination?.page??1;
      const {from,to}=filter??{};
      if(typeof from!=='string'||typeof to!=='string')throw new HttpError('invalid_range',400);
      const query=new URLSearchParams({from,to,page:String(page)});
      const {students,hasMore}=await readList<{students:RecordType[];hasMore:boolean}>(reportsPath+'?'+query,signal);
      return {data:students,pageInfo:{hasNextPage:hasMore,hasPreviousPage:page>1},meta:{loadedAt:Date.now()}};
    }
    return unsupported();
  },
  async create<RecordType extends Omit<RaRecord,'id'>,ResultRecordType extends RaRecord=RecordType & {id:Identifier}>(resource:string,{data}:CreateParams){
    if(resource===studentsResource){
      const {student}=await write<{student:ResultRecordType}>(studentsPath,'POST',data);
      return {data:student};
    }
    if(resource===adminAccountsResource){
      const {user}=await write<{user:ResultRecordType}>(accountsPath,'POST',data,true);
      return {data:user};
    }
    return unsupported();
  },
  async update<RecordType extends RaRecord>(resource:string,{id,data}:UpdateParams){
    const encodedId=encodeURIComponent(String(id));
    if(resource===studentsResource){
      const {student}=await write<{student:RecordType}>(studentsPath+'/'+encodedId,'PATCH',data);
      return {data:student};
    }
    if(resource===adminAccountsResource){
      const {user}=await write<{user:RecordType}>(accountsPath+'/'+encodedId,'PATCH',data,true);
      return {data:user};
    }
    return unsupported();
  },
  getOne:unsupported,
  getMany:unsupported,
  getManyReference:unsupported,
  updateMany:unsupported,
  delete:unsupported,
  deleteMany:unsupported,
};
