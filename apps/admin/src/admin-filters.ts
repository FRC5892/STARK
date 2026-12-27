import { useState } from 'react';

const prefix='stark:admin-filters:v1:';

// Searches may contain student names or IDs. The remaining filters contain
// only preferences and dates, and can be retained across sessions.
export function clearAdminSearches(keepAccountId?:string){
  try {
    const keep=keepAccountId===undefined?null:prefix+encodeURIComponent(keepAccountId)+':';
    for(let i=localStorage.length-1;i>=0;i--){
      const key=localStorage.key(i);
      if(key?.startsWith(prefix)&&(!keep||!key.startsWith(keep))&&
        (key.endsWith(':students.search')||key.endsWith(':hours.search')))localStorage.removeItem(key);
    }
  } catch { /* Storage may be unavailable. */ }
}

type FilterKey = 'students.search' | 'students.status' | 'students.sort' | 'hours.range' | 'hours.search' | 'hours.sort' | 'hours.bounds' | 'sync.hours.range';

export function useAdminFilter<T>(accountId:string,key:FilterKey,fallback:()=>T,isValid:(value:unknown)=>value is T) {
  const storageKey=prefix+encodeURIComponent(accountId)+':'+key;
  const [value,setValue]=useState<T>(()=>{
    try {
      const raw=localStorage.getItem(storageKey);
      if(raw!==null){
        const stored:unknown=JSON.parse(raw);
        if(isValid(stored))return stored;
      }
    } catch {
      // Storage may be blocked or the stored value may be malformed.
    }
    return fallback();
  });

  function update(next:T) {
    if(!isValid(next))return;
    setValue(next);
    try {
      localStorage.setItem(storageKey,JSON.stringify(next));
    } catch {
      // Keep filters usable for the current screen even without storage.
    }
  }

  return [value,update] as const;
}
