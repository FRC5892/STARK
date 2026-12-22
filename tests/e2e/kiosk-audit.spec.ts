import { expect, test, type Page } from '@playwright/test';

const sampleUser={id:'sample-admin',email:'admin@example.test',displayName:'Sample Admin',role:'SYSTEM_ADMIN',active:true,bound:true};
const sampleDevice={id:'sample-kiosk',label:'Workshop kiosk',status:'active',registeredAt:'2026-12-20T03:57:00Z',
  lastSeenAt:'2026-12-20T04:32:00Z',revokedAt:null,activation:{id:'demo-active',openedAt:'2026-12-20T04:21:00Z'}};
const logs=[
  {id:'log-1',deviceId:sampleDevice.id,actorId:'Sample Admin',action:'Kiosk_activated',detail:null,occurredAt:'2026-12-20T04:21:00Z'},
  {id:'log-2',deviceId:sampleDevice.id,actorId:'Sample Admin',action:'Kiosk_registered',detail:null,occurredAt:'2026-12-20T03:57:00Z'},
];
async function setup(page:Page){
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await page.clock.setFixedTime(new Date('2026-12-20T04:32:00Z'));
  await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user:sampleUser}}));
  await page.route('**/api/v1/admin/kiosks',r=>r.fulfill({json:{activeActivationId:'demo-active',devices:[sampleDevice]}}));
}

test('the kiosk audit opens inline and only loads when expanded',async({page})=>{
  await setup(page);
  let reads=0;
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  await page.route('**/api/v1/admin/kiosks/audit',async route=>{
    expect(route.request().method()).toBe('GET');
    reads++;
    await gate;
    await route.fulfill({json:{logs}});
  });
  const trigger=page.getByRole('button',{name:'Kiosk audit',exact:true});
  const activity=page.getByRole('region',{name:'Recent kiosk activity'});
  const preview=process.env.STARK_PREVIEW_DIR;
  try{
    await page.goto('/admin/?view=kiosks');
    await expect(page.getByText('Workshop kiosk',{exact:true})).toBeVisible();
    await expect(trigger).toHaveAttribute('aria-expanded','false');
    await expect(activity).toHaveCount(0);
    expect(reads).toBe(0);
    if(preview)await page.screenshot({path:preview+'/Kiosk audit closed.png',fullPage:true,animations:'disabled'});

    await trigger.press('Space');
    await expect(trigger).toHaveAttribute('aria-expanded','true');
    await expect(activity.getByRole('status')).toHaveText('Loading kiosk activity…');
    await expect.poll(()=>reads).toBe(1);
    release();
    await expect(activity.getByRole('listitem')).toHaveCount(2);
    await expect(activity.getByText('Kiosk activated',{exact:true})).toBeVisible();
    if(preview)await page.screenshot({path:preview+'/Kiosk audit open.png',fullPage:true,animations:'disabled'});
    await trigger.click();
    await expect(trigger).toHaveAttribute('aria-expanded','false');
    await expect(activity).toHaveCount(0);
    expect(reads).toBe(1);
  }finally{
    release();
  }
});

test('the kiosk audit stays open on failure and retries only on request',async({page})=>{
  await setup(page);
  let reads=0;
  await page.route('**/api/v1/admin/kiosks/audit',route=>{
    reads++;
    return reads===1?route.fulfill({status:503,json:{error:'temporarily_unavailable'}}):route.fulfill({json:{logs:[]}});
  });
  await page.goto('/admin/?view=kiosks');
  const trigger=page.getByRole('button',{name:'Kiosk audit',exact:true});
  const activity=page.getByRole('region',{name:'Recent kiosk activity'});
  await trigger.click();
  await expect(activity.getByRole('alert')).toHaveText('Could not load kiosk activity');
  expect(reads).toBe(1);
  await expect(trigger).toHaveAttribute('aria-expanded','true');
  await activity.getByRole('button',{name:'Retry',exact:true}).click();
  await expect(activity.getByText('No recorded kiosk activity',{exact:true})).toBeVisible();
  await expect(activity.getByRole('alert')).toHaveCount(0);
  expect(reads).toBe(2);
});

test('the open kiosk audit refreshes after an edit',async({page})=>{
  await setup(page);
  let reads=0;
  let renamed=false;
  await page.route('**/api/v1/admin/kiosks',route=>route.fulfill({json:{
    devices:[renamed?{...sampleDevice,label:'Lab kiosk'}:sampleDevice],
  }}));
  await page.route('**/api/v1/admin/kiosks/'+sampleDevice.id,route=>{
    expect(route.request().method()).toBe('PATCH');
    expect(route.request().postDataJSON()).toEqual({label:'Lab kiosk'});
    renamed=true;
    return route.fulfill({json:{device:{...sampleDevice,label:'Lab kiosk'}}});
  });
  await page.route('**/api/v1/admin/kiosks/audit',route=>{
    reads++;
    return route.fulfill({json:{logs:renamed?[{
      ...logs[0],id:'log-3',action:'Kiosk_renamed',occurredAt:'2026-12-20T04:32:00Z',
    },...logs]:logs}});
  });
  await page.goto('/admin/?view=kiosks');
  const trigger=page.getByRole('button',{name:'Kiosk audit',exact:true});
  const activity=page.getByRole('region',{name:'Recent kiosk activity'});
  await trigger.click();
  await expect(activity.getByRole('listitem')).toHaveCount(2);
  await page.getByRole('button',{name:'Edit Workshop kiosk'}).click();
  const edit=page.getByRole('dialog',{name:'Edit kiosk'});
  await expect(edit.getByText('Active',{exact:true})).toBeVisible();
  await expect.poll(async()=>{
    const [field,button]=await Promise.all([edit.getByRole('switch',{name:'Kiosk status'}).boundingBox(),edit.getByRole('button',{name:'Save'}).boundingBox()]);
    return field&&button?button.y-field.y-field.height:0;
  }).toBeGreaterThanOrEqual(23);
  await edit.getByRole('textbox',{name:'Kiosk name'}).fill('Lab kiosk');
  await edit.getByRole('button',{name:'Save'}).click();
  await expect(edit).toHaveCount(0);
  await expect(trigger).toHaveAttribute('aria-expanded','true');
  await expect(activity.getByText('Kiosk renamed',{exact:true})).toBeVisible();
  expect(reads).toBe(2);
});
