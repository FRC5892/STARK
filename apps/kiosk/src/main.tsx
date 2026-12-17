import { useEffect,useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';

type Status={status:'unpaired'}|{status:'active'|'standby';device:{label:string;activation:{id:string}|null}};
type Pair={code:string;expiresAt:string};
async function api<T>(path:string,method='GET'):Promise<T>{
  const res=await fetch('/api/v1/kiosk/'+path,{method,cache:'no-store',credentials:'same-origin'});
  const data=await res.json().catch(()=>({}));
  if(res.status===421)throw new Error('Open the official STARK kiosk at app.energy-stark.com/kiosk/.');
  if(res.status===409)throw new Error('Pairing expired or is unavailable. Generate a new code.');
  if(res.status===429)throw new Error('Too many attempts. Wait a minute.');
  if(!res.ok)throw new Error('STARK is unavailable. Check the connection and try again.');
  return data as T;
}
function Kiosk(){
  const [status,setStatus]=useState<Status|null>(null);
  const [pair,setPair]=useState<Pair|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [busy,setBusy]=useState(false),[checking,setChecking]=useState(true);
  const [version,setVersion]=useState(0);
  useEffect(()=>{
    let cancelled=false,inFlight=false;
    async function check(){
      if(inFlight||cancelled)return;
      inFlight=true;
      try{const result=await api<Status>('status');if(!cancelled){setStatus(result);setError('');if(result.status!=='unpaired')setPair(null);}}
      catch(e){if(!cancelled){setStatus(null);setError(e instanceof Error?e.message:'Connection unavailable.');}}
      finally{inFlight=false;if(!cancelled)setChecking(false);}
    }
    void check();
    const timer=window.setInterval(()=>{if(!document.hidden)void check();},30_000);
    window.addEventListener('online',check);
    return()=>{cancelled=true;clearInterval(timer);window.removeEventListener('online',check);};
  },[version]);
  async function run(action:()=>Promise<void>){setBusy(true);setError('');setNotice('');try{await action();}catch(e){setError(e instanceof Error?e.message:'Request failed.');}finally{setBusy(false);}}
  return <main><header><h1 className="stark-page-title"><span className="stark-brand">STARK</span> Kiosk</h1></header>
    <section><h2>Attendance kiosk</h2>
      {checking?<p role="status">Checking kiosk authorization…</p>:status?.status==='active'||status?.status==='standby'?<>
        <h3>{status.device.label}</h3><p role="status">{status.status==='active'?'Active kiosk':'Standby · waiting for activation'}</p>
        <p>Attendance scanning will be enabled in a later release.</p>
        <button onClick={()=>setVersion(n=>n+1)}>Refresh status</button>
      </>:<>
        <p>Setup required</p>
        {status?.status==='unpaired'&&<>
          <p>Pair this browser with a system administrator. No staff sign-in is needed on the kiosk.</p>
          {pair&&<div className="pair-code"><p>Pairing code</p><strong>{pair.code}</strong><small>Expires at {new Date(pair.expiresAt).toLocaleTimeString()}</small></div>}
          <div className="pair-actions"><button disabled={busy} onClick={()=>void run(async()=>setPair(await api<Pair>('pair/start','POST')))}>{pair?'Refresh pairing code':'Generate pairing code'}</button>
          {pair&&<button disabled={busy} onClick={()=>void run(async()=>{const result=await api<{pending:boolean}>('pair/claim','POST');if(result.pending)setNotice('Waiting for administrator approval.');else {setPair(null);setVersion(n=>n+1);}})}>Finish pairing</button>}</div>
        </>}
        {!status&&<button onClick={()=>setVersion(n=>n+1)}>Retry connection</button>}
      </>}
      {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    </section>
    <footer>Student Time and Attendance Record Keeping</footer></main>;
}
const root=document.getElementById('root');if(!root)throw new Error('Missing root');
createRoot(root).render(<Kiosk/>);
