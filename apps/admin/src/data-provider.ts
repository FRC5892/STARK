import { HttpError, type CreateParams, type DataProvider, type GetListParams, type Identifier, type RaRecord, type UpdateParams } from 'react-admin';
import { appFetch } from '../../../packages/shared/src/browser-update.js';

export const studentsResource='students';
const studentsPath='/api/v1/admin/students';

function checkResource(resource:string) {
  if(resource!==studentsResource)throw new Error('Unsupported admin resource: '+resource);
}

async function request<T>(url:string,options?:RequestInit):Promise<T> {
  const response=await appFetch(url,{cache:'no-store',...options});
  if(!response.ok){
    const body=await response.json().catch(()=>null);
    throw new HttpError(typeof body?.error==='string'?body.error:'request_failed',response.status,body);
  }
  return await response.json() as T;
}

function write<T>(url:string,method:'POST'|'PATCH',data:unknown){
  return request<{student:T}>(url,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
}

async function unsupported():Promise<never>{
  throw new Error('This admin data operation is not supported.');
}

export const adminDataProvider:DataProvider={
  supportAbortSignal:true,
  async getList<RecordType extends RaRecord>(resource:string,{signal}:GetListParams){
    checkResource(resource);
    // STARK returns the small roster in one request. Existing roster filtering is local.
    const {students}=await request<{students:RecordType[]}>(studentsPath,{signal});
    return {data:students,total:students.length};
  },
  async create<RecordType extends Omit<RaRecord,'id'>,ResultRecordType extends RaRecord=RecordType & {id:Identifier}>(resource:string,{data}:CreateParams){
    checkResource(resource);
    const {student}=await write<ResultRecordType>(studentsPath,'POST',data);
    return {data:student};
  },
  async update<RecordType extends RaRecord>(resource:string,{id,data}:UpdateParams){
    checkResource(resource);
    const {student}=await write<RecordType>(studentsPath+'/'+encodeURIComponent(String(id)),'PATCH',data);
    return {data:student};
  },
  getOne:unsupported,
  getMany:unsupported,
  getManyReference:unsupported,
  updateMany:unsupported,
  delete:unsupported,
  deleteMany:unsupported,
};
