import { useState } from 'react';

type FilterKey = 'students.search' | 'students.status' | 'students.sort' | 'hours.range';

export function useAdminFilter<T>(accountId:string,key:FilterKey,fallback:()=>T,isValid:(value:unknown)=>value is T) {
  const storageKey='stark:admin-filters:v1:'+encodeURIComponent(accountId)+':'+key;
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
