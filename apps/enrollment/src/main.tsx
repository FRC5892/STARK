import { StarkRadixTheme } from '../../../packages/shared/ui/stark-radix-theme.js';
import { StarkPageTitle } from '../../../packages/shared/ui/brand-components.js';
import {useEffect,useState,type FormEvent} from 'react';
import {createRoot} from 'react-dom/client';
import {Button,Text} from '@radix-ui/themes';
import '@radix-ui/themes/styles.css';
import {FormEvenControlForm,FormPrimaryButton,FormGraduationYearField} from '../../../packages/shared/ui/radix-form.js';
import {appFetch} from '../../../packages/shared/src/browser-update.js';
import {EnrollmentIdentityTextField,studentIdentityFields} from '../../../packages/shared/ui/student-fields.js';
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
  const [screen,setScreen]=useState<Screen>(()=>/^[A-Za-z0-9_-]{43}$/.test(token)?'loading':'closed');
  const [session,setSession]=useState<{name:string;expiresAt:string}|null>(null);
  const [draft,setDraft]=useState(empty);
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
  return <StarkRadixTheme><main data-stark-radix className="stark-ui enrollment-shell" data-reload-busy={saving} data-reload-dirty={Object.values(draft).some(Boolean)}>
    <header className="stark-heading"><StarkPageTitle app="Enrollment"/></header>
    <section className="enrollment-content">
      {screen==='loading'?<p role="status">Checking enrollment link…</p>:
      screen==='closed'?<><h2>You need an enrollment link</h2><p>Ask a mentor for a new link</p></>:
      screen==='unavailable'?<><h2>Can’t open enrollment</h2><p>Check your connection and try again</p>
        <Button size="3" variant="soft" color="gray" onClick={()=>{setScreen('loading');setRecheck(n=>n+1);}}>Retry</Button></>:
      screen==='sent'?<><h2 tabIndex={-1} ref={node=>node?.focus()}>Enrollment received</h2>
        <p>A mentor will review new students and changed details. You still need to check in at a kiosk</p></>:
      <><h2>{session?.name}</h2><p>Enter your details for the team roster</p>
        <FormEvenControlForm onSubmit={send}
          beforeActions={error&&<Text as="p" role="alert" color="red" highContrast>{error}</Text>}
          actions={<FormPrimaryButton type="submit" size="3" disabled={saving}>{saving?'Submitting…':'Submit enrollment'}</FormPrimaryButton>}>
          {studentIdentityFields.map(field=><EnrollmentIdentityTextField key={field} field={field}
            value={draft[field]} disabled={saving} onChange={e=>update(field,e.target.value)}/>)}
          <FormGraduationYearField required value={draft.graduationYear} disabled={saving} onValueChange={value=>update('graduationYear',value)}/>
        </FormEvenControlForm>
      </>}
    </section>
  </main></StarkRadixTheme>;
}
createRoot(document.getElementById('root')!).render(<Enrollment/>);
