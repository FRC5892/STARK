import {expectStandardFields} from './shared-form-checks';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { Router } from 'express';
import { createApp } from '../../apps/server/dist/app.js';
import { test,expect } from './kiosk-clock-fixture';

test('kiosk, enrollment and admin shells load independently', async ({ page }) => {
  await page.goto('/kiosk/');
  await expect(page.getByRole('heading', { name: 'STARK Kiosk',level:1 })).toBeVisible();
  await expect(page.getByRole('status',{name:'Kiosk activation status'})).toHaveText('Unavailable');
  await page.goto('/enrollment/');
  await expect(page.getByRole('heading', { name: 'Enrollment link needed' })).toBeVisible();
  let releaseSessionCheck!: () => void;
  const sessionCheck = new Promise<void>(resolve => { releaseSessionCheck = resolve; });
  await page.route('**/api/v1/auth/me', async route => {
    await sessionCheck;
    await route.fallback();
  });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const signInStatus = page.getByRole('status').filter({ hasText: 'Checking sign-in…' });
  try {
    await page.goto('/admin/');
    await expect(signInStatus).toBeVisible();
    const spinner = signInStatus.locator('.rt-Spinner');
    await expect(spinner).toBeVisible();
    await expect(spinner).toHaveAttribute('aria-hidden','true');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(spinner).toHaveCount(0);
    await expect(signInStatus).toBeVisible();
  } finally {
    releaseSessionCheck();
  }
  await expect(page.getByRole('heading', { name: 'Can’t open Admin' })).toBeVisible();
  await expect(signInStatus).toHaveCount(0);
});

test('Users screen is restricted to system administrators and supports approvals', async ({page})=>{
  const owner={id:'owner',email:'synthetic-admin@gmail.com',displayName:'Synthetic Admin',role:'SYSTEM_ADMIN'};
  let currentRole='SYSTEM_ADMIN';
  const users=[{...owner,active:true,bound:true}];
  let accountListReads=0;
  await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:{...owner,role:currentRole}}}));
  await page.route('**/api/v1/admin/users',async route=>{
    if(route.request().method()==='POST'){
      const data=route.request().postDataJSON();
      expect(data).toEqual({email:'synthetic-mentor@gmail.com',role:'MENTOR'});
      const user={...data,id:'mentor',displayName:null,active:true,bound:false};
      users.push(user);
      await route.fulfill({status:201,json:{user}});
    }else{
      accountListReads++;
      await route.fulfill({json:{users}});
    }
  });
  // A bookmark to the previous Settings view still opens Users.
  await page.goto('/admin/?view=settings');
  await expect(page.getByRole('heading',{name:'Users'})).toBeVisible();
  await expect(page.getByRole('navigation',{name:'Admin navigation'}).getByRole('link',{name:'Settings',exact:true})).toHaveAttribute('aria-current','page');
  await expect(page.getByRole('navigation',{name:'Settings navigation'}).getByRole('radio',{name:'Users',exact:true})).toHaveAttribute('aria-checked','true');
  await expect(page.getByRole('heading',{name:'User accounts',exact:true})).toHaveCount(0);
  await expect(page.getByRole('table',{name:'User accounts'}).or(page.getByRole('list',{name:'User accounts'}))).toBeVisible();
  const adminActions=page.getByRole('group',{name:'User actions'});
  await expect(page.getByText('Mentors manage students and attendance',{exact:false})).toBeVisible();
  const adminActionsButtons=adminActions.getByRole('button');
  await expect(adminActionsButtons).toHaveCount(1);
  await expect(adminActionsButtons).toHaveAccessibleName('User actions menu');
  const initialAccountReads=accountListReads;
  await page.getByRole('button',{name:'Reload app',exact:true}).click();
  await expect.poll(()=>accountListReads).toBe(initialAccountReads+1);
  const addAdmin=page.getByRole('dialog',{name:'Add user'});
  await expect(addAdmin).toHaveCount(0);
  await page.getByRole('button',{name:'User actions menu',exact:true}).click();
  await expect(page.getByRole('menuitem')).toHaveText(['Add user','History']);
  await expect(page.getByRole('menuitem').first().locator('svg[aria-hidden="true"]')).toBeVisible();
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/admin-operations-menu.png',animations:'disabled'});
  await page.getByRole('menuitem',{name:'Add user',exact:true}).click();
  await expectStandardFields(addAdmin,2);
  if(process.env.STARK_PREVIEW_DIR)await addAdmin.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Add user dialog.png',animations:'disabled'});
  const adminEmail=addAdmin.getByRole('textbox',{name:'Google account email'});
  await expect(adminEmail).toHaveAttribute('type','email');
  await expect(adminEmail).toHaveAttribute('data-reload-value','');
  await adminEmail.fill('discard@example.com');
  page.once('dialog',dialog=>dialog.dismiss());
  await addAdmin.getByRole('button',{name:'Cancel'}).click();
  await expect(addAdmin.getByLabel('Google account email')).toHaveValue('discard@example.com');
  page.once('dialog',dialog=>dialog.accept());
  await addAdmin.getByRole('button',{name:'Cancel'}).click();
  await expect(addAdmin).toHaveCount(0);
  await expect(adminActions.getByRole('button',{name:'User actions menu'})).toBeFocused();
  await page.getByRole('button',{name:'User actions menu',exact:true}).click();
  await page.getByRole('menuitem',{name:'Add user',exact:true}).click();
  await expect(addAdmin.getByLabel('Google account email')).toHaveValue('');
  await expect(addAdmin.getByRole('heading',{name:'Add user'})).toBeVisible();
  await addAdmin.getByLabel('Google account email').fill('synthetic-mentor@gmail.com');
  await addAdmin.getByRole('button',{name:'Add',exact:true}).click();
  await expect(addAdmin).toHaveCount(0);
  const toast=page.getByRole('group',{name:'User added',exact:true});
  await expect(toast).toContainText('They can sign in with this email if their Google account allows access');
  await expect(toast.getByRole('button',{name:'Dismiss notification'})).toBeVisible();
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/STARK admin approved toast.png',animations:'disabled'});
  await toast.getByRole('button',{name:'Dismiss notification'}).click();
  await expect(toast).toHaveCount(0);
  const accounts=page.getByRole('region',{name:'User accounts',exact:true});
  const mentorAccount=accounts.getByRole('row').or(accounts.getByRole('listitem')).filter({hasText:'synthetic-mentor@gmail.com'});
  await expect(mentorAccount.getByText('Pending',{exact:true})).toBeVisible();
  await expect(mentorAccount.getByText('synthetic-mentor@gmail.com',{exact:true})).toBeVisible();
  currentRole='MENTOR';
  await page.route('**/api/v1/admin/students/search',route=>route.fulfill({json:{students:[],total:0,matched:0,hasMore:false}}));
  await page.goto('/admin/?view=kiosks');
  await expect(page.getByText('Mentor',{exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Users'})).toHaveCount(0);
  await expect(page.getByRole('link',{name:'Settings',exact:true})).toHaveCount(0);
  await expect(page.getByRole('navigation',{name:'Settings navigation'})).toHaveCount(0);
  await expect(page.getByRole('radio',{name:'Kiosks',exact:true})).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Students',exact:true})).toBeVisible();
  await expect(page.getByLabel('Pairing code')).toHaveCount(0);
});

test('one kiosk route supports mobile pairing, standby and activation',async({page})=>{
  await page.setViewportSize({width:320,height:640});
  let state='unpaired';
  await page.route('**/api/v1/kiosk/status',route=>route.fulfill({json:state==='unpaired'?{status:state}:{status:state,device:{label:'Synthetic kiosk',activation:state==='active'?{id:'activation'}:null}}}));
  await page.route('**/api/v1/kiosk/pair/start',route=>route.fulfill({json:{code:'ABC123DE45',expiresAt:new Date(Date.now()+600000).toISOString()}}));
  await page.route('**/api/v1/kiosk/pair/claim',route=>{state='standby';return route.fulfill({json:{pending:false}});});
  await page.goto('/kiosk/');
  await page.getByRole('button',{name:'Generate pairing code'}).click();
  await expect(page.getByText('ABC123DE45')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.getByRole('button',{name:'Check approval'}).click();
  await expect(page.getByText('Waiting for activation')).toBeVisible();
  state='active';
  await page.getByRole('button',{name:'Refresh kiosk status and roster'}).click();
  await expect(page.getByRole('status',{name:'Kiosk activation status'}).filter({hasText:'Check-in closed'})).toBeVisible();
  await page.setViewportSize({width:900,height:500});
  await expect(page.getByText('Check-in isn’t open yet',{exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Attendance kiosk'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Scan or use keypad'})).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(900);
});

test('administrator can pair and enable or disable from mobile device management',async({page})=>{
  await page.setViewportSize({width:320,height:720});
  await page.emulateMedia({colorScheme:'light'});
  const admin={id:'owner',email:'synthetic-admin@gmail.com',displayName:'Synthetic Admin',role:'SYSTEM_ADMIN'};
  let devices:Array<{id:string;label:string;status:string;registeredAt:string;revokedAt:null;lastSeenAt:null;activation:null|{id:string;openedAt:string}}>=[];
  const registeredAt=new Date().toISOString();
  await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:admin}}));
  await page.route('**/api/v1/admin/users',route=>route.fulfill({json:{users:[{...admin,active:true,bound:true}]}}));
  let kioskListReads=0;
  await page.route('**/api/v1/admin/kiosks',route=>{
    kioskListReads++;
    return route.fulfill({json:{devices}});
  });
  await page.route('**/api/v1/admin/kiosks/pair',route=>{
    expect(route.request().postDataJSON()).toEqual({code:'ABC123DE45',label:'Synthetic Pi'});
    devices=[{id:'synthetic-pi',label:'Synthetic Pi',status:'standby',registeredAt,revokedAt:null,lastSeenAt:null,activation:null},{id:'synthetic-iphone',label:'Synthetic iPhone',status:'active',registeredAt,revokedAt:null,lastSeenAt:null,activation:{id:'iphone-activation',openedAt:registeredAt}}];
    return route.fulfill({status:201,json:{device:devices[0]}});
  });
  await page.route('**/api/v1/admin/kiosks/synthetic-pi/activate',route=>{
    expect(route.request().postDataJSON()).toEqual({expectedActivationId:null});
    devices[0]={...devices[0],status:'active',activation:{id:'synthetic-activation',openedAt:registeredAt}};
    return route.fulfill({json:{ok:true}});
  });
  await page.route('**/api/v1/admin/kiosks/synthetic-pi/deactivate',route=>{
    expect(route.request().postDataJSON()).toEqual({expectedActivationId:'synthetic-activation'});
    devices[0]={...devices[0],status:'standby',activation:null};
    return route.fulfill({json:{ok:true}});
  });
  await page.goto('/admin/');
  await expect(page.getByRole('heading',{name:'Users'})).toBeVisible();
  await expect(page.getByLabel('Pairing code')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Reload app',exact:true})).toBeEnabled();
  const kiosksTab=page.getByRole('radio',{name:'Kiosks',exact:true});
  await kiosksTab.click();
  await expect(kiosksTab).toHaveAttribute('aria-checked','true');
  const kioskActions=page.getByRole('group',{name:'Kiosk actions'});
  await expect(page.getByText('Activate each kiosk you want ready to scan',{exact:false})).toBeVisible();
  const kioskActionsButtons=kioskActions.getByRole('button');
  await expect(kioskActionsButtons).toHaveCount(1);
  await expect(kioskActionsButtons).toHaveAccessibleName('Kiosk actions menu');
  const addKiosk=page.getByRole('dialog',{name:'Add kiosk'});
  const kioskUrl=new URL('/kiosk/',page.url()).href;
  await expect(page.getByRole('link',{name:kioskUrl})).toHaveAttribute('href',kioskUrl);
  await expect(addKiosk).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Registered kiosks',exact:true})).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Users'})).toHaveCount(0);
  await expect(page.getByText('No kiosks yet')).toBeVisible();
  const initialKioskReads=kioskListReads;
  await page.getByRole('button',{name:'Reload app',exact:true}).click();
  await expect.poll(()=>kioskListReads).toBe(initialKioskReads+1);
  await page.getByRole('button',{name:'Kiosk actions menu',exact:true}).click();
  await expect(page.getByRole('menuitem')).toHaveText(['Add kiosk','History']);
  await expect(page.getByRole('menuitem').first().locator('svg[aria-hidden="true"]')).toBeVisible();
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/kiosk-operations-menu.png',animations:'disabled'});
  await page.getByRole('menuitem',{name:'Add kiosk',exact:true}).click();
  await expect(addKiosk).toBeVisible();
  await expectStandardFields(addKiosk,2);
  if(process.env.STARK_PREVIEW_DIR)await addKiosk.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Add kiosk dialog.png',animations:'disabled'});
  const pairingCode=addKiosk.getByRole('textbox',{name:'Pairing code'});
  await expect(pairingCode).toHaveAttribute('maxlength','10');
  await expect(pairingCode).toHaveAttribute('data-reload-value','');
  await pairingCode.fill('ABC123DE45');
  await page.getByLabel('Kiosk name',{exact:true}).fill('Synthetic Pi');
  await addKiosk.getByRole('button',{name:'Add',exact:true}).click();
  await expect(addKiosk).toHaveCount(0);
  await expect(kioskActionsButtons).toBeFocused();
  const approvalToast=page.getByRole('group',{name:'Kiosk added',exact:true});
  await expect(approvalToast).toBeVisible();
  await approvalToast.getByRole('button',{name:'Dismiss notification'}).click();
  await expect(page.locator('[data-kiosk-record]').filter({hasText:'Synthetic Pi'}).getByText('Disabled',{exact:true}).filter({visible:true})).toBeVisible();
  const kioskCard=page.locator('[data-kiosk-record]').filter({hasText:'Synthetic Pi'});
  const backupCard=page.locator('[data-kiosk-record]').filter({hasText:'Synthetic iPhone'});
  const kioskEdit=page.getByRole('dialog',{name:'Edit kiosk'});
  const editButton=kioskCard.getByRole('button',{name:'Edit Synthetic Pi'});
  const status=kioskEdit.getByRole('switch',{name:'Kiosk status'});
  const saveKiosk=kioskEdit.getByRole('button',{name:'Save'});
  await expect(kioskCard.getByRole('switch',{name:'Test mode'})).not.toBeChecked();
  await expect(kioskCard.getByRole('switch',{name:'Kiosk status'})).toHaveCount(0);
  await editButton.click();
  await expectStandardFields(kioskEdit,1);
  await expect(status).not.toBeChecked();
  const fieldLabel=kioskEdit.locator('label').filter({hasText:'Kiosk status'});
  await expect(fieldLabel).toBeVisible();
  await expect(kioskEdit.getByLabel('Kiosk status',{exact:true})).toHaveRole('switch');
  const [labelBox,switchBox]=await Promise.all([fieldLabel.boundingBox(),status.boundingBox()]);
  expect(switchBox!.y).toBeGreaterThanOrEqual(labelBox!.y+labelBox!.height);
  expect(Math.abs(switchBox!.x-labelBox!.x)).toBeLessThanOrEqual(1);
  await status.click();
  await expect(status).toBeChecked();
  if(process.env.STARK_PREVIEW_DIR)await kioskEdit.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Kiosk status switch.png',animations:'disabled'});
  await expect(kioskEdit.getByRole('switch',{name:'Test mode'})).toHaveCount(0);
  await expect(kioskEdit.getByRole('button',{name:'Revoke'})).toBeVisible();
  await saveKiosk.click();
  const activateConfirm=page.getByRole('dialog',{name:'Activate Synthetic Pi?'});
  if(process.env.STARK_PREVIEW_DIR)await activateConfirm.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Activate kiosk confirmation.png',animations:'disabled'});
  await activateConfirm.getByRole('button',{name:'Cancel'}).click();
  await expect(kioskEdit).toBeVisible();
  await expect(saveKiosk).toBeFocused();
  await saveKiosk.click();
  await activateConfirm.getByRole('button',{name:'Activate'}).click();
  await expect(kioskEdit).toHaveCount(0);
  await expect(kioskCard.getByText('Active',{exact:true})).toHaveClass(/rt-Badge/);
  await expect(backupCard.getByText('Active',{exact:true})).toBeVisible();
  await page.emulateMedia({colorScheme:'dark'});
  await expect(kioskCard.getByRole('button')).toHaveText(['Edit']);
  await editButton.click();
  await kioskEdit.getByRole('button',{name:'Revoke'}).click();
  await page.getByRole('dialog',{name:'Revoke Synthetic Pi?'}).getByRole('button',{name:'Cancel'}).click();
  await expect(kioskEdit).toBeVisible();
  await kioskEdit.getByRole('button',{name:'Cancel'}).click();
  await expect(kioskCard.getByText('Active',{exact:true}).filter({visible:true})).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  // Model both a normal viewport and a Home Screen safe area. The dock
  // should reach the viewport edge, with tab labels below the system inset.
  await page.setViewportSize({width:320,height:420});
  const navigation=page.getByRole('navigation',{name:'Admin navigation'});
  for(const inset of [0,47]){
    await page.evaluate(top=>{
      document.documentElement.style.setProperty('--admin-tab-top-inset',top+'px');
      window.scrollTo(0,document.documentElement.scrollHeight);
    },inset);
    await expect(page.getByRole('heading',{name:'STARK Admin',exact:true})).not.toBeInViewport();
    await expect(navigation).toBeInViewport({ratio:0.9});
    await expect.poll(()=>navigation.evaluate(nav=>{
      const dock=nav.parentElement!;
      const mask=getComputedStyle(dock,'::before');
      return [Math.round(dock.getBoundingClientRect().top),Math.round(nav.getBoundingClientRect().top),parseFloat(mask.blockSize)];
    })).toEqual([0,inset,inset]);
  }
  await page.evaluate(()=>document.documentElement.style.removeProperty('--admin-tab-top-inset'));
  for(const width of [669,951]){
    await page.setViewportSize({width,height:600});
    const actions=kioskCard.locator('.kiosk-table-actions');
    await expect(actions.getByRole('button',{name:'Edit Synthetic Pi'})).toBeVisible();
    await expect(actions.getByRole('button',{name:'Revoke'})).toHaveCount(0);
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await expect(page.getByRole('table',{name:'Registered kiosks'})).toBeVisible();
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/two-active-kiosks.png',animations:'disabled'});
  await editButton.click();
  await expect(status).toBeChecked();
  await status.click();
  await saveKiosk.click();
  await page.getByRole('dialog',{name:'Disable Synthetic Pi?'}).getByRole('button',{name:'Disable'}).click();
  await expect(kioskEdit).toHaveCount(0);
  await expect(kioskCard.getByText('Disabled',{exact:true}).filter({visible:true})).toBeVisible();
  await expect(backupCard.getByText('Active',{exact:true})).toBeVisible();
  await expect(kioskCard).not.toHaveCSS('background-color','rgb(24, 46, 39)');
  await expect(kioskCard.getByRole('textbox')).toHaveCount(0);
  let renameWrites=0;
  await page.route('**/api/v1/admin/kiosks/synthetic-pi',route=>{
    expect(route.request().method()).toBe('PATCH');
    expect(route.request().postDataJSON()).toEqual({label:'Workshop kiosk'});
    renameWrites++;
    if(renameWrites===1)return route.fulfill({status:503,json:{error:'unavailable'}});
    devices[0]={...devices[0],label:'Workshop kiosk'};
    return route.fulfill({json:{device:devices[0]}});
  });
  await page.setViewportSize({width:390,height:844});
  const renameButton=editButton;
  const renameDialog=kioskEdit;
  await renameButton.click();
  const nameField=renameDialog.getByRole('textbox',{name:'Kiosk name'});
  const saveName=renameDialog.getByRole('button',{name:'Save'});
  await expect(nameField).toHaveValue('Synthetic Pi');
  await expect(saveName).toBeDisabled();
  await nameField.fill('Discarded edit');
  await renameDialog.getByRole('button',{name:'Cancel'}).click();
  await expect(renameDialog).toHaveCount(0);
  await expect(renameButton).toBeFocused();
  expect(renameWrites).toBe(0);
  await renameButton.click();
  await expect(nameField).toHaveValue('Synthetic Pi');
  await nameField.fill('Workshop kiosk');
  if(process.env.STARK_PREVIEW_DIR)await renameDialog.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Edit kiosk dialog.png'});
  await saveName.click();
  await expect(renameDialog.getByRole('alert')).toBeVisible();
  await expect(nameField).toHaveValue('Workshop kiosk');
  await saveName.click();
  await expect(renameDialog).toHaveCount(0);
  await expect(page.locator('[data-kiosk-record]').filter({hasText:'Workshop kiosk'})).toBeVisible();
  expect(renameWrites).toBe(2);

  // Revoking a standby kiosk must not send the active backup's activation ID.
  await page.route('**/api/v1/admin/kiosks/synthetic-pi/revoke',route=>{
    expect(route.request().postDataJSON()).toEqual({expectedActivationId:null});
    devices[0]={...devices[0],status:'revoked',activation:null};
    return route.fulfill({json:{ok:true}});
  });
  const renamedCard=page.locator('[data-kiosk-record]').filter({hasText:'Workshop kiosk'});
  await renamedCard.getByRole('button',{name:'Edit Workshop kiosk'}).click();
  await kioskEdit.getByRole('button',{name:'Revoke'}).click();
  await page.getByRole('dialog',{name:'Revoke Workshop kiosk?'}).getByRole('button',{name:'Revoke'}).click();
  await expect(kioskEdit).toHaveCount(0);
  await expect(renamedCard.getByText('Revoked',{exact:true})).toBeVisible();
  await expect(renamedCard.getByRole('button',{name:/Edit/})).toHaveCount(0);
  await expect(backupCard.getByText('Active',{exact:true})).toBeVisible();
});

test('signed-out admin aligns sign-in and keeps the week-long session opt-in',async({page})=>{
  await page.route('**/api/v1/auth/me',route=>route.fulfill({status:401,json:{error:'not_authenticated'}}));
  await page.route(url=>url.pathname==='/api/v1/auth/google',route=>route.fulfill({contentType:'text/html',body:'<p>Simulated sign-in request</p>'}));
  const signIn=page.getByRole('button',{name:'Sign in with Google'});
  const remember=page.getByRole('checkbox',{name:'Keep me signed in'});
  const center=async (locator:typeof signIn)=>{
    const box=await locator.boundingBox();
    expect(box).not.toBeNull();
    return box!.x+box!.width/2;
  };
  for(const width of [320,951]){
    await page.setViewportSize({width,height:720});
    await page.goto('/admin/');
    await expect(remember).not.toBeChecked();
    const shell=await center(page.getByRole('main'));
    expect(await center(page.getByRole('heading',{name:'STARK Admin'}))).toBeCloseTo(shell,0);
    expect(await center(signIn)).toBeCloseTo(shell,0);
    const buttonBounds=await signIn.boundingBox();
    const checkboxBounds=await remember.boundingBox();
    const noteBounds=await page.getByText('Leave unchecked on shared devices',{exact:true}).boundingBox();
    expect(buttonBounds).not.toBeNull();
    expect(checkboxBounds).not.toBeNull();
    expect(noteBounds).not.toBeNull();
    expect(checkboxBounds!.y).toBeGreaterThanOrEqual(buttonBounds!.y+buttonBounds!.height);
    expect(noteBounds!.y).toBeGreaterThanOrEqual(checkboxBounds!.y+checkboxBounds!.height);
    const titleBounds=await page.getByRole('heading',{name:'STARK Admin'}).boundingBox();
    const shellBounds=await page.getByRole('main').boundingBox();
    const reloadBounds=await page.getByRole('button',{name:'Reload app'}).boundingBox();
    expect(titleBounds).not.toBeNull();
    expect(shellBounds).not.toBeNull();
    expect(reloadBounds).not.toBeNull();
    const groupMiddle=(titleBounds!.y+noteBounds!.y+noteBounds!.height)/2;
    const goldenSection=(3-Math.sqrt(5))/2;
    expect(Math.abs(groupMiddle-(shellBounds!.y+shellBounds!.height*goldenSection))).toBeLessThanOrEqual(2);
    expect(reloadBounds!.y+reloadBounds!.height).toBeLessThanOrEqual(titleBounds!.y);
    const request=page.waitForRequest(request=>new URL(request.url()).pathname==='/api/v1/auth/google');
    if(width===951)await remember.check();
    await signIn.click();
    const loginRequest=await request;
    expect(loginRequest.method()).toBe(width===951?'POST':'GET');
    if(width===951) expect(await loginRequest.headerValue('origin')).toBe(new URL(loginRequest.url()).origin);
    await expect(page.getByText('Simulated sign-in request')).toBeVisible();
  }
});

test('Admin sign-in follows the cross-origin Google redirect in both modes',async({page})=>{
  const google='https://accounts.google.com/o/oauth2/v2/auth?stark_e2e=1';
  const auth=Router();
  auth.get('/auth/me',(_req,res)=>{res.status(401).json({error:'not_authenticated'});});
  // Use a real same-origin network response. A redirect synthesized with
  // route.fulfill does not reliably enter Playwright's next-URL routing.
  auth.all('/auth/google',(req,res)=>{
    if(req.method==='POST'&&req.get('origin')!=='http://'+req.get('host')){
      res.status(403).end();
      return;
    }
    res.redirect(302,google);
  });
  const assetsRoot=fileURLToPath(new URL('../../apps/server/dist/web/',import.meta.url));
  const server=createApp({assetsRoot,version:'test',checkDatabase:async()=>{},humanAuth:auth}).listen(0,'127.0.0.1');
  try {
    await once(server,'listening');
    const address=server.address();
    if (!address || typeof address==='string') throw new Error('Missing test server port');
    const admin='http://127.0.0.1:'+address.port+'/admin/';
    // Intercept the redirected request at Chromium's network layer. Playwright's
    // page.route does not re-route the second leg of this form navigation.
    const cdp=await page.context().newCDPSession(page);
    cdp.on('Fetch.requestPaused',async event=>{
      await cdp.send('Fetch.fulfillRequest',{
        requestId:event.requestId,responseCode:200,
        responseHeaders:[{name:'Content-Type',value:'text/html'}],
        body:Buffer.from('<p>Simulated Google sign-in</p>').toString('base64'),
      });
    });
    await cdp.send('Fetch.enable',{patterns:[{urlPattern:'https://accounts.google.com/*'}]});
    for(const remember of [false,true]){
      await page.goto(admin);
      if(remember)await page.getByRole('checkbox',{name:'Keep me signed in'}).check();
      await page.getByRole('button',{name:'Sign in with Google'}).click();
      await expect(page.getByText('Simulated Google sign-in')).toBeVisible();
    }
  } finally {
    server.close();
    server.closeAllConnections();
  }
});

test('the Kiosk number pad can pair, recover, and reload without a pointer',async({page})=>{
  let state='unpaired', approved=false, unavailable=false;
  await page.route('**/api/v1/kiosk/status',route=>unavailable
    ?route.fulfill({status:503,json:{error:'unavailable'}})
    :route.fulfill({json:state==='unpaired'?{status:state}:{status:state,device:{label:'Synthetic keypad kiosk',activation:null}}}));
  await page.route('**/api/v1/kiosk/pair/start',route=>route.fulfill({json:{code:'123ABC456D',expiresAt:new Date(Date.now()+600000).toISOString()}}));
  await page.route('**/api/v1/kiosk/pair/claim',route=>{
    if(approved)state='standby';
    return route.fulfill({status:approved?200:202,json:{pending:!approved}});
  });
  await page.goto('/kiosk/');
  const badge=page.getByRole('status',{name:'Kiosk activation status'});
  await expect(page.getByRole('button',{name:'Generate pairing code'})).toBeEnabled();
  await page.keyboard.press('NumpadEnter');
  await expect(page.getByText('123ABC456D')).toBeVisible();
  await expect(page.getByRole('button',{name:'Reload app'})).toBeDisabled();
  await page.keyboard.press('NumpadAdd');
  await expect(page.getByText('123ABC456D')).toBeVisible();
  expect(new URL(page.url()).searchParams.has('stark_reload')).toBe(false);

  approved=true;
  await page.keyboard.press('NumpadEnter');
  await expect(badge).toHaveText('Disabled');
  unavailable=true;
  await page.keyboard.press('NumpadEnter');
  await expect(page.getByRole('button',{name:'Retry connection'})).toBeEnabled();
  unavailable=false;
  await page.keyboard.press('NumpadEnter');
  await expect(badge).toHaveText('Disabled');

  await page.keyboard.press('NumpadAdd');
  await expect(page).toHaveURL(/stark_reload=/);
  await expect(badge).toHaveText('Disabled');
});
