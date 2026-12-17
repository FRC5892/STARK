import { useEffect, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { Admin } from 'react-admin';
import { KioskManagement } from './kiosks.js';
import { StaffManagement } from './staff.js';
import './admin.css';
import { appFetch, currentUpdate, subscribeToUpdate, onResume, reloadApp } from '../../../packages/shared/src/browser-update.js';
import simpleRestProvider from 'ra-data-simple-rest';

interface HumanUser {
  id: string;
  email: string;
  displayName: string | null;
  role: 'MENTOR' | 'SYSTEM_ADMIN';
}

type AuthState = { status: 'loading' | 'signed-out' | 'unavailable' | 'wrong-origin' } |
  { status: 'signed-in'; user: HumanUser };

function AuthHome() {
  const [state, setState] = useState<AuthState>({status:'loading'});
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [reloadMessage, setReloadMessage] = useState('');
  const update = useSyncExternalStore(subscribeToUpdate, currentUpdate);
  useEffect(() => {
    let inFlight = false;
    async function check() {
      if (inFlight || document.hidden) return;
      inFlight = true;
      try { await appFetch('/api/v1/version', {cache:'no-store', credentials:'same-origin'}); }
      catch { /* Keep the loaded app when disconnected. */ }
      finally { inFlight = false; }
    }
    const unsubscribe = onResume(() => void check());
    const timer = window.setInterval(() => void check(), 300_000);
    return () => { unsubscribe(); clearInterval(timer); };
  }, []);
  useEffect(() => {
    const abort = new AbortController();
    appFetch('/api/v1/auth/me', { cache:'no-store', credentials:'same-origin', signal:abort.signal })
      .then(async response => {
        if (response.status === 401) { setState({status:'signed-out'}); return; }
        if (response.status === 421) { setState({status:'wrong-origin'}); return; }
        if (!response.ok) { setState({status:'unavailable'}); return; }
        const body = await response.json() as { user: HumanUser };
        setState({status:'signed-in', user:body.user});
      }).catch(() => { if (!abort.signal.aborted) setState({status:'unavailable'}); });
    return () => abort.abort();
  }, []);

  async function signOut() {
    setPending(true);
    setError('');
    try {
      const response = await appFetch('/api/v1/auth/logout', { method:'POST', credentials:'same-origin' });
      if (!response.ok) throw new Error('Sign-out failed');
      setState({status:'signed-out'});
    } catch { setError('Could not sign out. Please retry.'); }
    finally { setPending(false); }
  }

  return <main className="stark-ui admin-shell" data-reload-busy={pending}>
    <header className="stark-heading admin-heading">
      <div>
        <h1 className="stark-page-title"><span className="stark-brand">STARK</span> Admin</h1>
        {state.status === 'signed-in' && <>
          <p>Signed in as {state.user.displayName || state.user.email}</p>
          <p>{state.user.role === 'SYSTEM_ADMIN' ? 'System administrator' : 'Mentor'}</p>
        </>}
      </div>
      <div className="stark-heading-actions">
        <button type="button" onClick={() => setReloadMessage(reloadApp() ? '' : 'Wait for the current operation to finish before reloading.')}>Reload app</button>
        {state.status === 'signed-in' && <button type="button" disabled={pending} onClick={() => void signOut()}>{pending ? 'Signing out…' : 'Sign out'}</button>}
      </div>
    </header>
    {update && <p role="status">Update available. STARK will reload when changes are saved and the app is idle.</p>}
    {reloadMessage && <p role="status">{reloadMessage}</p>}
    <div key="admin-content">
    {state.status === 'loading' ? <p role="status">Checking sign-in…</p> :
      state.status === 'unavailable' ? <><h2>Administration unavailable</h2><p>Sign-in is not configured or is temporarily unavailable.</p></> :
      state.status === 'wrong-origin' ? <a href="https://app.energy-stark.com/admin/">Open the official STARK admin portal</a> :
      state.status === 'signed-out' ? <><p>Sign in with your approved Google account.</p>
        {new URLSearchParams(location.search).get('auth') === 'denied' && <p role="alert">Sign-in was declined or this account is not approved.</p>}
        <a className="stark-button stark-primary" href="/api/v1/auth/google">Sign in with Google</a></> :
      state.status === 'signed-in' ? <>
        <p>Attendance and roster tools are not yet available.</p>
        {state.user.role === 'SYSTEM_ADMIN' && <><StaffManagement ownId={state.user.id}/><KioskManagement/></>}</> : null}
    </div>
    {error && <p role="alert">{error}</p>}
  </main>;
}
const root = document.getElementById('root');
if (!root) throw new Error('Missing root');

createRoot(root).render(<Admin ready={AuthHome} title="STARK Admin" dataProvider={simpleRestProvider('/api/v1')} disableTelemetry />);
