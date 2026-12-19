import { useEffect,useState,type ReactNode } from 'react';
import { appFetch } from '../../../packages/shared/src/browser-update.js';

export type RosterScope={kind:'test'|'live';id:string};
type Entry={name:string|null;checkedInAt:string};
type Snapshot={scope:RosterScope;entries:Entry[]|null;problem:boolean};
const clock=new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit',timeZone:'America/Chicago'});
const pollMs=30_000;

function entriesFrom(value:unknown,scope:RosterScope):Entry[]{
  if(!value||typeof value!=='object')throw new Error('Unexpected roster');
  const data=value as {scope?:unknown;scopeId?:unknown;entries?:unknown};
  if(data.scope!==scope.kind||data.scopeId!==scope.id)throw new Error('Roster changed');
  if(!Array.isArray(data.entries)||!data.entries.every(entry=>entry&&
    (entry.name===null||typeof entry.name==='string')&&typeof entry.checkedInAt==='string'&&
    Number.isFinite(Date.parse(entry.checkedInAt))))throw new Error('Unexpected roster');
  return data.entries as Entry[];
}

export function CheckedInRoster({scope,revision,onAuthorizationChange,action}:{scope:RosterScope;revision:number;onAuthorizationChange:()=>void;action?:ReactNode}){
  const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
  const {kind,id}=scope;
  useEffect(()=>{
    let controller:AbortController|null=null;
    const current={kind,id};
    function clear(){
      controller?.abort();controller=null;
      setSnapshot(null);
    }
    async function read(){
      if(document.hidden||!navigator.onLine){clear();return;}
      controller?.abort();
      const request=new AbortController();
      controller=request;
      const timer=window.setTimeout(()=>request.abort(),8000);
      try{
        const response=await appFetch('/api/v1/kiosk/attendance/roster',{
          cache:'no-store',credentials:'same-origin',redirect:'error',signal:request.signal,
        });
        if(controller!==request)return;
        if(response.status===401||response.status===403){onAuthorizationChange();throw new Error('Roster access ended');}
        if(!response.ok||!response.headers.get('content-type')?.includes('application/json'))throw new Error('Roster unavailable');
        const value:unknown=await response.json();
        if(controller!==request)return;
        if(value&&typeof value==='object'&&'scopeId' in value&&value.scopeId!==id)onAuthorizationChange();
        const entries=entriesFrom(value,current);
        if(controller===request)setSnapshot({scope:current,entries,problem:false});
      }catch{
        if(controller===request)setSnapshot({scope:current,entries:null,problem:true});
      }finally{
        clearTimeout(timer);
        if(controller===request)controller=null;
      }
    }
    function visibility(){if(document.hidden)clear();else void read();}
    const poll=window.setInterval(()=>{if(!document.hidden)void read();},pollMs);
    document.addEventListener('visibilitychange',visibility);
    void read();
    return()=>{
      controller?.abort();controller=null;
      clearInterval(poll);
      document.removeEventListener('visibilitychange',visibility);
    };
  },[kind,id,revision,onAuthorizationChange]);
  const current=snapshot?.scope.id===id&&snapshot.scope.kind===kind?snapshot:null;
  const entries=current?.entries;
  return <aside className="kiosk-roster stark-panel" aria-labelledby="kiosk-roster-heading">
    <header className="kiosk-roster-header">
      <div><div className="kiosk-roster-title">
        <h2 id="kiosk-roster-heading">{kind==='test'?'Checked in now · Test':'Checked in now'}</h2>
        {entries&&<span className="kiosk-status-badge" data-state="active" aria-label={entries.length+' checked in'}>{entries.length}</span>}
      </div>
      <p className="stark-muted">{kind==='test'?'Test badges only · No attendance recorded':'Today’s meeting · Check-in times in Central Time'}</p></div>
      {action}
    </header>
    {entries?.length?<ul className="kiosk-roster-list" role="list">
      {entries.map((entry,index)=><li key={entry.checkedInAt+'-'+index}>
        <span className={entry.name?'':'stark-muted'}>{entry.name??'Name pending'}</span>
        <time dateTime={entry.checkedInAt}>{clock.format(new Date(entry.checkedInAt))}</time>
      </li>)}
    </ul>:<p className="kiosk-roster-empty stark-muted" role="status">{entries?'No one checked in yet':current?.problem?'Roster unavailable · Retrying':'Loading roster…'}</p>}
  </aside>;
}
