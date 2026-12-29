import { expect,test } from './kiosk-clock-fixture';
import { type Page } from '@playwright/test';

const firstId='00000000001234';
const secondId='00000000001235';
const activationId='6a85d6e6-fa98-4c08-ad5b-c40fb456fce6';
const deviceId='3857e21b-97ba-4aca-b522-f10724aec698';
const preview=process.env.STARK_PREVIEW_DIR;
const status={status:'active',barcodePilot:true,device:{id:deviceId,label:'Main check-in kiosk',activation:{id:activationId}}};

async function pending(page:Page) {
  return page.evaluate(()=>new Promise<number>((resolve,reject)=>{
    const open=indexedDB.open('stark-kiosk-pilot',1);
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{
      const db=open.result;
      const count=db.transaction('pending-barcode','readonly').objectStore('pending-barcode').count();
      count.onsuccess=()=>{db.close();resolve(count.result);};
      count.onerror=()=>{db.close();reject(count.error);};
    };
  }));
}

test('scanner works with no textbox and while Reset has focus',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.route('**/api/v1/kiosk/status',route=>route.fulfill({json:status}));
  let release!:()=>void;
  const hold=new Promise<void>(resolve=>{release=resolve;});
  let calls=0;
  await page.route('**/api/v1/kiosk/attendance/barcode',async route=>{
    const body=route.request().postDataJSON();
    expect(body).toMatchObject({externalId:firstId,activationId,requestId:expect.any(String),capturedAt:expect.any(String)});
    calls++;
    if(calls===1)await hold;
    await route.fulfill({json:{outcome:calls===1?'checked_in':'checked_out',detailsPending:true}});
  });
  await page.goto('/kiosk/');
  await expect(page.getByText('Scan a badge',{exact:true})).toBeVisible();
  await expect(page.locator('.barcode-pilot')).toHaveAttribute('data-scan-ready','true');
  await expect(page.getByRole('textbox')).toHaveCount(0);
  const reset=page.getByRole('button',{name:'Reset screen'});
  await reset.focus();
  await expect(reset).toBeFocused();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  if(preview)await page.screenshot({path:preview+'/stark-kiosk-ready-iphone.png'});

  await page.keyboard.type(firstId);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Use a STARK test barcode · Real student IDs are off')).toBeVisible();
  expect(calls).toBe(0);
  await page.keyboard.type('STARK:'+firstId);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter'); // A scanner can send a second terminator.
  try {
    await expect.poll(()=>calls).toBe(1);
    await expect(reset).toBeFocused();
    expect(new URL(page.url()).searchParams.has('stark_reload')).toBe(false);
    await expect.poll(()=>pending(page)).toBe(1);
    await expect(page.getByText('Checked in',{exact:true})).toHaveCount(0);
    expect(calls).toBe(1);
  } finally { release(); }
  await expect(page.getByText('Checked in',{exact:true})).toBeVisible();
  await expect(page.getByText('Details pending',{exact:true})).toBeVisible();
  await expect(page.getByText(firstId,{exact:false})).toHaveCount(0);
  await expect.poll(()=>pending(page)).toBe(0);
  if(preview)await page.screenshot({path:preview+'/stark-kiosk-checked-in-iphone.png'});

  await page.setViewportSize({width:1024,height:600});
  await page.keyboard.type('STARK:'+firstId);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Checked out',{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(1024);
  if(preview)await page.screenshot({path:preview+'/stark-kiosk-checked-out-monitor.png'});
});

test('attendance confirmation clears within three seconds of showing',async({page})=>{
  await page.clock.install();
  await page.route('**/api/v1/kiosk/status',route=>route.fulfill({json:status}));
  await page.route('**/api/v1/kiosk/attendance/barcode',route=>route.fulfill({json:{
    outcome:'checked_in',detailsPending:true,
  }}));
  await page.goto('/kiosk/');
  await expect(page.locator('.barcode-pilot')).toHaveAttribute('data-scan-ready','true');
  await page.keyboard.type('STARK:'+firstId);
  await page.keyboard.press('Enter');
  const toast=page.getByRole('button',{name:/Checked in/});
  await expect(toast).toBeVisible();
  await page.clock.runFor(3000);
  await expect(toast).toHaveCount(0,{timeout:500});
});

test('a kiosk with a wrong clock stamps scans with server time',async({page})=>{
  // A Pi 3B+ has no hardware clock. Ten minutes of drift must not make every scan stale.
  const serverTime=Date.parse('2026-12-22T18:00:00.000Z');
  await page.clock.setFixedTime(serverTime-10*60_000);
  await page.route('**/api/v1/kiosk/status',route=>route.fulfill({json:status,headers:{'x-stark-time':String(serverTime)}}));
  const posts:{capturedAt:string}[]=[];
  await page.route('**/api/v1/kiosk/attendance/barcode',route=>{
    posts.push(route.request().postDataJSON());
    return route.fulfill({json:{outcome:'checked_in',detailsPending:true}});
  });
  await page.goto('/kiosk/');
  await expect(page.locator('.barcode-pilot')).toHaveAttribute('data-scan-ready','true');
  await page.keyboard.type('STARK:'+firstId);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button',{name:/Checked in/})).toBeVisible();
  expect(posts).toHaveLength(1);
  expect(Math.abs(Date.parse(posts[0]!.capturedAt)-serverTime)).toBeLessThan(2500);
});

test('a scan the server sends to review tells the student to scan again',async({page})=>{
  await page.route('**/api/v1/kiosk/status',route=>route.fulfill({json:status}));
  await page.route('**/api/v1/kiosk/attendance/barcode',route=>route.fulfill({json:{outcome:'review_required'}}));
  await page.goto('/kiosk/');
  await expect(page.locator('.barcode-pilot')).toHaveAttribute('data-scan-ready','true');
  await page.keyboard.type('STARK:'+firstId);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Scan not recorded · Try again',{exact:true})).toBeVisible();
  await expect(page.getByText('Checked in',{exact:true})).toHaveCount(0);
  await expect.poll(()=>pending(page)).toBe(0);
});

test('scans the kiosk cannot accept say they were not recorded and are never sent',async({page})=>{
  // Wi-Fi blips on the first scan. The next students must not walk away thinking they checked in.
  await page.route('**/api/v1/kiosk/status',route=>route.fulfill({json:status}));
  const posts:{externalId:string}[]=[];
  await page.route('**/api/v1/kiosk/attendance/barcode',route=>{posts.push(route.request().postDataJSON());return route.abort();});
  await page.goto('/kiosk/');
  const panel=page.locator('.barcode-pilot');
  await expect(panel).toHaveAttribute('data-scan-ready','true');
  await page.keyboard.type('STARK:'+firstId);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Scan not confirmed · Retry saved scan when connected')).toBeVisible();
  await expect(panel).toHaveAttribute('data-scan-ready','false');
  await page.keyboard.type('STARK:'+secondId);
  await page.keyboard.press('Enter');
  const refused=page.getByText('Scan not recorded · Try again',{exact:true});
  await expect(refused).toBeVisible();
  // The student reads one message; the saved-scan banner and Retry come back afterward.
  await expect(page.getByText('Scan not confirmed · Retry saved scan when connected')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Retry saved scan'})).toHaveCount(0);
  await expect(page.getByText('Checked in',{exact:true})).toHaveCount(0);
  // The refused scan is neither saved nor sent; only the first scan retries.
  expect(posts.every(post=>post.externalId===firstId)).toBe(true);
  await expect.poll(()=>pending(page)).toBe(1);
  await expect(refused).toHaveCount(0,{timeout:8000});
  await expect(page.getByText('Scan not confirmed · Retry saved scan when connected')).toBeVisible();
});

test('a failed response keeps its original payload across reload; standby reconciles the saved scan',async({page})=>{
  let documents=0,reloadedIntoStandby=false;
  // Count committed documents, not network requests. An installed kiosk
  // can reload from its cached shell without routing a document request.
  page.on('framenavigated',frame=>{
    if(frame===page.mainFrame()&&new URL(frame.url()).pathname==='/kiosk/')documents++;
  });
  await page.route('**/api/v1/kiosk/status',route=>{
    if(documents<2)return route.fulfill({json:status});
    reloadedIntoStandby=true;
    return route.fulfill({json:{...status,status:'standby',device:{...status.device,activation:null}}});
  });
  const posts:unknown[]=[];
  await page.route('**/api/v1/kiosk/attendance/barcode',async route=>{
    posts.push(route.request().postDataJSON());
    // Any resume event before reload may retry. Keep the response unavailable
    // until the new document has been told its kiosk is in standby.
    if(!reloadedIntoStandby){await route.abort();return;}
    await route.fulfill({json:{outcome:'checked_in',detailsPending:true}});
  });
  await page.goto('/kiosk/');
  await expect(page.getByText('Scan a badge',{exact:true})).toBeVisible();
  await expect(page.locator('.barcode-pilot')).toHaveAttribute('data-scan-ready','true');
  await page.keyboard.type('STARK:'+secondId);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Scan not confirmed · Retry saved scan when connected')).toBeVisible();
  await expect(page.getByText('Checked in',{exact:true})).toHaveCount(0);
  expect(await pending(page)).toBe(1);
  expect(posts[0]).toMatchObject({externalId:secondId,activationId,requestId:expect.any(String),capturedAt:expect.any(String)});
  await expect.poll(()=>page.evaluate(()=>Boolean(navigator.serviceWorker.controller))).toBe(true);
  const attemptsBeforeReload=posts.length;
  const reloaded=await page.reload();
  expect(reloaded?.fromServiceWorker()).toBe(true);
  await expect(page.getByText('Waiting for a System Admin to activate this kiosk')).toBeVisible();
  await expect(page.getByText('Scan a badge',{exact:true})).toHaveCount(0);
  await expect.poll(()=>posts.length).toBeGreaterThan(attemptsBeforeReload);
  await expect.poll(()=>pending(page)).toBe(0);
  for(const post of posts)expect(post).toEqual(posts[0]);
});

test('distinct barcodes are buffered and roster refreshes coalesce while a read is pending',async({page})=>{
  await page.route('**/api/v1/kiosk/status',route=>route.fulfill({json:{...status,rosterAvailable:true}}));
  let releaseRoster!:()=>void;
  const holdRoster=new Promise<void>(resolve=>{releaseRoster=resolve;});
  let reads=0;
  await page.route('**/api/v1/kiosk/attendance/roster',async route=>{
    reads++;
    const initial=reads===1;
    if(initial)await holdRoster;
    await route.fulfill({json:{scope:'live',scopeId:activationId,entries:initial?[]:[
      {name:'Casey Sample',state:'in',changedAt:'2026-12-18T21:00:00.000Z'},
      {name:'Jordan Sample',state:'in',changedAt:'2026-12-18T21:01:00.000Z'},
    ]}});
  });
  let release!:()=>void;
  const hold=new Promise<void>(resolve=>{release=resolve;});
  const ids:string[]=[];
  await page.route('**/api/v1/kiosk/attendance/barcode',async route=>{
    ids.push(route.request().postDataJSON().externalId);
    if(ids.length===1)await hold;
    await route.fulfill({json:{outcome:'checked_in',detailsPending:true}});
  });
  await page.goto('/kiosk/');
  await expect(page.getByText('Scan a badge',{exact:true})).toBeVisible();
  await expect(page.locator('.barcode-pilot')).toHaveAttribute('data-scan-ready','true');
  await expect.poll(()=>reads).toBe(1);
  await page.keyboard.type('STARK:'+firstId);
  await page.keyboard.press('Enter');
  try {
    await expect.poll(()=>ids.length).toBe(1);
    await page.keyboard.type('STARK:'+secondId);
    await page.keyboard.press('Enter');
    await expect.poll(()=>pending(page)).toBe(2);
    await expect(page.getByText('Checked in',{exact:true})).toHaveCount(0);
  } finally { release(); }
  await expect.poll(()=>ids).toEqual([firstId,secondId]);
  await expect(page.getByText('Checked in',{exact:true})).toBeVisible();
  try {
    await expect.poll(()=>pending(page)).toBe(0);
    // Both confirmed scans invalidated a held roster request but neither
    // should start another read until it completes.
    expect(reads).toBe(1);
  } finally {releaseRoster();}
  await expect(page.getByLabel('2 checked in now')).toBeVisible();
  expect(reads).toBe(2);
});

test('a saved scan survives unavailable status but is cleared when registration ends',async({page})=>{
  let connection:'paired'|'unavailable'|'unpaired'|'different'='paired';
  const replacementId='8646f7be-8a35-4f3c-a6ac-c2cc25ea27ee';
  await page.route('**/api/v1/kiosk/status',route=>{
    if(connection==='unavailable')return route.abort('timedout');
    if(connection==='unpaired')return route.fulfill({json:{status:'unpaired'}});
    return route.fulfill({json:connection==='different'?{...status,device:{...status.device,id:replacementId}}:status});
  });
  const posts:unknown[]=[];
  await page.route('**/api/v1/kiosk/attendance/barcode',route=>{
    posts.push(route.request().postDataJSON());
    return route.abort();
  });
  await page.goto('/kiosk/');
  await expect(page.locator('.barcode-pilot')).toHaveAttribute('data-scan-ready','true');
  await page.keyboard.type('STARK:'+firstId);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Scan not confirmed · Retry saved scan when connected')).toBeVisible();
  await expect.poll(()=>pending(page)).toBe(1);
  connection='unavailable';
  await page.getByRole('button',{name:'Refresh kiosk status and roster'}).click();
  await expect(page.getByText('Trying to reconnect')).toBeVisible();
  expect(await pending(page)).toBe(1);
  connection='unpaired';
  await page.getByRole('button',{name:'Retry connection'}).click();
  await expect(page.getByRole('status',{name:'Kiosk activation status'})).toHaveText('Needs setup');
  const warning=page.getByText('Older saved scans were cleared. Ask a mentor to check their attendance');
  await expect(warning).toBeVisible();
  await expect.poll(()=>pending(page)).toBe(0);
  expect(await page.getByText(firstId,{exact:false}).count()).toBe(0);
  const attempts=posts.length;
  connection='different';
  await page.reload();
  await expect(page.locator('.barcode-pilot')).toHaveAttribute('data-scan-ready','true');
  await expect(warning).toBeVisible();
  expect(posts.length).toBe(attempts);
  await page.getByRole('button',{name:'Dismiss warning'}).click();
  await expect(warning).toHaveCount(0);
});

for(const nextStatus of ['different','unpaired'] as const){
  test(`opening a kiosk after registration changes to ${nextStatus} clears the previous binding`,async({page})=>{
  const replacementId='8646f7be-8a35-4f3c-a6ac-c2cc25ea27ee';
  let registration=deviceId;
  await page.route('**/api/v1/kiosk/status',route=>route.fulfill({json:registration===replacementId&&nextStatus==='unpaired'?{status:'unpaired'}:{...status,device:{...status.device,id:registration}}}));
  const posts:unknown[]=[];
  await page.route('**/api/v1/kiosk/attendance/barcode',route=>{posts.push(route.request().postDataJSON());return route.abort();});
  await page.goto('/kiosk/');
  await expect(page.locator('.barcode-pilot')).toHaveAttribute('data-scan-ready','true');
  await page.keyboard.type('STARK:'+secondId);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Scan not confirmed · Retry saved scan when connected')).toBeVisible();
  await expect.poll(()=>pending(page)).toBe(1);
  const prior=posts.length;
  registration=replacementId;
  await page.reload();
  await expect(page.getByText('Older saved scans were cleared. Ask a mentor to check their attendance')).toBeVisible();
  await expect.poll(()=>pending(page)).toBe(0);
  expect(posts.length).toBe(prior);
  if(nextStatus==='different')await expect(page.locator('.barcode-pilot')).toHaveAttribute('data-scan-ready','true');
  else await expect(page.getByRole('status',{name:'Kiosk activation status'})).toHaveText('Needs setup');
  });
}

test('an unconfirmed scan expires from browser storage without being sent again',async({page})=>{
  await page.clock.install();
  let posts=0;
  await page.route('**/api/v1/kiosk/status',route=>route.fulfill({json:status}));
  await page.route('**/api/v1/kiosk/attendance/barcode',route=>{posts++;return route.abort();});
  await page.goto('/kiosk/');
  await expect(page.locator('.barcode-pilot')).toHaveAttribute('data-scan-ready','true');
  await page.keyboard.type('STARK:'+firstId);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Scan not confirmed · Retry saved scan when connected')).toBeVisible();
  await expect.poll(()=>pending(page)).toBe(1);
  const before=posts;
  await page.clock.fastForward(24*60*60*1000+60_000);
  await expect.poll(()=>pending(page)).toBe(0);
  await expect(page.getByText('Older saved scans were cleared. Ask a mentor to check their attendance')).toBeVisible();
  expect(posts).toBe(before);
});

test('a slow first status response cannot expire a recent saved scan before reliable server time',async({page})=>{
  const serverTime=Date.parse('2026-12-22T18:00:00.000Z');
  await page.clock.install({time:serverTime+48*3600_000});
  const payload={requestId:'d9f8d33e-3c68-4cb4-89bd-fb9d8c9bb296',activationId,externalId:'1234567',capturedAt:new Date(serverTime-5000).toISOString()};
  const key='stark:kiosk:pending-scan:'+payload.requestId;
  await page.addInitScript(({key,payload,deviceId})=>localStorage.setItem(key,JSON.stringify({deviceId,payload})),{key,payload,deviceId});
  let releaseStatus!:()=>void,releaseClock!:()=>void;
  const holdStatus=new Promise<void>(resolve=>releaseStatus=resolve);
  const holdClock=new Promise<void>(resolve=>releaseClock=resolve);
  const live={...status,barcodePilot:false,attendanceAvailable:true};
  await page.route('**/api/v1/kiosk/status',async route=>{
    await holdStatus;
    await route.fulfill({json:live,headers:{'x-stark-time':String(serverTime)}});
  });
  await page.route(/\/api\/v1\/version\?clock=1$/,async route=>{
    await holdClock;
    await route.fulfill({json:{version:'local'},headers:{'x-stark-time':String(serverTime+3500)}});
  });
  const posts:unknown[]=[];
  await page.route('**/api/v1/kiosk/attendance/barcode',route=>{
    posts.push(route.request().postDataJSON());
    return route.fulfill({json:{outcome:'checked_in',detailsPending:false}});
  });
  const statusRequest=page.waitForRequest('**/api/v1/kiosk/status');
  await page.goto('/kiosk/');
  await statusRequest;
  await page.clock.runFor(3500);
  const probe=page.waitForRequest(/\/api\/v1\/version\?clock=1$/);
  releaseStatus();
  await probe;
  expect(await page.evaluate(key=>localStorage.getItem(key)!==null,key)).toBe(true);
  expect(posts).toEqual([]);
  await expect(page.locator('.barcode-pilot[data-scan-ready=true]')).toHaveCount(0);
  releaseClock();
  await expect.poll(()=>posts).toEqual([payload]);
  await expect.poll(()=>pending(page)).toBe(0);
  await expect(page.getByText('Older saved scans were cleared. Ask a mentor to check their attendance')).toHaveCount(0);
});

test('refusing a new scan hides prior success and delays a genuine receipt until the refusal ends',async({page})=>{
  await page.clock.install();
  await page.addInitScript(()=>{
    Object.defineProperty(window,'indexedDB',{get(){throw new Error('Unavailable');}});
    Object.defineProperty(window,'localStorage',{get(){throw new Error('Unavailable');}});
  });
  await page.route('**/api/v1/kiosk/status',route=>route.fulfill({json:{...status,barcodePilot:false,attendanceAvailable:true}}));
  let calls=0,release!:()=>void;
  const hold=new Promise<void>(resolve=>release=resolve);
  await page.route('**/api/v1/kiosk/attendance/barcode',async route=>{
    if(++calls===2)await hold;
    await route.fulfill({json:{outcome:'checked_in',detailsPending:false,studentName:'Casey Sample'}});
  });
  await page.goto('/kiosk/');
  const ready=page.locator('.barcode-pilot[data-scan-ready=true]');
  const scan=async(id:string)=>{await page.keyboard.type(id);await page.keyboard.press('Enter');};
  try{
    await expect(ready).toBeVisible();
    await scan('1234567');
    await expect(page.getByRole('button',{name:/Checked in/})).toBeVisible();
    await expect(ready).toBeVisible();
    await scan('1234568');
    await expect.poll(()=>calls).toBe(2);
    await scan('1234569');
    await expect(page.getByText('Scan not recorded · Try again',{exact:true})).toBeVisible();
    await expect(page.getByRole('button',{name:/Checked in/})).toHaveCount(0);
    release();
    await expect(ready).toBeVisible();
    await expect(page.getByRole('button',{name:/Checked in/})).toHaveCount(0);
    await page.clock.runFor(5000);
    await expect(page.getByRole('button',{name:/Checked in/})).toBeVisible();
    expect(calls).toBe(2);
  }finally{release();}
});

test('a definite rejected scan clears without reporting success; an ambiguous rejection preserves the payload without automatic retry',async({page})=>{
  await page.clock.install();
  await page.route('**/api/v1/kiosk/status',route=>route.fulfill({json:{...status,barcodePilot:false,attendanceAvailable:true}}));
  const posts:unknown[]=[];
  let deny=true;
  await page.route('**/api/v1/kiosk/attendance/barcode',route=>{
    const payload=route.request().postDataJSON();
    posts.push(payload);
    if(payload.externalId==='1234567')return route.fulfill({status:400,json:{error:'invalid_input'}});
    if(deny)return route.fulfill({status:403,json:{error:'forbidden'}});
    return route.fulfill({json:{outcome:'checked_in',detailsPending:false}});
  });
  await page.goto('/kiosk/');
  const ready=page.locator('.barcode-pilot[data-scan-ready=true]');
  const scan=async(id:string)=>{await page.keyboard.type(id);await page.keyboard.press('Enter');};
  await expect(ready).toBeVisible();
  await scan('1234567');
  await expect(page.getByText('Scan not recorded · Try again',{exact:true})).toBeVisible();
  await expect.poll(()=>pending(page)).toBe(0);
  await expect(ready).toBeVisible();
  await scan('1234568');
  await expect(page.getByText('Not confirmed · Ask a mentor',{exact:true})).toBeVisible();
  await expect.poll(()=>pending(page)).toBe(1);
  await scan('1234568');
  await expect(page.getByText('Waiting for confirmation',{exact:true})).toBeVisible();
  expect(posts).toHaveLength(2);
  await page.clock.runFor(61_000);
  expect(posts).toHaveLength(2);
  deny=false;
  await page.getByRole('button',{name:'Retry saved scan'}).click();
  await expect(page.getByRole('button',{name:/Checked in/})).toBeVisible();
  expect(posts[2]).toEqual(posts[1]);
  await expect.poll(()=>pending(page)).toBe(0);
});

test('waking a kiosk requires fresh server time before another scan',async({page})=>{
  const initial=Date.parse('2026-12-22T18:00:00Z');
  await page.clock.install({time:initial});
  let resumed=false,holdStatus=false,release!:()=>void;
  const hold=new Promise<void>(resolve=>release=resolve);
  await page.route('**/api/v1/kiosk/status',async route=>{
    if(holdStatus)await hold;
    return route.fulfill({json:{...status,barcodePilot:false,attendanceAvailable:true},
      headers:{'x-stark-time':String(initial+(resumed?600_000:0))}});
  });
  const posts:{externalId:string;capturedAt:string}[]=[];
  await page.route('**/api/v1/kiosk/attendance/barcode',route=>{
    posts.push(route.request().postDataJSON());
    return route.fulfill({json:{outcome:'checked_in',detailsPending:false}});
  });
  await page.goto('/kiosk/');
  const ready=page.locator('.barcode-pilot[data-scan-ready=true]');
  await expect(ready).toBeVisible();
  // Simulate a device asleep for ten minutes: wall time advances but the
  // browser's monotonic timers do not. Hold the first status after resume.
  await page.clock.setSystemTime(initial+600_000);
  resumed=true;holdStatus=true;
  const freshStatus=page.waitForRequest('**/api/v1/kiosk/status');
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  try{
    await freshStatus;
    await expect(ready).toHaveCount(0);
    await page.keyboard.type('1234567');
    await page.keyboard.press('Enter');
    expect(posts).toEqual([]);
  }finally{release();}
  await expect(ready).toBeVisible();
  await page.keyboard.type('1234568');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button',{name:/Checked in/})).toBeVisible();
  expect(posts).toHaveLength(1);
  expect(posts[0]!.externalId).toBe('1234568');
  expect(Math.abs(Date.parse(posts[0]!.capturedAt)-(initial+600_000))).toBeLessThan(2500);
});
