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

test('a previously blocked IndexedDB open closes its late successful connection',async({page})=>{
  await page.addInitScript(()=>{
    const open=IDBFactory.prototype.open,close=IDBDatabase.prototype.close;
    IDBFactory.prototype.open=function(...args:Parameters<IDBFactory['open']>){
      const request=open.apply(this,args);
      if(args[0]==='stark-kiosk-pilot')queueMicrotask(()=>request.dispatchEvent(new Event('blocked')));
      return request;
    };
    IDBDatabase.prototype.close=function(){
      if(this.name==='stark-kiosk-pilot')document.documentElement.dataset.closedBlockedDatabase='true';
      return close.call(this);
    };
  });
  await page.route('**/api/v1/kiosk/status',route=>route.fulfill({json:{status:'active',attendanceAvailable:true,
    device:{id:'synthetic-kiosk',label:'Synthetic Pi',activation:{id:'synthetic-activation'}}}}));
  await page.goto('/kiosk/');
  await expect(page.locator('html')).toHaveAttribute('data-closed-blocked-database','true');
  await expect(page.getByRole('button',{name:'Scan or use keypad'})).toBeEnabled();
});

const fallbackPrefix='stark:kiosk:pending-scan:';
const statusFixture={status:'active',attendanceAvailable:true,
  device:{id:'synthetic-kiosk',label:'Synthetic Pi',activation:{id:'synthetic-activation'}}};

test('localStorage fallback saves and replays the exact scan, then migrates it when IndexedDB recovers',async({page})=>{
  await page.addInitScript(()=>{
    if(sessionStorage.getItem('fixture-idb-restored')!=='true')
      Object.defineProperty(window,'indexedDB',{value:undefined});
  });
  await page.route('**/api/v1/kiosk/status',route=>route.fulfill({json:statusFixture}));
  const posts:unknown[]=[];
  let fail=false;
  await page.route('**/api/v1/kiosk/attendance/barcode',async route=>{
    posts.push(route.request().postDataJSON());
    if(fail)return route.abort();
    return route.fulfill({json:{outcome:'checked_in',detailsPending:true}});
  });
  const saved=()=>page.evaluate(prefix=>Object.keys(localStorage).filter(k=>k.startsWith(prefix))
    .map(k=>JSON.parse(localStorage.getItem(k)!)),fallbackPrefix);
  async function scan(id:string){
    await expect(page.locator('.barcode-pilot')).toHaveAttribute('data-scan-ready','true');
    await page.keyboard.type(id);
    await page.keyboard.press('Enter');
  }
  await page.goto('/kiosk/');
  await scan('00000000001234');
  await expect(page.getByText('Checked in',{exact:true})).toBeVisible();
  await expect.poll(saved).toEqual([]);
  fail=true;
  await scan('00000000001235');
  await expect(page.getByText('Scan not confirmed · Retry saved scan when connected')).toBeVisible();
  const [pending]=await saved();
  expect(pending.payload).toMatchObject({externalId:'00000000001235',requestId:expect.any(String)});
  expect(pending.payload).toEqual(posts[1]);
  await page.reload();
  await expect(page.getByText('Scan not confirmed · Retry saved scan when connected')).toBeVisible();
  expect(posts[2]).toEqual(pending.payload);
  expect(await saved()).toEqual([pending]);
  // Restore the primary store. The pending fallback record must be durably
  // migrated before replay, and removed only after the terminal receipt.
  await page.evaluate(()=>sessionStorage.setItem('fixture-idb-restored','true'));
  fail=false;
  await page.reload();
  await expect.poll(()=>posts.length).toBe(4);
  expect(posts[3]).toEqual(pending.payload);
  await expect(page.getByText('Checked in',{exact:true})).toBeVisible();
  expect(await saved()).toEqual([]);
  await expect.poll(()=>page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('stark:kiosk:pending-idb:')).length)).toBe(0);
});

test('a kiosk without durable storage waits for each receipt and retries the same in-memory UUID',async({page})=>{
  await page.addInitScript(()=>{
    Object.defineProperty(window,'indexedDB',{value:undefined});
    Object.defineProperty(window,'localStorage',{get(){throw new DOMException('Storage denied','SecurityError');}});
  });
  await page.route('**/api/v1/kiosk/status',route=>route.fulfill({json:statusFixture}));
  let release!:()=>void;
  const held=new Promise<void>(resolve=>{release=resolve;});
  const posts:unknown[]=[];
  let fail=false;
  await page.route('**/api/v1/kiosk/attendance/barcode',async route=>{
    posts.push(route.request().postDataJSON());
    if(posts.length===1)await held;
    if(fail)return route.abort();
    return route.fulfill({json:{outcome:'checked_in',detailsPending:true}});
  });
  await page.goto('/kiosk/');
  const panel=page.locator('.barcode-pilot');
  await expect(page.getByText('Scan recovery is unavailable. Wait for confirmation before scanning again')).toBeVisible();
  await expect(panel).toHaveAttribute('data-scan-ready','true');
  async function scan(id:string){await page.keyboard.type(id);await page.keyboard.press('Enter');}
  await scan('00000000001234');
  try{
    await expect.poll(()=>posts.length).toBe(1);
    await expect(panel).toHaveAttribute('data-scan-ready','false');
    await expect(page.getByText('Keep this screen open until the scan is confirmed')).toBeVisible();
    await scan('00000000001235');
    expect(posts.length).toBe(1);
    await expect(page.getByText('Checked in',{exact:true})).toHaveCount(0);
  }finally{release();}
  await expect(page.getByText('Checked in',{exact:true})).toBeVisible();
  await expect(panel).toHaveAttribute('data-scan-ready','true');
  expect(posts.length).toBe(1); // The ignored scan was not buffered.
  fail=true;
  await scan('00000000001235');
  await expect(page.getByText('Scan not confirmed · Retry saved scan when connected')).toBeVisible();
  // Focus/resume can automatically retry a failed request. Count distinct
  // UUIDs, not repeat attempts of the same immutable request.
  const failed=posts[1];
  expect(failed).toMatchObject({externalId:'00000000001235',requestId:expect.any(String)});
  expect(posts.slice(1).every(post=>JSON.stringify(post)===JSON.stringify(failed))).toBe(true);
  await expect(panel).toHaveAttribute('data-reload-dirty','true');
  await expect(panel).toHaveAttribute('data-scan-ready','false');
  await expect(panel).toHaveAttribute('data-reload-busy','false');
  const dialog=page.waitForEvent('dialog');
  const click=page.getByRole('button',{name:'Reset screen'}).click();
  const confirm=await dialog;
  await confirm.dismiss();
  await click;
  await expect(page.getByText('Scan not confirmed · Retry saved scan when connected')).toBeVisible();
  const attempts=posts.length;
  fail=false;
  // The dialog dismissal may deliver a resume before the manual click; both
  // paths must retry the exact original UUID and yield the server receipt.
  await page.getByRole('button',{name:'Retry saved scan'}).click({timeout:3000}).catch(async error=>{
    if(await panel.getAttribute('data-scan-ready')!=='true')throw error;
  });
  await expect.poll(()=>posts.length).toBeGreaterThan(attempts);
  expect(posts.slice(1).every(post=>JSON.stringify(post)===JSON.stringify(failed))).toBe(true);
  await expect(page.getByText('Checked in',{exact:true})).toBeVisible();
  await expect(panel).toHaveAttribute('data-reload-dirty','false');
  await expect(panel).toHaveAttribute('data-scan-ready','true');
});

test('fallback expires saved IDs and warns about an inaccessible IndexedDB queue',async({page})=>{
  await page.addInitScript(({prefix})=>{
    Object.defineProperty(window,'indexedDB',{value:undefined});
    if(!sessionStorage.getItem('seeded')){
      sessionStorage.setItem('seeded','true');
      localStorage.setItem(prefix+'expired',JSON.stringify({deviceId:'synthetic-kiosk',payload:{
        requestId:'expired',activationId:'synthetic-activation',externalId:'00000000009999',capturedAt:new Date(Date.now()-25*60*60_000).toISOString()
      }}));
    }
  },{prefix:fallbackPrefix});
  await page.route('**/api/v1/kiosk/status',route=>route.fulfill({json:statusFixture}));
  let posts=0;
  await page.route('**/api/v1/kiosk/attendance/barcode',route=>{posts++;return route.fulfill({json:{outcome:'checked_in',detailsPending:true}});});
  await page.goto('/kiosk/');
  await expect(page.getByText('Older saved scans were cleared. Ask a mentor to check their attendance')).toBeVisible();
  expect(await page.evaluate(prefix=>localStorage.getItem(prefix+'expired'),fallbackPrefix)).toBeNull();
  expect(posts).toBe(0);
  await page.evaluate(()=>localStorage.setItem('stark:kiosk:pending-idb:previously-saved','1'));
  await page.reload();
  await expect(page.getByText('Some saved scans may not be recoverable. Ask a mentor to check attendance')).toBeVisible();
  await expect(page.locator('.barcode-pilot')).toHaveAttribute('data-scan-ready','true');
  await page.keyboard.type('00000000001234');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Checked in',{exact:true})).toBeVisible();
  expect(posts).toBe(1);
});

test('IndexedDB remains usable when localStorage is denied',async({page})=>{
  await page.addInitScript(()=>{
    Object.defineProperty(window,'localStorage',{get(){throw new DOMException('Storage denied','SecurityError');}});
  });
  await page.route('**/api/v1/kiosk/status',route=>route.fulfill({json:statusFixture}));
  let posts=0;
  await page.route('**/api/v1/kiosk/attendance/barcode',route=>{posts++;return route.fulfill({json:{outcome:'checked_in',detailsPending:true}});});
  await page.goto('/kiosk/');
  await expect(page.locator('.barcode-pilot')).toHaveAttribute('data-scan-ready','true');
  await page.keyboard.type('00000000001234');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Checked in',{exact:true})).toBeVisible();
  expect(posts).toBe(1);
});

test('a fallback write that does not survive readback degrades to online-only mode',async({page})=>{
  await page.addInitScript(prefix=>{
    Object.defineProperty(window,'indexedDB',{value:undefined});
    const set=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){
      if(key.startsWith(prefix))return; // Simulate a storage implementation silently discarding writes.
      return set.call(this,key,value);
    };
  },fallbackPrefix);
  await page.route('**/api/v1/kiosk/status',route=>route.fulfill({json:statusFixture}));
  let posts=0;
  await page.route('**/api/v1/kiosk/attendance/barcode',route=>{posts++;return route.fulfill({json:{outcome:'checked_in',detailsPending:true}});});
  await page.goto('/kiosk/');
  await expect(page.locator('.barcode-pilot')).toHaveAttribute('data-scan-ready','true');
  await page.keyboard.type('00000000001234');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Scan recovery is unavailable. Wait for confirmation before scanning again')).toBeVisible();
  await expect(page.getByText('Checked in',{exact:true})).toBeVisible();
  await expect(page.locator('.barcode-pilot')).toHaveAttribute('data-scan-ready','true');
  expect(posts).toBe(1);
});

test('failure to remove a recovery copy cannot undo a confirmed server receipt',async({page})=>{
  await page.addInitScript(prefix=>{
    Object.defineProperty(window,'indexedDB',{value:undefined});
    const remove=Storage.prototype.removeItem;
    Storage.prototype.removeItem=function(key){
      if(key.startsWith(prefix))throw new DOMException('Storage denied','SecurityError');
      return remove.call(this,key);
    };
  },fallbackPrefix);
  await page.route('**/api/v1/kiosk/status',route=>route.fulfill({json:statusFixture}));
  let posts=0;
  await page.route('**/api/v1/kiosk/attendance/barcode',route=>{posts++;return route.fulfill({json:{outcome:'checked_in',detailsPending:true}});});
  await page.goto('/kiosk/');
  const panel=page.locator('.barcode-pilot');
  await expect(panel).toHaveAttribute('data-scan-ready','true');
  await page.keyboard.type('00000000001234');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Checked in',{exact:true})).toBeVisible();
  await expect(page.getByText('Some saved scans may not be recoverable. Ask a mentor to check attendance')).toBeVisible();
  await expect(page.getByRole('button',{name:'Retry saved scan'})).toHaveCount(0);
  await expect(panel).toHaveAttribute('data-scan-ready','true');
  expect(posts).toBe(1);
  expect(await page.evaluate(prefix=>Object.keys(localStorage).filter(k=>k.startsWith(prefix)).length,fallbackPrefix)).toBe(1);
});
