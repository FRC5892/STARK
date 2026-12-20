import { Badge, Card, Flex, Spinner, TabNav, Text, Theme } from '@radix-ui/themes';
import { useMediaQuery } from './use-media-query.js';
import '@radix-ui/themes/styles.css';
import { adminRoleLabels, type AdminRole } from './role-labels.js';
import { AdminButton, AdminError, AdminCheckbox, AdminIconButton } from './admin-controls.js';
import { RefreshIcon } from './refresh-icon.js';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { useQuery } from '@tanstack/react-query';
import { CoreAdminContext } from 'ra-core';
import { AdminNotifications } from './admin-notifications.js';
import { AttendanceReviews, reviewCountKey } from './attendance-reviews.js';
import { AttendanceReports } from './attendance-reports.js';
import { StudentManagement } from './students.js';
import { KioskManagement } from './kiosks.js';
import { AdminAccountsManagement } from './staff.js';
import './admin.css';
import { appFetch, currentUpdate, subscribeToUpdate, onResume, reloadApp, canLeaveDraft } from '../../../packages/shared/src/browser-update.js';
import { adminAccessEndedEvent, adminDataProvider, adminQueryClient, getReviewCount } from './data-provider.js';

interface HumanUser {
  id: string;
  email: string;
  displayName: string | null;
  role: AdminRole;
}

type OperationalView = 'students' | 'reviews' | 'reports';
type ManageView = 'admins' | 'kiosks';
type AdminView = OperationalView | ManageView;
const isManageView = (view:AdminView):view is ManageView => view==='admins'||view==='kiosks';
const operationalTabs = [['reports','Hours'],['reviews','Pending'],['students','Students']] as const;
const managementTabs = [['admins','Users'],['kiosks','Kiosks']] as const;

function viewHref(view:AdminView) {
  const url=new URL(location.href);
  url.searchParams.set('view',view);
  return url.pathname+url.search+url.hash;
}

type AuthState = { status: 'loading' | 'signed-out' | 'unavailable' | 'wrong-origin' } |
  { status: 'signed-in'; user: HumanUser };

function SignInForm() {
  const [remember, setRemember] = useState(false);
  return <Flex asChild direction="column" align="center" gap="4"><form action="/api/v1/auth/google" method={remember?'post':'get'}>
    {new URLSearchParams(location.search).get('auth') === 'denied' && <AdminError align="center">Sign-in was declined or this account is not approved</AdminError>}
    <AdminButton type="submit" size="3">Sign in with Google</AdminButton>
    <Flex direction="column" align="center" gap="1">
      <AdminCheckbox label="Keep me signed in" checked={remember} onCheckedChange={setRemember} />
      <Text as="p" align="center" color="gray">Leave unchecked on shared devices</Text>
    </Flex>
  </form></Flex>;
}

function AuthHome() {
  const dark=useMediaQuery('(prefers-color-scheme: dark)');
  const narrowNavigation=useMediaQuery('(max-width: 359px)');
  const reduceMotion=useMediaQuery('(prefers-reduced-motion: reduce)');
  const [state, setState] = useState<AuthState>({status:'loading'});
  const [error, setError] = useState('');
  const [view, setView] = useState<AdminView>(() => {
    const requested=new URLSearchParams(location.search).get('view');
    // Preserve existing Users, Kiosks, and former Settings bookmarks.
    return requested==='students'||requested==='kiosks'||requested==='reviews'||requested==='reports'?requested:'admins';
  });
  const [manageView,setManageView]=useState<ManageView>(()=>view==='kiosks'?'kiosks':'admins');
  function navigate(next: AdminView) {
    if (next===view) return;
    if (!canLeaveDraft()) return;
    history.replaceState(history.state,'',viewHref(next));
    if(isManageView(next))setManageView(next);
    setView(next);
  }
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
    function endSession() {
      adminQueryClient.clear();
      setState({status:'signed-out'});
    }
    window.addEventListener(adminAccessEndedEvent,endSession);
    appFetch('/api/v1/auth/me', { cache:'no-store', credentials:'same-origin', signal:abort.signal })
      .then(async response => {
        if (response.status === 401) { setState({status:'signed-out'}); return; }
        if (response.status === 421) { setState({status:'wrong-origin'}); return; }
        if (!response.ok) { setState({status:'unavailable'}); return; }
        const body = await response.json() as { user: HumanUser };
        setState({status:'signed-in', user:body.user});
      }).catch(() => { if (!abort.signal.aborted) setState({status:'unavailable'}); });
    return () => {
      abort.abort();
      window.removeEventListener(adminAccessEndedEvent,endSession);
    };
  }, []);

  async function signOut() {
    if (!canLeaveDraft()) return;
    setPending(true);
    setError('');
    try {
      const response = await appFetch('/api/v1/auth/logout', { method:'POST', credentials:'same-origin' });
      if (!response.ok) throw new Error('Sign-out failed');
      adminQueryClient.clear();
      setState({status:'signed-out'});
    } catch { setError('Could not sign out. Please retry.'); }
    finally { setPending(false); }
  }

  const reviewCount=useQuery({queryKey:reviewCountKey,queryFn:({signal})=>getReviewCount(signal),
    enabled:state.status==='signed-in',retry:false,refetchOnWindowFocus:false,refetchOnReconnect:false});
  const canManage=state.status==='signed-in'&&state.user.role==='SYSTEM_ADMIN';
  const shownView=!canManage&&isManageView(view)?'students':view;
  const managing=isManageView(shownView);
  function navLink(section:AdminView,label:string,active:boolean) {
    return <TabNav.Link key={label} href={viewHref(section)} active={active}
      onClick={event=>{
        if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
        event.preventDefault();
        navigate(section);
      }}>{label}{section==='reviews'&&!reviewCount.error&&!!reviewCount.data&&<> <Badge ml="1" color="amber" size="1">{reviewCount.data}</Badge></>}</TabNav.Link>;
  }
  const reload=()=>setReloadMessage(reloadApp() ? '' : 'Wait for the current operation to finish before reloading');
  const showAuthLayout=state.status==='loading'||state.status==='signed-out';
  return <Theme asChild appearance={dark?'dark':'light'} accentColor="orange" grayColor="slate" radius="large" panelBackground="solid" hasBackground={false}><main data-stark-radix className={showAuthLayout?'stark-ui admin-shell admin-shell-auth':'stark-ui admin-shell'} data-reload-busy={pending}>
    <header className={showAuthLayout?'stark-heading admin-heading admin-heading-auth':'stark-heading admin-heading'}>
      <h1 className="stark-page-title"><span className="stark-brand">STARK</span> Admin</h1>
      <div className="stark-heading-actions" role="group" aria-label="App actions">
        <AdminIconButton aria-label={update?'Update':'Reload app'} title={update?'Update available':'Reload app'}
          data-update-ready={update?true:undefined} color={update?'orange':undefined}
          variant={update?'solid':'ghost'} size={update?'3':'4'} m={update?undefined:'3'} onClick={reload}>
          <RefreshIcon/>
        </AdminIconButton>
        {state.status === 'signed-in' && <AdminIconButton variant="ghost" size="4" m="3" aria-label={pending ? 'Signing out…' : 'Sign out'} title={pending ? 'Signing out…' : 'Sign out'} disabled={pending} onClick={() => void signOut()}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M10 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h5M16 7l5 5-5 5M21 12H9"/></svg>
        </AdminIconButton>}
      </div>
      {state.status === 'signed-in' && <div className="stark-header-meta admin-identity">
        <span className="stark-header-subheading admin-identity-name">{state.user.displayName || state.user.email}</span>
        <Badge color="gray" variant="soft" radius="full" size="1" className="admin-role-badge">{adminRoleLabels[state.user.role] ?? 'Unknown role'}</Badge>
      </div>}
      {error && <AdminError className="admin-heading-error">{error}</AdminError>}
    </header>
    {reloadMessage && <p role="status">{reloadMessage}</p>}
    <div key="admin-content" className={state.status==='signed-in'?'admin-workspace':undefined}>
    {state.status === 'loading' ? <Flex justify="center"><Card size="2" variant="surface">
        <Flex role="status" align="center" gap="3">
          {!reduceMotion&&<Spinner size="3" aria-hidden="true" />}
          <Text size="4" weight="bold">Checking sign-in…</Text>
        </Flex>
      </Card></Flex> :
      state.status === 'unavailable' ? <><h2>Administration unavailable</h2><p>Sign-in is not configured or is temporarily unavailable</p></> :
      state.status === 'wrong-origin' ? <a href="https://app.energy-stark.com/admin/">Open the official STARK admin portal</a> :
      state.status === 'signed-out' ? <SignInForm /> :
      state.status === 'signed-in' ? <>
        <div className="admin-nav-dock">
          <TabNav.Root aria-label="Admin navigation" data-stark-radix size={narrowNavigation?'1':'2'}>
            {operationalTabs.map(([section,label])=>navLink(section,label,section===shownView))}
            {canManage&&navLink(manageView,'Settings',managing)}
          </TabNav.Root>
        </div>
        <div className="admin-tab-content" key={state.user.id}>
          {managing&&<Flex direction="column" mb="4">
            <TabNav.Root aria-label="Settings navigation" size="2">
              {managementTabs.map(([section,label])=>navLink(section,label,section===shownView))}
            </TabNav.Root>
          </Flex>}
          {shownView==='admins'?<AdminAccountsManagement ownId={state.user.id}/>:
            shownView==='kiosks'?<KioskManagement/>:
            shownView==='reports'?<AttendanceReports accountId={state.user.id}/>:
            shownView==='reviews'?<AttendanceReviews/>:<StudentManagement accountId={state.user.id}/>}
        </div></> : null}
    </div>
  </main></Theme>;
}
const root = document.getElementById('root');
if (!root) throw new Error('Missing root');

createRoot(root).render(<CoreAdminContext dataProvider={adminDataProvider} queryClient={adminQueryClient}>
  <AdminNotifications><AuthHome/></AdminNotifications>
</CoreAdminContext>);
