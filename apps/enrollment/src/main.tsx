import {useEffect,useState,type FormEvent} from 'react';
import {createRoot} from 'react-dom/client';
import {appFetch} from '../../../packages/shared/src/browser-update.js';
import './style.css';

type Screen='loading'|'open'|'closed'|'sent'|'unavailable';
type Draft={externalId:string;firstName:string;lastName:string;preferredName:string;graduationYear:string};
const empty:Draft={externalId:'',firstName:'',lastName:'',preferredName:'',graduationYear:''};
const token=location.hash.slice(1);
const messages:Record<string,string>={
  invalid_input:'Check the student ID, names, and graduation year.',
  rate_limited:'Too many attempts. Wait a minute, then try again.',
};

async function enrollment(action:'session'|'submit',data:Record<string,unknown>,signal?:AbortSignal){
  return appFetch('/api/v1/enrollment/'+action,{
    method:'POST',credentials:'omit',cache:'no-store',signal,
    headers:{'Content-Type':'application/json'},body:JSON.stringify({token,...data}),
  });
}
function Enrollment(){
  const [screen,setScreen]=useState<Screen>(()=>/^[A-Za-z0-9_-]{43}$/.test(token)?'loading':'closed');
  const [session,setSession]=useState<{name:string;expiresAt:string}|null>(null);
  const [draft,setDraft]=useState(empty);
  const [generated,setGenerated]=useState(false);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const [recheck,setRecheck]=useState(0);
  const [requestId,setRequestId]=useState(()=>crypto.randomUUID());
  const update=(key:keyof Draft,value:string)=>{
    setDraft(d=>({...d,[key]:value}));
    setRequestId(crypto.randomUUID());
  };
  useEffect(()=>{
    if(!/^[A-Za-z0-9_-]{43}$/.test(token))return;
    const controller=new AbortController();
    void enrollment('session',{},controller.signal).then(async r=>{
      if(controller.signal.aborted)return;
      if(r.status===404){setScreen('closed');return;}
      if(!r.ok){setScreen('unavailable');return;}
      const value=await r.json() as {name:string;expiresAt:string};
      if(!controller.signal.aborted){setSession(value);setScreen('open');}
    }).catch(()=>{if(!controller.signal.aborted)setScreen('unavailable');});
    return ()=>controller.abort();
  },[recheck]);
  useEffect(()=>{
    if(screen!=='open'||!session)return;
    const timer=window.setTimeout(()=>setScreen(current=>current==='open'?'closed':current),
      Math.max(0,Date.parse(session.expiresAt)-Date.now()));
    return ()=>window.clearTimeout(timer);
  },[session,screen]);
  async function send(event:FormEvent){
    event.preventDefault();
    if(saving||screen!=='open')return;
    setSaving(true);setError('');
    try{
      const response=await enrollment('submit',{
        requestId,externalId:generated?null:draft.externalId.trim(),firstName:draft.firstName.trim(),
        lastName:draft.lastName.trim(),preferredName:draft.preferredName.trim()||null,
        graduationYear:draft.graduationYear?Number(draft.graduationYear):null,
      });
      if(response.status===404){setScreen('closed');return;}
      if(!response.ok){
        const data=await response.json().catch(()=>({})) as {error?:string};
        setError(messages[data.error??'']||'Could not send your enrollment. Try again.');
        return;
      }
      setDraft(empty);setScreen('sent');
    }catch{setError('Could not confirm your enrollment. Try again.');}
    finally{setSaving(false);}
  }
  return <main className="stark-ui enrollment-shell" data-reload-busy={saving} data-reload-dirty={generated||Object.values(draft).some(Boolean)}>
    <header className="stark-heading"><h1 className="stark-page-title"><span className="stark-brand">STARK</span> Enrollment</h1></header>
    <section className="enrollment-content">
      {screen==='loading'?<p role="status">Checking enrollment link…</p>:
      screen==='closed'?<><h2>Enrollment unavailable</h2><p>Ask a mentor for a current enrollment link.</p></>:
      screen==='unavailable'?<><h2>Could not open enrollment</h2><p>Check your connection and try again.</p>
        <button onClick={()=>{setScreen('loading');setRecheck(n=>n+1);}}>Retry</button></>:
      screen==='sent'?<><h2 tabIndex={-1} ref={node=>node?.focus()}>Enrollment received</h2>
        <p>A mentor may review what you submitted. This does not check you in.</p></>:
      <><h2>{session?.name}</h2><p>Enter your details for the team roster.</p>
        <form onSubmit={send}>
          <label className="enrollment-checkbox"><input type="checkbox" checked={generated} disabled={saving}
            onChange={e=>{setGenerated(e.target.checked);setRequestId(crypto.randomUUID());}}/>I need a team-issued ID</label>
          {!generated&&<label>Student ID<input required inputMode="numeric" pattern="[0-9]+" autoComplete="off" maxLength={64}
            value={draft.externalId} disabled={saving} onChange={e=>update('externalId',e.target.value)}/></label>}
          <label>First name<input required autoComplete="given-name" maxLength={100}
            value={draft.firstName} disabled={saving} onChange={e=>update('firstName',e.target.value)}/></label>
          <label>Last name<input required autoComplete="family-name" maxLength={100}
            value={draft.lastName} disabled={saving} onChange={e=>update('lastName',e.target.value)}/></label>
          <label>Preferred name (optional)<input autoComplete="nickname" maxLength={100}
            value={draft.preferredName} disabled={saving} onChange={e=>update('preferredName',e.target.value)}/></label>
          <label>Graduation year<input required type="number" inputMode="numeric" min={1900} max={2200} step={1}
            value={draft.graduationYear} disabled={saving} onChange={e=>update('graduationYear',e.target.value)}/></label>
          {error&&<p className="stark-error" role="alert">{error}</p>}
          <button type="submit" className="stark-primary" disabled={saving}>{saving?'Submitting…':'Submit enrollment'}</button>
        </form>
      </>}
    </section>
  </main>;
}
createRoot(document.getElementById('root')!).render(<Enrollment/>);
