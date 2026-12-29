import { test,expect } from './kiosk-clock-fixture';
import { type Page,type Request } from '@playwright/test';

const actor={id:'owner',email:'synthetic-admin@gmail.com',role:'SYSTEM_ADMIN',displayName:'Synthetic Admin',active:true,bound:true};
const build=process.env.STARK_VERSION ?? 'local';
const nextVersion='next-synthetic-release';
const headers={'x-stark-version':nextVersion};

// In-document navigation does not reload the app or discard the draft.
function isDocumentNavigation(page:Page,request:Request) {
  return request.isNavigationRequest() && request.resourceType()==='document' && request.frame()===page.mainFrame();
}

test('both Home Screen apps offer a full reload without browser chrome',async({page})=>{
  await page.route('**/api/v1/auth/me',route=>route.fulfill({status:401,json:{error:'not_authenticated'}}));
  await page.route('**/api/v1/kiosk/status',route=>route.fulfill({json:{status:'unpaired'}}));
  for(const path of ['/admin/','/kiosk/']){
    await page.goto(path+'?synthetic=preserved'+(path==='/kiosk/'?'#test-route':''));
    const reload=page.getByRole('button',{name:'Reload app'});
    await expect(reload).toBeEnabled();
    const navigation=page.waitForEvent('request',request=>isDocumentNavigation(page,request));
    await reload.click();
    const request=await navigation;
    expect(new URL(request.url()).searchParams.has('stark_reload')).toBe(true);
    expect(new URL(request.url()).searchParams.get('synthetic')).toBe('preserved');
    await expect(reload).toBeVisible();
    if(path==='/kiosk/')await expect(page).toHaveURL(/#test-route$/);
  }
});

test('resuming kiosk completes an approved pairing and refreshes activation without reloading',async({page})=>{
  await page.clock.install();
  let approved=false,active=false,claimed=false;
  let navigations=0;
  page.on('request',request=>{if(isDocumentNavigation(page,request))navigations++;});
  await page.route('**/api/v1/kiosk/status',route=>route.fulfill({json:!claimed?{status:'unpaired'}:{status:active?'active':'standby',device:{label:'Synthetic Pi',activation:active?{id:'activation'}:null}}}));
  await page.route('**/api/v1/kiosk/pair/start',route=>route.fulfill({json:{code:'ABC123DE45',expiresAt:new Date(Date.now()+600000).toISOString()}}));
  await page.route('**/api/v1/kiosk/pair/claim',route=>{claimed=approved;return route.fulfill({json:{pending:!claimed}});});
  await page.goto('/kiosk/');
  await page.getByRole('button',{name:'Generate pairing code'}).click();
  await expect(page.getByText('ABC123DE45')).toBeVisible();
  await expect(page.getByRole('button',{name:'Reload app'})).toBeDisabled();
  await page.getByRole('button',{name:'Check approval'}).click();
  await expect(page.getByText('Waiting for approval')).toBeVisible();
  await expect(page.getByRole('button',{name:'Check approval'})).toBeEnabled();
  approved=true;
  await page.clock.fastForward(2000);
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await expect(page.getByText('Waiting for a System Admin to activate this kiosk')).toBeVisible();
  active=true;
  await page.clock.fastForward(2000);
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await expect(page.getByRole('status',{name:'Kiosk activation status'}).filter({hasText:'Check-in closed'})).toBeVisible();
  expect(navigations).toBe(1);
});

test('admin detects a deployment on resume, waits for unsaved edits, then reloads only once',async({page})=>{
  test.skip(build==='local','Requires the versioned CI build');
  await page.clock.install();
  let next=false,navigations=0,probes=0;
  page.on('request',request=>{if(isDocumentNavigation(page,request))navigations++;});
  await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:actor},headers:{'x-stark-version':next?nextVersion:build}}));
  await page.route('**/api/v1/admin/users',route=>route.fulfill({json:{users:[actor]}}));
  await page.route('**/api/v1/version',route=>{probes++;return route.fulfill({json:{version:next?nextVersion:build},headers:{'x-stark-version':next?nextVersion:build}});});
  await page.goto('/admin/');
  await page.getByRole('button',{name:'User actions menu',exact:true}).click();
  await page.getByRole('menuitem',{name:'Add user',exact:true}).click();
  const email=page.getByLabel('Google email');
  // Wait for the initial staff fetch to enable the form before typing. Unlike
  // fill(), pressSequentially() does not wait for editability.
  await expect(email).toBeEditable();
  await email.pressSequentially('unsaved@example.com');
  await expect(email).toHaveValue('unsaved@example.com');
  await expect(page.locator('.admin-tab-content > section[data-reload-dirty]')).toHaveAttribute('data-reload-dirty','true');
  await email.blur();
  await expect(email).toHaveValue('unsaved@example.com');
  // Mark the actual document; an internal hash route change keeps this marker.
  await page.evaluate(()=>{document.documentElement.dataset.reloadTestDocument='original';});
  expect(navigations).toBe(1);
  next=true;
  await page.clock.fastForward(2000);
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  // A modal makes the header inaccessible until the dialog closes. Inspect
  // the indicator behind it without relaxing the modal or touching the draft.
  const update=page.locator('header button[aria-label="Update"]');
  await expect(update).toBeVisible();
  await expect(update).toHaveCSS('background-color','rgb(183, 72, 0)');
  await expect(update).toHaveText('');
  await expect(email).toHaveValue('unsaved@example.com');
  await expect(page.locator('.admin-tab-content > section[data-reload-dirty]')).toHaveAttribute('data-reload-dirty','true');
  await page.clock.fastForward(3000);
  await expect(email).toHaveValue('unsaved@example.com');
  await expect(page.locator('html')).toHaveAttribute('data-reload-test-document','original');
  expect(navigations).toBe(1);
  page.once('dialog',dialog=>dialog.dismiss());
  await page.keyboard.press('Escape');
  await expect(email).toHaveValue('unsaved@example.com');
  await email.fill('');
  await expect(page.locator('.admin-tab-content > section[data-reload-dirty]')).toHaveAttribute('data-reload-dirty','false');
  await email.blur();
  await page.clock.fastForward(2000);
  await expect.poll(()=>navigations).toBe(2);
  await expect(page.getByRole('heading',{name:'Users'})).toBeVisible();
  await expect(page.locator('html')).not.toHaveAttribute('data-reload-test-document','original');
  await page.clock.fastForward(5000);
  expect(navigations).toBe(2);
  expect(probes).toBeGreaterThanOrEqual(2);
});

test('kiosk waits for pairing before accepting an automatic update',async({page})=>{
  test.skip(build==='local','Requires the versioned CI build');
  await page.clock.install();
  let approved=false,paired=false,navigations=0;
  page.on('request',request=>{if(isDocumentNavigation(page,request))navigations++;});
  await page.route('**/api/v1/kiosk/status',route=>route.fulfill({json:paired?{status:'standby',device:{label:'Synthetic Pi',activation:null}}:{status:'unpaired'}}));
  await page.route('**/api/v1/kiosk/pair/start',route=>route.fulfill({headers,json:{code:'ABC123DE45',expiresAt:new Date(Date.now()+600000).toISOString()}}));
  await page.route('**/api/v1/kiosk/pair/claim',route=>{paired=approved;return route.fulfill({headers,json:{pending:!approved}});});
  await page.route('**/api/v1/version',route=>route.fulfill({headers,json:{version:nextVersion}}));
  await page.goto('/kiosk/');
  await page.getByRole('button',{name:'Generate pairing code'}).click();
  await expect(page.getByRole('button',{name:'Update',exact:true})).toBeDisabled();
  await page.clock.fastForward(3000);
  expect(navigations).toBe(1);
  await expect(page.getByText('ABC123DE45')).toBeVisible();
  approved=true;
  await page.getByRole('button',{name:'Check approval'}).click();
  await expect(page.getByText('Waiting for a System Admin to activate this kiosk')).toBeVisible();
  await page.clock.fastForward(2000);
  await expect.poll(()=>navigations).toBe(2);
  await expect(page.getByText('Waiting for a System Admin to activate this kiosk')).toBeVisible();
});

test('automatic updates retain the loaded kiosk if the server cannot be reached',async({page})=>{
  test.skip(build==='local','Requires the versioned CI build');
  await page.clock.install();
  let navigations=0,probes=0;
  page.on('request',request=>{if(isDocumentNavigation(page,request))navigations++;});
  await page.route('**/api/v1/kiosk/status',route=>route.fulfill({headers,json:{status:'unpaired'}}));
  await page.route('**/api/v1/version',route=>{probes++;return route.abort('internetdisconnected');});
  await page.goto('/kiosk/');
  const update=page.getByRole('button',{name:'Update',exact:true});
  await expect(update).toHaveCSS('background-color','rgb(183, 72, 0)');
  await page.clock.fastForward(5000);
  await expect.poll(()=>probes).toBeGreaterThan(0);
  expect(navigations).toBe(1);
  await expect(page.getByRole('heading',{name:'STARK Kiosk'})).toBeVisible();
});

test('kiosk automatically polls through approval and activation with accessible waiting indicators',async({page})=>{
  await page.clock.install();
  await page.emulateMedia({reducedMotion:'reduce'});
  let approved=false,active=false,claimed=false,navigations=0,claims=0,checks=0;
  page.on('request',request=>{if(isDocumentNavigation(page,request))navigations++;});
  await page.route('**/api/v1/kiosk/status',route=>{
    checks++;
    return route.fulfill({json:!claimed?{status:'unpaired'}:{status:active?'active':'standby',device:{label:'Synthetic Pi',activation:active?{id:'activation'}:null}}});
  });
  await page.route('**/api/v1/kiosk/pair/start',route=>route.fulfill({json:{code:'ABC123DE45',expiresAt:new Date(Date.now()+600000).toISOString()}}));
  await page.route('**/api/v1/kiosk/pair/claim',route=>{
    claims++;claimed=approved;
    return route.fulfill({json:{pending:!approved}});
  });
  await page.goto('/kiosk/');
  await page.getByRole('button',{name:'Generate pairing code'}).click();
  const pending=page.getByRole('status').filter({hasText:'Waiting for approval'});
  await expect(pending.locator('.stark-spinner')).toBeVisible();
  await expect(pending.locator('.stark-spinner')).toHaveCSS('animation-name','none');
  await page.clock.fastForward(6000);
  await expect.poll(()=>claims).toBeGreaterThan(0);
  await expect(page.getByRole('button',{name:'Check approval'})).toBeEnabled();
  approved=true;
  await page.clock.fastForward(6000);
  const standby=page.getByRole('status').filter({hasText:'Waiting for a System Admin to activate this kiosk'});
  await expect(standby.locator('.stark-spinner')).toBeVisible();
  active=true;
  await page.clock.fastForward(6000);
  await expect(page.getByRole('status',{name:'Kiosk activation status'}).filter({hasText:'Check-in closed'})).toBeVisible();
  await expect(page.locator('.stark-spinner')).toHaveCount(0);
  const previousChecks=checks;
  await page.clock.fastForward(6000);
  expect(checks).toBe(previousChecks);
  expect(navigations).toBe(1);
});

test('a continuously running kiosk picks up deployments and retries stale HTML without interaction',async({page})=>{
  test.skip(build==='local','Requires the versioned CI build');
  await page.clock.install();
  let deployed=false,navigations=0,checks=0,probes=0;
  page.on('request',request=>{if(isDocumentNavigation(page,request))navigations++;});
  await page.route('**/api/v1/kiosk/status',route=>{
    checks++;
    return route.fulfill({headers:{'x-stark-version':deployed?nextVersion:build},json:{status:'active',device:{label:'Synthetic Pi',activation:{id:'activation'}}}});
  });
  await page.route('**/api/v1/version',route=>{
    probes++;
    return route.fulfill({headers,json:{version:nextVersion}});
  });
  await page.goto('/kiosk/');
  await expect(page.getByRole('status',{name:'Kiosk activation status'}).filter({hasText:'Check-in closed'})).toBeVisible();
  await page.clock.fastForward(4*60_000);
  expect(checks).toBe(1);
  await page.clock.fastForward(61_000);
  await expect.poll(()=>checks).toBe(2);
  await expect(page.getByRole('button',{name:'Reset screen'})).toBeEnabled();
  expect(navigations).toBe(1);
  expect(probes).toBe(0);
  deployed=true;
  // No clicks, focus events, or explicit refreshes after initial navigation.
  await page.clock.fastForward(5*60_000+1000);
  await expect(page.getByRole('button',{name:'Update',exact:true})).toBeVisible();
  await page.clock.fastForward(2000);
  await expect.poll(()=>navigations).toBe(2);
  await expect(page.getByRole('status',{name:'Kiosk activation status'}).filter({hasText:'Check-in closed'})).toBeVisible();
  const firstReload=new URL(page.url()).searchParams.get('stark_reload');
  expect(firstReload).toBeTruthy();
  // The test server still serves the original bundle, simulating stale HTML
  // during a rollout. Avoid a loop, but allow another unattended attempt.
  await page.clock.fastForward(60_000);
  await expect(page.getByRole('button',{name:'Update',exact:true})).toBeVisible();
  await page.clock.fastForward(2000);
  expect(navigations).toBe(2);
  expect(probes).toBe(1);
  const previousChecks=checks;
  await page.clock.fastForward(5*60_000);
  await expect.poll(()=>checks).toBeGreaterThan(previousChecks);
  await expect(page.getByRole('button',{name:'Update',exact:true})).toBeEnabled();
  await expect(page.getByRole('button',{name:'Reset screen'})).toHaveCount(0);
  await page.clock.fastForward(2000);
  await expect.poll(()=>navigations).toBe(3);
  await expect(page.getByRole('status',{name:'Kiosk activation status'}).filter({hasText:'Check-in closed'})).toBeVisible();
  expect(new URL(page.url()).searchParams.get('stark_reload')).not.toBe(firstReload);
  await page.clock.fastForward(60_000);
  await page.clock.fastForward(2000);
  expect(navigations).toBe(3);
  expect(probes).toBe(2);
});

test('a stalled automatic update probe releases its resources and retries after normal status traffic',async({page})=>{
  test.skip(build==='local','Requires the versioned CI build');
  await page.clock.install();
  let checks=0,navigations=0;
  page.on('request',request=>{if(isDocumentNavigation(page,request))navigations++;});
  await page.addInitScript(()=>{
    const real=window.fetch;
    let first=true;
    window.fetch=(input,init)=>{
      if(first&&typeof input==='string'&&input==='/api/v1/version'){
        first=false;
        document.documentElement.dataset.updateProbe='pending';
        return new Promise((_resolve,reject)=>{
          init?.signal?.addEventListener('abort',()=>{
            document.documentElement.dataset.updateProbe='aborted';
            reject(new DOMException('Aborted','AbortError'));
          },{once:true});
        });
      }
      return real(input,init);
    };
  });
  await page.route('**/api/v1/kiosk/status',route=>{
    checks++;
    return route.fulfill({headers,json:{status:'active',device:{id:'synthetic',label:'Synthetic Pi',activation:{id:'activation'}}}});
  });
  await page.route('**/api/v1/version',route=>route.fulfill({headers,json:{version:nextVersion}}));
  await page.goto('/kiosk/');
  await expect(page.getByRole('button',{name:'Update',exact:true})).toBeVisible();
  await page.clock.fastForward(2000);
  await expect(page.locator('html')).toHaveAttribute('data-update-probe','pending');
  await page.clock.fastForward(9000);
  await expect(page.locator('html')).toHaveAttribute('data-update-probe','aborted');
  expect(navigations).toBe(1);
  const before=checks;
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await expect.poll(()=>checks).toBeGreaterThan(before);
  await page.clock.fastForward(2000);
  await expect.poll(()=>navigations).toBe(2);
});
