import { HttpError, useGetList, type CreateParams, type DataProvider, type GetListParams, type Identifier, type RaRecord, type UpdateParams } from 'ra-core';
import { QueryClient } from '@tanstack/react-query';
import { adminJson } from './admin-api.js';
import type { ReportSort } from '@stark/shared';

export const studentsResource='students';
export const adminAccountsResource='adminAccounts';
export const kiosksResource='kiosks';
export const pendingReviewsResource='pendingReviews';
export const resolvedReviewsResource='resolvedReviews';
export const kioskScanReviewsResource='kioskScanReviews';
export const attendanceReportsResource='attendanceReports';
export const attendanceDaysResource='attendanceDays';
export const attendanceCalendarResource='attendanceCalendar';
// This client belongs to the current document. Never persist private lists.
export const adminQueryClient=new QueryClient();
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

export function useStudentPage<RecordType extends RaRecord>(filter:{search:string;status:string;sort:string},page:number) {
  const {data,meta,error,isFetching,refetch}=useGetList<RecordType>(studentsResource,{filter,pagination:{page,perPage:25}},
    adminListOptions);
  const accessDenied=error instanceof HttpError&&(error.status===401||error.status===403);
  return {records:accessDenied?undefined:data,meta,error,isFetching,refetch,accessDenied,loading:data===undefined&&isFetching};
}

const studentsPath='/api/v1/admin/students';
const accountsPath='/api/v1/admin/users';
const kiosksPath='/api/v1/admin/kiosks';
const reviewsPath='/api/v1/admin/attendance/reviews';
const reportsPath='/api/v1/admin/attendance/reports';

async function readList<T>(url:string,signal:AbortSignal|undefined) {
  try {
    return await adminJson<T>(url,{signal});
  } catch (error) {
    if (error instanceof TypeError&&!signal?.aborted) {
      throw new AdminListConnectionError('Could not complete the list request',{cause:error});
    }
    throw error;
  }
}

function write<T>(url:string,method:'POST'|'PATCH',data:unknown){
  return adminJson<T>(url,{method,body:data});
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

export function useKioskScanReviewPage<RecordType extends RaRecord>(page:number) {
  return useGetList<RecordType>(kioskScanReviewsResource,{pagination:{page,perPage:25}},adminListOptions);
}

export function useAttendanceReportPage<RecordType extends RaRecord>(range:{from:string;to:string;search?:string;sort?:ReportSort;minHours?:string;maxHours?:string},page:number,enabled=true) {
  return useGetList<RecordType>(attendanceReportsResource,{filter:range,pagination:{page,perPage:25}},{...adminListOptions,enabled});
}
export function useAttendanceDayPage<RecordType extends RaRecord>(range:{from:string;to:string},page:number,enabled=true){
  return useGetList<RecordType>(attendanceDaysResource,{filter:range,pagination:{page,perPage:25}},{...adminListOptions,enabled});
}

export function useAttendanceCalendar(month:string){
  return useGetList<{id:string;day:string}>(attendanceCalendarResource,{filter:{month},pagination:{page:1,perPage:31}},adminListOptions);
}

async function unsupported():Promise<never>{
  throw new Error('This admin data operation is not supported.');
}

export const adminDataProvider:DataProvider={
  supportAbortSignal:true,
  async getList<RecordType extends RaRecord>(resource:string,{signal,pagination,filter}:GetListParams){
    if(resource===studentsResource){
      const page=pagination?.page??1;
      const {students,total,matched,hasMore}=await adminJson<{students:RecordType[];total:number;matched:number;hasMore:boolean}>
        (studentsPath+'/search',{method:'POST',body:{search:typeof filter?.search==='string'?filter.search:'',status:filter?.status??'all',sort:filter?.sort??'name',page},signal});
      return {data:students,pageInfo:{hasNextPage:hasMore,hasPreviousPage:page>1},meta:{loadedAt:Date.now(),total,matched,hasMore}};
    }
    if(resource===adminAccountsResource){
      const {users}=await readList<{users:RecordType[]}>(accountsPath,signal);
      return {data:users,total:users.length,meta:{loadedAt:Date.now()}};
    }
    if(resource===kiosksResource){
      const {devices}=await readList<{devices:RecordType[]}>(kiosksPath,signal);
      return {data:devices,total:devices.length,meta:{loadedAt:Date.now()}};
    }
    if(resource===pendingReviewsResource||resource===resolvedReviewsResource){
      const state=resource===resolvedReviewsResource?'resolved':'pending';
      const page=pagination?.page??1;
      const {reviews,hasMore}=await readList<{reviews:RecordType[];hasMore:boolean}>(reviewsPath+'?state='+state+'&page='+page,signal);
      return {data:reviews,pageInfo:{hasNextPage:hasMore,hasPreviousPage:page>1},meta:{loadedAt:Date.now()}};
    }
    if(resource===kioskScanReviewsResource){
      const page=pagination?.page??1;
      const {scans,hasMore,total,windowDays}=await readList<{scans:RecordType[];hasMore:boolean;total:number;windowDays:number}>(reviewsPath+'/scans?page='+page,signal);
      return {data:scans,pageInfo:{hasNextPage:hasMore,hasPreviousPage:page>1},meta:{loadedAt:Date.now(),total,windowDays}};
    }
    if(resource===attendanceCalendarResource){
      const month=filter?.month;
      if(typeof month!=='string')throw new HttpError('invalid_month',400);
      const {days}=await readList<{days:RecordType[]}>(reportsPath+'/days/calendar?'+new URLSearchParams({month}),signal);
      return {data:days,total:days.length,meta:{loadedAt:Date.now()}};
    }
    if(resource===attendanceDaysResource){
      const page=pagination?.page??1;
      const {from,to}=filter??{};
      if(typeof from!=='string'||typeof to!=='string')throw new HttpError('invalid_range',400);
      const query=new URLSearchParams({from,to,page:String(page)});
      const {entries,hasMore}=await readList<{entries:RecordType[];hasMore:boolean}>(reportsPath+'/days?'+query,signal);
      return {data:entries,pageInfo:{hasNextPage:hasMore,hasPreviousPage:page>1},meta:{loadedAt:Date.now()}};
    }
    if(resource===attendanceReportsResource){
      const page=pagination?.page??1;
      const {from,to,search,sort,minHours,maxHours}=filter??{};
      if(typeof from!=='string'||typeof to!=='string')throw new HttpError('invalid_range',400);
      const query=new URLSearchParams({from,to,page:String(page)});
      for(const [key,value] of Object.entries({search,sort,minHours,maxHours}))if(typeof value==='string'&&value!=='')query.set(key,value);
      const {students,hasMore,maxTotalMs}=await readList<{students:RecordType[];hasMore:boolean;maxTotalMs?:number}>(reportsPath+'?'+query,signal);
      return {data:students,pageInfo:{hasNextPage:hasMore,hasPreviousPage:page>1},meta:{loadedAt:Date.now(),maxTotalMs}};
    }
    return unsupported();
  },
  async create<RecordType extends Omit<RaRecord,'id'>,ResultRecordType extends RaRecord=RecordType & {id:Identifier}>(resource:string,{data}:CreateParams){
    if(resource===studentsResource){
      const {student}=await write<{student:ResultRecordType}>(studentsPath,'POST',data);
      return {data:student};
    }
    if(resource===adminAccountsResource){
      const {user}=await write<{user:ResultRecordType}>(accountsPath,'POST',data);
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
      const {user}=await write<{user:RecordType}>(accountsPath+'/'+encodedId,'PATCH',data);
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
