import { expect,test } from '@playwright/test';

test('a previously opened kiosk relaunches offline and reconnects before accepting scans',async({context,page})=>{
  await page.setViewportSize({width:390,height:844});
  const expiry=new Date(Date.now()+30*60_000).toISOString();
  const id='98c0a0bc-3bb3-4a4b-b7f8-af9c596ff060';
  const status={status:'standby',device:{id,label:'Synthetic kiosk',activation:null,test:{id,expiresAt:expiry}},rosterAvailable:true};
  let requests=0,scans=0,failStatus=false,holdStatus=false;
  let release!:()=>void;
  const hold=new Promise<void>(resolve=>{release=resolve;});
  await context.route('**/api/v1/kiosk/status',async route=>{
    requests++;
    if(failStatus)return route.abort('timedout');
    if(holdStatus)await hold;
    await route.fulfill({json:status});
  });
  await context.route('**/api/v1/kiosk/attendance/test',route=>{scans++;return route.fulfill({json:{outcome:'checked_in'}});});
  const badge=(p:typeof page)=>p.getByRole('status',{name:'Kiosk activation status'});
  await page.goto('/kiosk/');
  await expect(badge(page)).toHaveText('Test mode');
  await expect.poll(()=>page.evaluate(()=>Boolean(navigator.serviceWorker.controller))).toBe(true);
  const cached=await page.evaluate(async()=>{
    const names=await caches.keys();
    const requests=await Promise.all(names.map(async name=>(await caches.open(name)).keys()));
    return requests.flat().map(request=>new URL(request.url).pathname);
  });
  expect(cached.length).toBeGreaterThan(2);
  expect(cached.every(path=>path.startsWith('/kiosk/'))).toBe(true);
  expect(cached.some(path=>/offline-shell.*\.html$/.test(path))).toBe(true);
  await page.close();
  await context.setOffline(true);
  const reopened=await context.newPage();
  await reopened.setViewportSize({width:390,height:844});
  const navigation=await reopened.goto('/kiosk/');
  expect(navigation?.fromServiceWorker()).toBe(true);
  await expect(badge(reopened)).toHaveText('Offline');
  const reconnecting=reopened.getByText('Trying to reconnect');
  const spinner=reconnecting.locator('.stark-spinner');
  await expect(reconnecting).toBeVisible();
  await expect(spinner).toHaveAttribute('aria-hidden','true');
  await expect(spinner).toHaveCSS('animation-name','stark-spin');
  await reopened.emulateMedia({reducedMotion:'reduce'});
  await expect(spinner).toHaveCSS('animation-name','none');
  await reopened.emulateMedia({reducedMotion:'no-preference'});
  await expect(reopened.getByText('Attendance is offline',{exact:true})).toHaveCount(0);
  await expect(reopened.getByRole('heading',{name:'Attendance kiosk',exact:true})).toHaveCount(0);
  await reopened.keyboard.type('STARK:00000000001234');
  await reopened.keyboard.press('Enter');
  expect(scans).toBe(0);
  const reload=await reopened.goto('/kiosk/?stark_reload=offline');
  expect(reload?.fromServiceWorker()).toBe(true);
  await expect(badge(reopened)).toHaveText('Offline');
  if(process.env.STARK_PREVIEW_DIR)await reopened.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Kiosk offline launch.png'});
  failStatus=true;
  const failed=reopened.waitForEvent('requestfailed',request=>request.url().endsWith('/api/v1/kiosk/status'));
  await context.setOffline(false);
  await failed;
  await expect(badge(reopened)).toHaveText('Offline');
  holdStatus=true;
  failStatus=false;
  const baseline=requests;
  try{
    await expect.poll(()=>requests).toBeGreaterThan(baseline);
    await reopened.keyboard.type('STARK:00000000001234');
    await reopened.keyboard.press('Enter');
    expect(scans).toBe(0);
  }finally{release();}
  await expect(badge(reopened)).toHaveText('Test mode');
  // The scanner panel appears as soon as status returns, but barcode
  // capture stays disabled until the saved-scan queue has loaded from IndexedDB.
  await expect(reopened.getByRole('button',{name:'Scan or use keypad'})).toBeEnabled();
  await reopened.keyboard.type('STARK:00000000001234');
  await reopened.keyboard.press('Enter');
  await expect.poll(()=>scans).toBe(1);
  await expect(reopened.getByText('Checked in',{exact:true})).toBeVisible();
  if(process.env.STARK_PREVIEW_DIR)await reopened.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Kiosk after reconnect.png'});
  await context.route('**/api/v1/auth/me',route=>route.fulfill({status:401,json:{error:'not_authenticated'}}));
  const admin=await context.newPage();
  const adminNavigation=await admin.goto('/admin/');
  expect(adminNavigation?.fromServiceWorker()).toBe(false);
  await expect(admin.getByRole('button',{name:'Sign in with Google'})).toBeVisible();
});
