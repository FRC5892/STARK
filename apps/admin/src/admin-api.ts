import { HttpError } from 'ra-core';
import { adminFetch, currentAdminAccess } from './admin-access.js';

// Only deliberate, plain-English messages may be shown to the user.
export class AdminDisplayError extends Error {}

export function adminFailure(error:unknown,messages:Record<string,string>,fallback:string):string {
  if(error instanceof AdminDisplayError)return error.message;
  if(error instanceof HttpError&&Object.hasOwn(messages,error.message))return messages[error.message]||fallback;
  return fallback;
}

type ErrorBody={error?:unknown;message?:unknown}|null;
type JsonOptions={
  method?:string;
  body?:unknown;
  signal?:AbortSignal;
  // Most reads require JSON. Some action endpoints allow an empty body.
  empty?:'object'|'null';
  errorMessage?:(status:number,body:ErrorBody)=>string;
};

// Keep protected response parsing under the scope that started the request.
export async function readAdminResponse<T>(url:string,init:RequestInit|undefined,read:(response:Response)=>Promise<T>):Promise<T>{
  const access=currentAdminAccess();
  const response=await adminFetch(url,init);
  const checkAccess=()=>{
    if(access!==currentAdminAccess())throw new DOMException('Access changed','AbortError');
  };
  try{
    const result=await read(response);
    checkAccess();
    return result;
  }catch(error){
    checkAccess();
    throw error;
  }
}

export function mappedAdminError(messages:Record<string,string>,fallback:string){
  return (_status:number,body:ErrorBody)=>typeof body?.error==='string'&&Object.hasOwn(messages,body.error)?messages[body.error]||fallback:fallback;
}

export function adminJson<T>(url:string,{method='GET',body,signal,empty,errorMessage}:JsonOptions={}):Promise<T>{
  return readAdminResponse(url,{method,signal,
    ...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})},
    async response=>{
      const value=await response.json().catch(error=>{
        if(response.ok&&!empty)throw error;
        return empty==='object'?{}:null;
      });
      if(!response.ok){
        if(errorMessage)throw new AdminDisplayError(errorMessage(response.status,value));
        throw new HttpError(typeof value?.error==='string'?value.error:'request_failed',response.status,value);
      }
      return value as T;
    });
}
