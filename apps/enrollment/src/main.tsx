import {useEffect,useState,type FormEvent} from 'react';
import {createRoot} from 'react-dom/client';
import {Button,Flex,Text,Theme} from '@radix-ui/themes';
import '@radix-ui/themes/styles.css';
import {FormPrimaryButton,FormSelectField,FormTextField} from '../../../packages/shared/ui/radix-form.js';
import {useMediaQuery} from '../../../packages/shared/ui/use-media-query.js';
import {appFetch} from '../../../packages/shared/src/browser-update.js';
import './style.css';

type Screen='loading'|'open'|'closed'|'sent'|'unavailable';
type Draft={externalId:string;firstName:string;lastName:string;preferredName:string;graduationYear:string};
const empty:Draft={externalId:'',firstName:'',lastName:'',preferredName:'',graduationYear:''};
const token=location.hash.slice(1);
const messages:Record<string,string>={
  invalid_input:'Check the student ID, names, and graduation year',
  rate_limited:'Too many attempts. Wait a minute, then try again',
};

async function enrollment(action:'session'|'submit',data:Record<string,unknown>,signal?:AbortSignal){
  return appFetch('/api/v1/enrollment/'+action,{
    method:'POST',credentials:'omit',cache:'no-store',signal,
    headers:{'Content-Type':'application/json'},body:JSON.stringify({token,...data}),
  });
}
function Enrollment(){
  const dark=useMediaQuery('(prefers-color-scheme: dark)');
  const [screen,setScreen]=useState<Screen>(()=>/^[A-Za-z0-9_-]{43}$/.test(token)?'loading':'closed');
  const [session,setSession]=useState<{name:string;expiresAt:string}|null>(null);
  const [draft,setDraft]=useState(empty);
  const currentYear=new Date().getFullYear();
  const graduationYears=Array.from({length:6},(_,offset)=>currentYear+offset);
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
        requestId,externalId:draft.externalId.trim(),firstName:draft.firstName.trim(),
        lastName:draft.lastName.trim(),preferredName:draft.preferredName.trim()||null,
        graduationYear:draft.graduationYear?Number(draft.graduationYear):null,
      });
      if(response.status===404){setScreen('closed');return;}
      if(!response.ok){
        const data=await response.json().catch(()=>({})) as {error?:string};
        setError(messages[data.error??'']||'Could not send your enrollment. Try again');
        return;
      }
      setDraft(empty);setScreen('sent');
    }catch{setError('Could not confirm your enrollment. Try again');}
    finally{setSaving(false);}
  }
  return <Theme asChild appearance={dark?'dark':'light'} accentColor="orange" grayColor="slate" radius="large" panelBackground="solid" hasBackground={false}><main data-stark-radix className="stark-ui enrollment-shell" data-reload-busy={saving} data-reload-dirty={Object.values(draft).some(Boolean)}>
    <header className="stark-heading"><h1 className="stark-page-title"><span className="stark-brand">STARK</span> Enrollment</h1></header>
    <section className="enrollment-content">
      {screen==='loading'?<p role="status">Checking enrollment link…</p>:
      screen==='closed'?<><h2>Enrollment unavailable</h2><p>Ask a mentor for a current enrollment link</p></>:
      screen==='unavailable'?<><h2>Could not open enrollment</h2><p>Check your connection and try again</p>
        <Button variant="soft" color="gray" onClick={()=>{setScreen('loading');setRecheck(n=>n+1);}}>Retry</Button></>:
      screen==='sent'?<><h2 tabIndex={-1} ref={node=>node?.focus()}>Enrollment received</h2>
        <p>A mentor may review what you submitted. This does not check you in</p></>:
      <><h2>{session?.name}</h2><p>Enter your details for the team roster</p>
        <Flex asChild direction="column" gap="3"><form onSubmit={send}>
          <FormTextField label="Student ID" required inputMode="numeric" pattern="[0-9]+" autoComplete="off" maxLength={64}
            value={draft.externalId} disabled={saving} onChange={e=>update('externalId',e.target.value)}/>
          <FormTextField label="First name" required autoComplete="given-name" maxLength={100}
            value={draft.firstName} disabled={saving} onChange={e=>update('firstName',e.target.value)}/>
          <FormTextField label="Last name" required autoComplete="family-name" maxLength={100}
            value={draft.lastName} disabled={saving} onChange={e=>update('lastName',e.target.value)}/>
          <FormTextField label="Preferred name (optional)" autoComplete="nickname" maxLength={100}
            value={draft.preferredName} disabled={saving} onChange={e=>update('preferredName',e.target.value)}/>
          <FormSelectField label="Graduation year" placeholder="Select graduation year" required
            value={draft.graduationYear} disabled={saving} onValueChange={value=>update('graduationYear',value)}>
            {graduationYears.map(year=><option key={year} value={String(year)}>{year}</option>)}
          </FormSelectField>
          {error&&<Text as="p" role="alert" color="red" highContrast>{error}</Text>}
          <Flex justify="end">
            <FormPrimaryButton type="submit" disabled={saving}>{saving?'Submitting…':'Submit enrollment'}</FormPrimaryButton>
          </Flex>
        </form></Flex>
      </>}
    </section>
  </main></Theme>;
}
createRoot(document.getElementById('root')!).render(<Enrollment/>);
