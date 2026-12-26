import {expectLargeActions,expectStandardFields,expectEvenControlRows,expectHistoryHeader} from './shared-form-checks';
import { expect, test, type Page } from '@playwright/test';

const sampleUser={id:'sample-admin',email:'admin@example.test',displayName:'Sample Admin',role:'SYSTEM_ADMIN',active:true,bound:true};
const sampleDevice={id:'sample-kiosk',label:'Workshop kiosk',status:'active',registeredAt:'2026-12-20T03:57:00Z',
  lastSeenAt:'2026-12-20T04:32:00Z',revokedAt:null,activation:{id:'demo-active',openedAt:'2026-12-20T04:21:00Z'}};
const logs=[
  {id:'log-1',deviceId:sampleDevice.id,actorId:'sample-admin',actor:'Sample Admin',action:'KIOSK_ACTIVATED',detail:'demo-active',occurredAt:'2026-12-20T04:21:00Z'},
  {id:'log-2',deviceId:sampleDevice.id,actorId:'sample-admin',actor:'Sample Admin',action:'KIOSK_RENAMED',detail:JSON.stringify({from:'Old kiosk',to:'Workshop kiosk'}),occurredAt:'2026-12-20T03:57:00Z'},
];
async function setup(page:Page){
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await page.clock.setFixedTime(new Date('2026-12-20T04:32:00Z'));
  await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user:sampleUser}}));
  await page.route('**/api/v1/admin/kiosks',r=>r.fulfill({json:{activeActivationId:'demo-active',devices:[sampleDevice]}}));
}

test('the kiosk audit opens a dialog and only loads when selected',async({page})=>{
  await setup(page);
  let reads=0;
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  await page.route('**/api/v1/admin/kiosks/audit?*',async route=>{
    expect(route.request().method()).toBe('GET');
    reads++;
    await gate;
    await route.fulfill({json:{logs}});
  });
  const trigger=page.getByRole('button',{name:'Kiosk actions menu',exact:true});
  const activity=page.getByRole('region',{name:'Kiosk history entries'});
  const preview=process.env.STARK_PREVIEW_DIR;
  try{
    await page.goto('/admin/?view=kiosks');
    await expect(page.getByText('Workshop kiosk',{exact:true})).toBeVisible();
    await expect(trigger).toHaveAttribute('aria-expanded','false');
    await expect(activity).toHaveCount(0);
    expect(reads).toBe(0);
    if(preview)await page.screenshot({path:preview+'/Kiosk audit closed.png',fullPage:true,animations:'disabled'});

    await trigger.press('Space');
    await expect(page.getByRole('menu',{name:'Kiosk actions menu'})).toBeVisible();
    const historyItem=page.getByRole('menuitem',{name:'History',exact:true});
    const addItem=page.getByRole('menuitem',{name:'Add kiosk',exact:true});
    await expect(addItem).toBeFocused();
    await addItem.press('ArrowDown');
    await expect(historyItem).toBeFocused();
    expect(reads).toBe(0);
    if(preview)await page.screenshot({path:preview+'/Kiosk history menu.png',animations:'disabled'});
    await historyItem.press('Enter');
    const dialog=page.getByRole('dialog',{name:'Kiosk history'});
    await expect(dialog.getByRole('button',{name:'Close'})).toBeFocused();
    await expect(activity.getByRole('status')).toHaveText('Loading kiosk history…');
    await expect.poll(()=>reads).toBe(1);
    release();
    await expect(activity.getByRole('listitem')).toHaveCount(2);
    await expect(activity.getByText('Kiosk activated',{exact:true})).toBeVisible();
    await expect(activity.getByText('Changed by',{exact:true})).toHaveCount(2);
    await expect(activity.getByText('Sample Admin',{exact:true})).toHaveCount(2);
    await expect(activity.getByText('Kiosk renamed',{exact:true})).toBeVisible();
    await expect(activity.getByText('Old kiosk → Workshop kiosk',{exact:true})).toBeVisible();
    await expect(activity.getByText('demo-active',{exact:true})).toHaveCount(0);
    if(preview)await page.screenshot({path:preview+'/Kiosk audit open.png',fullPage:true,animations:'disabled'});
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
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
  await page.route('**/api/v1/admin/kiosks/audit?*',route=>{
    reads++;
    return reads===1?route.fulfill({status:503,json:{error:'temporarily_unavailable'}}):route.fulfill({json:{logs:[]}});
  });
  await page.goto('/admin/?view=kiosks');
  const trigger=page.getByRole('button',{name:'Kiosk actions menu',exact:true});
  const activity=page.getByRole('region',{name:'Kiosk history entries'});
  await trigger.click();
  await page.getByRole('menuitem',{name:'History',exact:true}).click();
  await expect(activity.getByRole('alert')).toHaveText('Could not load kiosk history');
  expect(reads).toBe(1);
  await expect(page.getByRole('dialog',{name:'Kiosk history'})).toBeVisible();
  await activity.getByRole('button',{name:'Retry',exact:true}).click();
  await expect(activity.getByText('No kiosk history yet',{exact:true})).toBeVisible();
  await expect(activity.getByRole('alert')).toHaveCount(0);
  expect(reads).toBe(2);
});

test('kiosk history shows a new entry after an edit',async({page})=>{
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
  await page.route('**/api/v1/admin/kiosks/audit?*',route=>{
    reads++;
    return route.fulfill({json:{logs:renamed?[{
      ...logs[0],id:'log-3',action:'KIOSK_RENAMED',detail:JSON.stringify({from:'Workshop kiosk',to:'Lab kiosk'}),occurredAt:'2026-12-20T04:32:00Z',
    },...logs]:logs}});
  });
  await page.goto('/admin/?view=kiosks');
  const trigger=page.getByRole('button',{name:'Kiosk actions menu',exact:true});
  const activity=page.getByRole('region',{name:'Kiosk history entries'});
  await trigger.click();
  await page.getByRole('menuitem',{name:'History',exact:true}).click();
  await expect(activity.getByRole('listitem')).toHaveCount(2);
  await page.getByRole('dialog',{name:'Kiosk history'}).getByRole('button',{name:'Close'}).click();
  await page.getByRole('button',{name:'Edit Workshop kiosk'}).click();
  const edit=page.getByRole('dialog',{name:'Edit kiosk'});
  await expect(edit.getByText('Active',{exact:true})).toBeVisible();
  await expectStandardFields(edit,1);
  await expectLargeActions(edit);
  await expectEvenControlRows(edit,2);
  await expect.poll(async()=>{
    const [field,button]=await Promise.all([edit.getByRole('switch',{name:'Kiosk status'}).boundingBox(),edit.getByRole('button',{name:'Save'}).boundingBox()]);
    return field&&button?button.y-field.y-field.height:0;
  }).toBeGreaterThanOrEqual(23);
  await edit.getByRole('textbox',{name:'Kiosk name'}).fill('Lab kiosk');
  await edit.getByRole('button',{name:'Save'}).click();
  await expect(edit).toHaveCount(0);
  await trigger.click();
  await page.getByRole('menuitem',{name:'History',exact:true}).click();
  await expect(activity.getByText('Kiosk renamed',{exact:true})).toHaveCount(2);
  await expect(activity.getByText('Workshop kiosk → Lab kiosk',{exact:true})).toBeVisible();
  expect(reads).toBe(2);
});


test('History header remains visible while paging and closing long records',async({page})=>{
  await setup(page);
  await page.setViewportSize({width:320,height:540});
  const pages:string[]=[];
  await page.route('**/api/v1/admin/kiosks/audit?*',route=>{
    const number=new URL(route.request().url()).searchParams.get('page')??'';
    pages.push(number);
    const recent=Array.from({length:25},(_,index)=>({...logs[0],id:'recent-'+index,detail:'Recent fixture '+(index+1)}));
    return route.fulfill({json:{logs:number==='1'?recent:[{...logs[1],detail:'Older fixture'}],hasMore:number==='1'}});
  });
  await page.goto('/admin/?view=kiosks');
  const menu=page.getByRole('button',{name:'Kiosk actions menu'});
  async function open(){await menu.click();await page.getByRole('menuitem',{name:'History',exact:true}).click();}
  await open();
  const dialog=page.getByRole('dialog',{name:'Kiosk history'});
  await expect(dialog.getByRole('listitem')).toHaveCount(25);
  await expectLargeActions(dialog);
  await expectHistoryHeader(dialog,'Kiosk history');
  const records=dialog.getByRole('region',{name:'Kiosk history records',exact:true});
  const title=dialog.getByRole('heading',{name:'Kiosk history',exact:true});
  const close=dialog.getByRole('button',{name:'Close',exact:true});
  const headingY=(await title.boundingBox())!.y;
  const closeY=(await close.boundingBox())!.y;
  async function scrollRecords(){
    await records.evaluate(el=>{el.scrollTop=el.scrollHeight;});
    await expect.poll(()=>records.evaluate(el=>el.scrollTop)).toBeGreaterThan(100);
    await expect(title).toBeInViewport({ratio:1});
    await expect(close).toBeInViewport({ratio:1});
    expect((await title.boundingBox())!.y).toBeCloseTo(headingY,0);
    expect((await close.boundingBox())!.y).toBeCloseTo(closeY,0);
    expect(await dialog.evaluate(el=>el.scrollTop)).toBe(0);
  }
  await scrollRecords();
  // Separate pagination from the last record while keeping it within the scroll area.
  await expect.poll(async()=>{
    const [record,previous]=await Promise.all([dialog.getByRole('listitem').last().boundingBox(),dialog.getByRole('button',{name:'Previous'}).boundingBox()]);
    return record&&previous?previous.y-record.y-record.height:0;
  }).toBeGreaterThanOrEqual(23);
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/History fixed header scrolled.png',animations:'disabled'});
  await expect(dialog.getByRole('button',{name:'Previous'})).toBeDisabled();
  expect(pages).toEqual(['1']);
  await dialog.getByRole('button',{name:'Next'}).click();
  await expect(dialog.getByText('Older fixture',{exact:true})).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Next'})).toBeDisabled();
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/History mobile page 2.png',animations:'disabled'});
  await dialog.getByRole('button',{name:'Previous'}).click();
  await expect(dialog.getByRole('listitem')).toHaveCount(25);
  await scrollRecords();
  await close.click();
  await expect(menu).toBeFocused();
  await open();
  await expect(dialog.getByText('Page 1',{exact:true})).toBeVisible();
  await page.mouse.click(2,2);
  await expect(dialog).toHaveCount(0);
  await expect(menu).toBeFocused();
});
