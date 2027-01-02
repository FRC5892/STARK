import { StarkRadixTheme } from '../../../packages/shared/ui/stark-radix-theme.js';
import { StarkPageTitle, RefreshIcon } from '../../../packages/shared/ui/brand-components.js';
import { Badge, Card, Flex, SegmentedControl, Spinner, TabNav, Text } from '@radix-ui/themes';
import { useMediaQuery } from './use-media-query.js';
import '@radix-ui/themes/styles.css';
import { adminRoleLabels, type AdminRole } from './role-labels.js';
import { AdminButton, AdminError, AdminCheckbox, AdminIconButton, AdminPendingCountBadge, AdminSectionNavigation, AdminWrapText } from './admin-controls.js';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { useQuery } from '@tanstack/react-query';
import { CoreAdminContext } from 'ra-core';
import { AdminNotifications } from './admin-notifications.js';
import { reviewCountKey } from './attendance-reviews.js';
import { AttendanceReports } from './attendance-reports.js';
import { PendingWorkspace } from './pending-workspace.js';
import { useOpenEnrollments } from './enrollment.js';
import { StudentWorkspace, type StudentView } from './student-workspace.js';
import { SyncManagement } from './sync.js';
import { KioskManagement } from './kiosks.js';
import { AdminAccountsManagement } from './staff.js';
import './admin.css';
import { appFetch, currentUpdate, subscribeToUpdate, onResume, reloadApp, canLeaveDraft } from '../../../packages/shared/src/browser-update.js';
import { adminDataProvider, adminQueryClient, getReviewCount } from './data-provider.js';
import { adminAccessEndedEvent, invalidateAdminAccess } from './admin-access.js';
import { clearAdminSearches } from './admin-filters.js';

interface HumanUser {
  id: string;
  email: string;
  displayName: string | null;
  role: AdminRole;
}

type OperationalView = StudentView | 'reviews' | 'reports';
type ManageView = 'admins' | 'kiosks' | 'sync';
type AdminView = OperationalView | ManageView;
const isManageView = (view:AdminView):view is ManageView => view==='admins'||view==='kiosks'||view==='sync';
const operationalTabs = [['reports','Attendance'],['reviews','Pending'],['students','Students']] as const;
const managementTabs = [['admins','Users'],['kiosks','Kiosks'],['sync','Sync']] as const;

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
    {new URLSearchParams(location.search).get('auth') === 'denied' && <AdminError align="center">Sign-in did not complete or this account is not approved</AdminError>}
    <AdminButton type="submit" size="3">Sign in with Google</AdminButton>
    <Flex direction="column" align="center" gap="1">
      <AdminCheckbox label="Keep me signed in" checked={remember} onCheckedChange={setRemember} />
      <Text as="p" align="center" color="gray">Leave unchecked on shared devices</Text>
    </Flex>
  </form></Flex>;
}

// The authorized workspace owns enrollment links in memory across tabs.
// Its account/role key and sign-out unmount clear them; reload still loses them.
function AdminWorkspace({user,view,navigate,attendanceCount,enrollmentCount}:{user:HumanUser;view:AdminView;navigate:(view:AdminView)=>void;attendanceCount:number;enrollmentCount:number}){
  const [tokens,setTokens]=useState<Record<string,string>>({});
  return <>
    {isManageView(view)&&<AdminSectionNavigation label="Settings" value={view}
      onValueChange={value=>{if(value==='admins'||value==='kiosks'||value==='sync')navigate(value);}}>
      {managementTabs.map(([section,label])=><SegmentedControl.Item key={section} value={section}>{label}</SegmentedControl.Item>)}
    </AdminSectionNavigation>}
    {view==='admins'?<AdminAccountsManagement ownId={user.id}/>:
      view==='kiosks'?<KioskManagement/>:
      view==='sync'?<SyncManagement accountId={user.id}/>:
      view==='reports'?<AttendanceReports accountId={user.id}/>:
      view==='reviews'?<PendingWorkspace accountId={user.id} attendanceCount={attendanceCount} enrollmentCount={enrollmentCount}/>:<StudentWorkspace accountId={user.id} view={view} navigate={navigate} tokens={tokens} setTokens={setTokens}/>}
  </>;
}

function AuthHome() {
  const narrowNavigation=useMediaQuery('(max-width: 359px)');
  const compactDesktop=useMediaQuery('(min-width: 1024px) and (pointer: fine)');
  const reduceMotion=useMediaQuery('(prefers-reduced-motion: reduce)');
  const [state, setState] = useState<AuthState>({status:'loading'});
  const currentState=useRef(state);
  const validation=useRef<AbortController|null>(null);
  const lastVerified=useRef(0);
  const logoutInProgress=useRef(false);
  const [error, setError] = useState('');
  const [view, setView] = useState<AdminView>(() => {
    const requested=new URLSearchParams(location.search).get('view');
    // Preserve existing Users, Kiosks, and former Settings bookmarks.
    return requested==='students'||requested==='enrollment'||requested==='kiosks'||requested==='sync'||requested==='reviews'||requested==='reports'?requested:'admins';
  });
  const [manageView,setManageView]=useState<ManageView>(()=>isManageView(view)?view:'admins');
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
    let closed=false;
    const privacyWindow=15*60_000;
    let privacyTimer:number|undefined;
    function updateState(next:AuthState) {
      currentState.current=next;
      setState(next);
    }
    function clearAccess() {
      lastVerified.current=0;
      clearTimeout(privacyTimer);privacyTimer=undefined;
      invalidateAdminAccess();
      adminQueryClient.clear();
      clearAdminSearches();
    }
    function stopValidation(){
      validation.current?.abort();
      validation.current=null;
    }
    function endSession(event:Event) {
      stopValidation();
      clearAccess();
      if((event as CustomEvent<number>).detail===403){
        // A legitimate loss of permission invalidates the old scope first.
        // Resolve the current role before displaying any Admin content again.
        updateState({status:'loading'});
        void check();
      }else updateState({status:'signed-out'});
    }
    function lockExpiredAccess(){
      if(currentState.current.status==='signed-in'&&lastVerified.current&&Date.now()-lastVerified.current>=privacyWindow){
        // Invalidate an in-flight identity read too. A delayed old response
        // cannot reopen a scope that has passed its privacy deadline.
        stopValidation();clearAccess();updateState({status:'unavailable'});
        return true;
      }
      return false;
    }
    function recordVerification(){
      lastVerified.current=Date.now();
      clearTimeout(privacyTimer);
      const expire=()=>{
        if(closed)return;
        if(lockExpiredAccess()){void check();return;}
        if(lastVerified.current)privacyTimer=window.setTimeout(expire,Math.max(1,privacyWindow-(Date.now()-lastVerified.current)));
      };
      privacyTimer=window.setTimeout(expire,privacyWindow);
    }
    async function check(){
      if(closed||logoutInProgress.current||document.hidden||currentState.current.status==='signed-out')return;
      // The deadline must be enforced before the single-flight guard, on
      // every resume and timer check, even if the network request is stuck.
      lockExpiredAccess();
      if(validation.current)return;
      const abort=new AbortController();
      validation.current=abort;
      const timeout=window.setTimeout(()=>abort.abort(),10_000);
      const stillCurrent=()=>!closed&&validation.current===abort;
      try{
        const response=await appFetch('/api/v1/auth/me',{cache:'no-store',credentials:'same-origin',redirect:'error',signal:abort.signal});
        const body=await response.json().catch(()=>null);
        if(!stillCurrent())return;
        if(abort.signal.aborted)throw new Error('Sign-in timed out');
        if(response.status===401&&body?.error==='not_authenticated'){
          clearAccess();
          updateState({status:'signed-out'});
          return;
        }
        if(response.status===421&&body?.error==='wrong_origin'){
          clearAccess();
          updateState({status:'wrong-origin'});
          return;
        }
        const user=body?.user as Partial<HumanUser>|undefined;
        if(!response.ok||typeof user?.id!=='string'||typeof user.email!=='string'||
          (user.role!=='SYSTEM_ADMIN'&&user.role!=='MENTOR'))throw new Error('Sign-in unavailable');
        recordVerification();
        const next:HumanUser={id:user.id,email:user.email,displayName:typeof user.displayName==='string'?user.displayName:null,role:user.role};
        const previous=currentState.current;
        if(previous.status==='signed-in'){
          if(previous.user.id!==next.id||previous.user.role!==next.role){clearAccess();recordVerification();}
          else if(previous.user.email===next.email&&previous.user.displayName===next.displayName)return;
        }else clearAdminSearches(next.id);
        updateState({status:'signed-in',user:next});
      }catch{
        // A network failure or unavailable service is not proof of revocation.
        // Preserve the same account's loaded lists and edits until a definite answer.
        if(stillCurrent()&&currentState.current.status!=='signed-in')updateState({status:'unavailable'});
      }finally{
        clearTimeout(timeout);
        if(validation.current===abort)validation.current=null;
      }
    }
    window.addEventListener(adminAccessEndedEvent,endSession);
    const unsubscribe=onResume(()=>void check());
    const timer=window.setInterval(()=>void check(),60_000);
    void check();
    return()=>{
      closed=true;stopValidation();unsubscribe();clearInterval(timer);clearTimeout(privacyTimer);
      window.removeEventListener(adminAccessEndedEvent,endSession);
    };
  }, []);

  async function signOut() {
    if (!canLeaveDraft()) return;
    logoutInProgress.current=true;
    validation.current?.abort();validation.current=null;
    setPending(true);
    setError('');
    try {
      const response = await appFetch('/api/v1/auth/logout', { method:'POST', credentials:'same-origin' });
      if (!response.ok) throw new Error('Sign-out failed');
      window.dispatchEvent(new Event(adminAccessEndedEvent));
    } catch { setError('Could not sign out. Try again.'); }
    finally { logoutInProgress.current=false;setPending(false); }
  }

  const reviewCount=useQuery({queryKey:[...reviewCountKey,state.status==='signed-in'?state.user.id+':'+state.user.role:'signed-out'],queryFn:({signal})=>getReviewCount(signal),
    enabled:state.status==='signed-in',retry:false,refetchOnWindowFocus:false,refetchOnReconnect:false});
  const enrollmentSummary=useOpenEnrollments(state.status==='signed-in');
  const attendanceCount=reviewCount.error?0:reviewCount.data??0;
  const enrollmentCount=enrollmentSummary.error?0:enrollmentSummary.data?.pendingReviewCount??0;
  const pendingCount=attendanceCount+enrollmentCount;
  const canManage=state.status==='signed-in'&&state.user.role==='SYSTEM_ADMIN';
  const shownView=!canManage&&isManageView(view)?'students':view;
  const managing=isManageView(shownView);
  function navLink(section:AdminView,label:string,active:boolean) {
    return <TabNav.Link key={label} href={viewHref(section)} active={active}
      onClick={event=>{
        if(event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
        event.preventDefault();
        navigate(section);
      }}>{label}{section==='reviews'&&pendingCount>0&&<> <AdminPendingCountBadge ml="1">{pendingCount}</AdminPendingCountBadge></>}</TabNav.Link>;
  }
  const reload=()=>setReloadMessage(reloadApp() ? '' : 'Wait for the current action to finish before reloading');
  const showAuthLayout=state.status==='loading'||state.status==='signed-out';
  return <StarkRadixTheme scaling={compactDesktop?'90%':'100%'}><main data-stark-radix className={showAuthLayout?'stark-ui admin-shell admin-shell-auth':'stark-ui admin-shell'} data-reload-busy={pending}>
    <header className={showAuthLayout?'stark-heading stark-heading-grid admin-heading admin-heading-auth':'stark-heading stark-heading-grid admin-heading'}>
      <StarkPageTitle app="Admin"/>
      <div className="stark-heading-actions" role="group" aria-label="App actions">
        <AdminIconButton aria-label={update?'Update':'Reload app'} title={update?'Update available':'Reload app'}
          data-update-ready={update?true:undefined} color={update?'orange':undefined}
          variant={update?'solid':'soft'} size="3" onClick={reload}>
          <RefreshIcon/>
        </AdminIconButton>
        {state.status === 'signed-in' && <AdminButton variant="soft" size="3" color="gray"
          disabled={pending} aria-busy={pending||undefined} onClick={() => void signOut()}>Sign out</AdminButton>}
      </div>
      {state.status === 'signed-in' && <div className="stark-header-meta admin-identity">
        {compactDesktop?<AdminWrapText as="span" color="gray" size="2" className="admin-identity-name">{state.user.displayName || state.user.email}</AdminWrapText>:
          <span className="stark-header-subheading admin-identity-name">{state.user.displayName || state.user.email}</span>}
        <Badge color="gray" variant="soft" radius="full" size={compactDesktop?'3':'1'} className="admin-role-badge">{adminRoleLabels[state.user.role] ?? 'Unknown role'}</Badge>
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
      state.status === 'unavailable' ? <><h2>Can’t open Admin</h2><p>Sign-in isn’t available right now</p></> :
      state.status === 'wrong-origin' ? <a href="https://app.energy-stark.com/admin/">Open the official STARK Admin page</a> :
      state.status === 'signed-out' ? <SignInForm /> :
      state.status === 'signed-in' ? <>
        <div className="admin-nav-dock">
          <TabNav.Root aria-label="Admin navigation" data-stark-radix size={narrowNavigation?'1':'2'}>
            {operationalTabs.map(([section,label])=>navLink(section,label,section===shownView||(section==='students'&&shownView==='enrollment')))}
            {canManage&&navLink(manageView,'Settings',managing)}
          </TabNav.Root>
        </div>
        <div className="admin-tab-content" key={state.user.id+':'+state.user.role}>
          <AdminWorkspace user={state.user} view={shownView} navigate={navigate} attendanceCount={attendanceCount} enrollmentCount={enrollmentCount}/>
        </div></> : null}
    </div>
  </main></StarkRadixTheme>;
}
const root = document.getElementById('root');
if (!root) throw new Error('Missing root');

createRoot(root).render(<CoreAdminContext dataProvider={adminDataProvider} queryClient={adminQueryClient}>
  <AdminNotifications><AuthHome/></AdminNotifications>
</CoreAdminContext>);
