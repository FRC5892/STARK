import { kioskStudentLabel } from './student-label.js';
import { useEffect,useLayoutEffect,useRef,useState,type ReactNode } from 'react';
import { kioskFetch } from './server-time.js';

export type RosterScope={kind:'test'|'live';id:string};
type Entry={name:string|null;maskedId?:string;state:'in'|'out';changedAt:string};
type Snapshot={scope:RosterScope;entries:Entry[]|null;problem:boolean};
const clock=new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit',timeZone:'America/Chicago'});
const pollMs=30_000;

function entriesFrom(value:unknown,scope:RosterScope):Entry[]{
  if(!value||typeof value!=='object')throw new Error('Unexpected roster');
  const data=value as {scope?:unknown;scopeId?:unknown;entries?:unknown};
  if(data.scope!==scope.kind||data.scopeId!==scope.id)throw new Error('Roster changed');
  if(!Array.isArray(data.entries)||!data.entries.every(entry=>entry&&
    (entry.name===null||typeof entry.name==='string')&&(entry.state==='in'||entry.state==='out')&&
    typeof entry.changedAt==='string'&&Number.isFinite(Date.parse(entry.changedAt))))throw new Error('Unexpected roster');
  return data.entries as Entry[];
}

export function CheckedInRoster({scope,revision,onAuthorizationChange,viewOnly=false,scanner=false,children}:{scope:RosterScope|null;revision:number;onAuthorizationChange:()=>void;viewOnly?:boolean;scanner?:boolean;children:ReactNode}){
  const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
  const kind=scope?.kind,id=scope?.id;
  const refresh=useRef<(()=>void)|null>(null);
  const lastRevision=useRef(revision);
  useEffect(()=>{
    setSnapshot(null);
    if(!kind||!id)return;
    let controller:AbortController|null=null;
    let queued=false;

    const current={kind,id};
    function clear(){
      controller?.abort();controller=null;queued=false;
      setSnapshot(null);
    }
    async function read(){
      if(document.hidden||!navigator.onLine){clear();return;}
      // A rapid line of scans must not repeatedly abort and restart the
      // roster query. Allow one active read plus a single trailing refresh.
      if(controller){queued=true;return;}
      const request=new AbortController();
      controller=request;
      let accessEnded=false;
      const timer=window.setTimeout(()=>request.abort(),8000);
      try{
        const response=await kioskFetch('/api/v1/kiosk/attendance/roster',{
          cache:'no-store',credentials:'same-origin',redirect:'error',signal:request.signal,
        });
        if(controller!==request)return;
        if(response.status===401||response.status===403){accessEnded=true;onAuthorizationChange();throw new Error('Roster access ended');}
        if(!response.ok||!response.headers.get('content-type')?.includes('application/json'))throw new Error('Roster unavailable');
        const value:unknown=await response.json();
        if(controller!==request)return;
        if(value&&typeof value==='object'&&'scopeId' in value&&value.scopeId!==id){accessEnded=true;onAuthorizationChange();}
        const entries=entriesFrom(value,current);
        if(controller===request)setSnapshot({scope:current,entries,problem:false});
      }catch{
        if(controller===request)setSnapshot({scope:current,entries:null,problem:true});
      }finally{
        clearTimeout(timer);
        if(controller===request){
          controller=null;
          const again=queued&&!accessEnded;queued=false;
          if(again)void read();
        }
      }
    }
    function visibility(){if(document.hidden)clear();else void read();}
    const poll=window.setInterval(()=>{if(!document.hidden)void read();},pollMs);
    document.addEventListener('visibilitychange',visibility);
    refresh.current=()=>void read();
    void read();
    return()=>{
      refresh.current=null;
      controller?.abort();controller=null;queued=false;
      clearInterval(poll);
      document.removeEventListener('visibilitychange',visibility);
    };
  },[kind,id,onAuthorizationChange]);
  useEffect(()=>{
    if(lastRevision.current===revision)return;
    lastRevision.current=revision;
    refresh.current?.();
  },[revision]);
  const current=snapshot&&snapshot.scope.id===id&&snapshot.scope.kind===kind?snapshot:null;
  const entries=current?.entries??[];
  const checkedIn=entries.filter(entry=>entry.state==='in').length;
  const hasEntries=entries.length>0;
  const hasPanel=!!scope||scanner;
  const hasCounts=!!current?.entries;
  const listRef=useRef<HTMLUListElement>(null);
  useLayoutEffect(()=>{
    const list=listRef.current;
    const card=list?.querySelector<HTMLElement>('.kiosk-scan-tile');
    if(!list||!card)return;
    function align(){
      const first=list?.querySelector<HTMLElement>('li[data-state]');
      if(!card||!first)return;
      const previous=parseFloat(card.style.getPropertyValue('--kiosk-roster-row-adjustment'))||0;
      const gap=parseFloat(getComputedStyle(card).marginBottom)-previous;
      const row=parseFloat(getComputedStyle(first).minHeight);
      // Keep at least the standard gap, then advance to the next shared row.
      const height=card.getBoundingClientRect().height+gap;
      const adjustment=row>0&&Number.isFinite(height)?Math.max(0,Math.ceil((height-.01)/row)*row-height):0;
      // A stable observation must not invalidate layout again on an idle kiosk.
      if(Math.abs(adjustment-previous)>.01)card.style.setProperty('--kiosk-roster-row-adjustment',adjustment+'px');
    }
    align();
    const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(align);
    observer?.observe(card);
    observer?.observe(list);
    window.addEventListener('resize',align);
    return()=>{
      observer?.disconnect();
      window.removeEventListener('resize',align);
      card.style.removeProperty('--kiosk-roster-row-adjustment');
    };
  },[hasEntries]);
  return <div className="kiosk-roster" data-has-entries={hasEntries} data-has-panel={hasPanel} data-has-scope={!!scope}
    role={scope?'complementary':undefined} aria-labelledby={scope?'kiosk-roster-heading':undefined}>
    <ul ref={listRef} className="kiosk-roster-list" role="list">
      <li className="kiosk-scan-tile">
        {scope&&<div className="kiosk-roster-summary">
          <div className="kiosk-roster-title">
            <h2 id="kiosk-roster-heading">Checked in now</h2>
            {hasCounts&&<span className="stark-header-pill kiosk-status-badge" data-state="active" aria-label={checkedIn+' checked in now'}>{checkedIn}</span>}
          </div>
          {hasCounts?<p className="stark-muted"><strong>{entries.length}</strong> checked in today</p>:
            <p role="status" className="stark-muted" data-roster-state={current?.problem?"error":"loading"}>{current?.problem?"Can’t load today’s check-ins. Trying again.":"Loading today’s check-ins…"}</p>}
        </div>}
        {viewOnly&&current?.entries?.length===0&&<p role="status" data-roster-state="empty">No one has checked in today</p>}
        {children}
      </li>
      {entries.map((entry,index)=><li key={entry.changedAt+'-'+index} data-state={entry.state}>
        <span className={entry.name?'kiosk-roster-entry':'kiosk-roster-entry stark-muted'}>{kioskStudentLabel(entry.name,entry.maskedId)}</span>
        <span className="kiosk-roster-entry-meta">
          <time dateTime={entry.changedAt}>{clock.format(new Date(entry.changedAt))}</time>
          <span className="kiosk-roster-entry-state">{entry.state==='in'?'In':'Out'}</span>
        </span>
      </li>)}
    </ul>
  </div>;
}
