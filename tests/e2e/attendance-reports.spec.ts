import {expectStandardFields,expectLargeActions,expectEvenControlRows,expectCenteredTableRows} from './shared-form-checks';
import { expect, test, type Locator } from '@playwright/test';

const avery={id:'avery',studentName:'Avery Example',completedMs:5_100_000,approvedMs:3_600_000,pendingCount:1,totalMs:8_700_000,meetingCount:2,sessionCount:3};
async function expectActionsAligned(table:Locator){
  await expectCenteredTableRows(table);
  const header=table.getByRole('columnheader',{name:'Actions',exact:true});
  await expect(header).toBeVisible();
  const textRight=await header.evaluate(el=>{
    const range=document.createRange();range.selectNodeContents(el);
    return range.getBoundingClientRect().right;
  });
  const action=table.getByRole('button',{name:/Attendance history for/}).first();
  await expect(action).toBeVisible();
  const box=(await action.boundingBox())!;
  expect(Math.abs(textRight-box.x-box.width)).toBeLessThanOrEqual(1);
}
const sage={id:'sage',studentName:'Sage Example',completedMs:0,approvedMs:0,pendingCount:0,totalMs:0,meetingCount:0,sessionCount:0};

for(const {width,role} of [{width:320,role:'MENTOR'},{width:390,role:'MENTOR'},{width:469,role:'SYSTEM_ADMIN'},{width:520,role:'SYSTEM_ADMIN'},{width:951,role:'SYSTEM_ADMIN'}]) {
  test(`attendance reports use Central dates and show credited totals at ${width}px`,async({page})=>{
    await page.setViewportSize({width,height:850});
    await page.emulateMedia({colorScheme:'dark'});
    // January in UTC but still December in Chicago.
    await page.clock.setFixedTime(new Date('2027-01-01T03:30:00.000Z'));
    await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:{id:'report-user',email:'staff@example.test',displayName:'Sample Staff',role}}}));
    await page.route('**/api/v1/admin/attendance/reviews/count',route=>route.fulfill({json:{count:0}}));
    await page.route('**/api/v1/admin/students/search',route=>route.fulfill({json:{students:[],total:0,matched:0,hasMore:false}}));
    await page.route('**/api/v1/admin/users',route=>route.fulfill({json:{users:[]}}));
    const requests:{from:string|null;to:string|null;page:string|null}[]=[];
    await page.route('**/api/v1/admin/attendance/reports?*',route=>{
      expect(route.request().method()).toBe('GET');
      const p=new URL(route.request().url()).searchParams;
      requests.push({from:p.get('from'),to:p.get('to'),page:p.get('page')});
      const subsequent=p.get('page')==='2';
      const narrowed=p.get('from')==='2026-12-18';
      return route.fulfill({json:{students:narrowed?[]:subsequent?[sage]:[avery,sage],hasMore:!subsequent&&!narrowed}});
    });
    await page.goto('/admin/');
    // Approximate the right safe area in the reported narrow foldable pane.
    if(width===469)await page.addStyleTag({content:'.admin-shell:not(.admin-shell-auth){padding-right:84px}'});
    await page.getByRole('link',{name:'Attendance',exact:true}).click();
    const report=page.getByRole('region',{name:'Attendance hours'});
    const from=report.getByLabel('From',{exact:true});
    const to=report.getByLabel('To',{exact:true});
    await expect(from).toHaveValue('2026-12-01');
    await expect(to).toHaveValue('2026-12-31');
    for(const field of [from,to]) {
      await expect(field).toHaveAttribute('type','date');
      const bounds=await field.locator('..').boundingBox();
      expect(bounds?.height).toBeGreaterThanOrEqual(40);
    }
    const [startBox,endBox]=await Promise.all([from.locator('..').boundingBox(),to.locator('..').boundingBox()]);
    expect(startBox).not.toBeNull();
    expect(endBox).not.toBeNull();
    if(width===320) {
      expect(endBox!.y-startBox!.y-startBox!.height).toBeCloseTo(48,0);
      expect(endBox!.x).toBe(startBox!.x);
    } else {
      expect(endBox!.y).toBe(startBox!.y);
      expect(endBox!.x).toBeGreaterThan(startBox!.x);
    }
    await expect(report.getByRole('button',{name:'Refresh',exact:true})).toHaveCount(0);
    const apply=report.getByRole('button',{name:'Apply',exact:true});
    await expect(apply).toHaveAttribute('data-brand-primary','true');
    const applyBox=await apply.boundingBox();
    expect(applyBox).not.toBeNull();
    if(width>=520) {
      expect(startBox?.y).toBe(applyBox?.y);
      expect(endBox?.y).toBe(applyBox?.y);
      expect(endBox?.height).toBe(applyBox?.height);
    } else {
      // Compact toolbar exception: nestle the action row beneath the date inputs.
      expect(applyBox!.y-endBox!.y-endBox!.height).toBeCloseTo(12,0);
      const filtersBox=await report.getByRole('button',{name:'Hours filters'}).boundingBox();
      expect(filtersBox!.y).toBeCloseTo(applyBox!.y,0);
      expect(applyBox!.x).toBe(startBox!.x);
    }
    const list=report.getByRole(width<900?'list':'table',{name:'Attendance totals by student'});
    if(width>=900){await expect(list.getByRole('columnheader')).toHaveText(['Student','Recorded','Approved','Total','Missed checkouts','Meetings & sessions','Last attended','Actions']);await expectActionsAligned(list);}
    const item=width<900?'listitem':'row';
    const entry=list.getByRole(item).filter({hasText:'Avery Example'});
    await expect(entry).toContainText('2 meetings · 3 sessions');
    await expect(entry.getByText('1.42',{exact:true})).toBeVisible();
    await expect(entry.getByText('1.00',{exact:true})).toBeVisible();
    await expect(entry.getByText('1',{exact:true})).toBeVisible();
    await expect(entry.getByText(width<900?'2.42 hours':'2.42',{exact:true})).toBeVisible();
    if(width>=900)expect(await entry.getByRole('button',{name:'Attendance history for Avery Example'}).evaluate(el=>{const range=document.createRange();range.selectNodeContents(el.querySelector("span")??el);return range.getClientRects().length;})).toBe(1);
    expect(requests).toEqual([{from:'2026-12-01',to:'2026-12-31',page:'1'}]);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:`${process.env.STARK_PREVIEW_DIR}/reports-${width}.png`});
    // Filtering and paging share behavior across widths; keep the flow on
    // one card and one table layout, and layout/formatting on every width.
    if(width!==390&&width!==951)return;
    await page.route('**/api/v1/admin/attendance/reports/students/avery/history?*',route=>{
      const p=new URL(route.request().url()).searchParams;
      expect(p.get('from')).toBe('2026-12-01');expect(p.get('to')).toBe('2026-12-31');
      return route.fulfill({json:{logs:[{id:'session',meetingDay:'2026-12-18',checkInAt:'2026-12-18T21:00:00Z',checkOutAt:'2026-12-18T22:00:00Z',totalMs:3600000,status:'completed'}],hasMore:p.get('page')==='1'}});
    });
    const history=entry.getByRole('button',{name:'Attendance history for Avery Example'});
    await history.click();
    const dialog=page.getByRole('dialog',{name:'Avery Example'});
    await expect(dialog.getByText('Dec 18, 2026',{exact:true})).toBeVisible();
    await expect(dialog.getByText('3:00 PM',{exact:true})).toBeVisible();
    await expect(dialog.getByText('4:00 PM',{exact:true})).toBeVisible();
    if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:`${process.env.STARK_PREVIEW_DIR}/attendance-history-${width}.png`,animations:"disabled"});
    await dialog.getByRole('button',{name:'Next'}).click();
    await expect(dialog.getByText('Page 2')).toBeVisible();
    await dialog.getByRole('button',{name:'Close'}).click();
    await expect(dialog).toHaveCount(0);
    await expect(history).toBeFocused();
    await report.getByRole('button',{name:'Next'}).click();
    await expect(report.getByText('Page 2',{exact:true})).toBeVisible();
    await expect(list.getByRole(item).filter({hasText:'Sage Example'})).toBeVisible();
    await expect(entry).toHaveCount(0);
    await expect(report.getByRole('button',{name:'Next'})).toBeDisabled();
    expect(requests.at(-1)).toEqual({from:'2026-12-01',to:'2026-12-31',page:'2'});
    await from.fill('2026-12-18');
    await to.fill('2026-12-17');
    await report.getByRole('button',{name:'Apply',exact:true}).click();
    await expect(report.getByRole('alert')).toBeVisible();
    expect(requests).toHaveLength(2);
    await to.fill('2026-12-19');
    expect(requests).toHaveLength(2);
    await report.getByRole('button',{name:'Apply',exact:true}).click();
    await expect(report.locator('[data-admin-empty]')).toBeVisible();
    expect(requests.at(-1)).toEqual({from:'2026-12-18',to:'2026-12-19',page:'1'});
    // Header Reload must keep the Hours route and restore the last applied filter.
    if(width===390) {
      await page.getByRole('button',{name:'Reload app',exact:true}).click();
      await expect(page).toHaveURL(/view=reports/);
      await expect(to).toHaveValue('2026-12-19');
      await expect(report.locator('[data-admin-empty]')).toBeVisible();
      expect(requests.at(-1)).toEqual({from:'2026-12-18',to:'2026-12-19',page:'1'});
    }
  });
}

test('Hours CSV in Sync exports the entire selected date range',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.clock.setFixedTime(new Date('2026-12-21T18:00:00Z'));
  await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:{id:'export-admin',email:'admin@example.test',displayName:'Sample Admin',role:'SYSTEM_ADMIN'}}}));
  await page.route('**/api/v1/admin/attendance/reviews/count',route=>route.fulfill({json:{count:0}}));
  await page.route('**/api/v1/admin/attendance/reports?*',route=>route.fulfill({json:{students:[avery],hasMore:true}}));
  let exports=0,fail=false;
  await page.route('**/api/v1/admin/attendance/reports/export?*',route=>{
    exports++;
    expect(route.request().method()).toBe('POST');
    const p=new URL(route.request().url()).searchParams;
    expect([...p.entries()]).toEqual([['from','2026-12-01'],['to','2026-12-21']]);
    if(fail)return route.fulfill({status:500,json:{error:'unavailable'}});
    return route.fulfill({contentType:'text/csv; charset=utf-8',body:'Student,Student ID,Hours,Approved,Total,Pending checkouts,Meetings,Sessions\r\n"Avery Example","0012345",1.42,1.00,2.42,1,2,3\r\n"Sage Example","0012346",0.00,0.00,0.00,0,0,0\r\n'});
  });
  await page.route('**/api/v1/admin/sync/configuration',route=>route.fulfill({json:{draft:null,publicationAvailable:false,serviceAccountEmail:'stark-sync@fixture.iam.gserviceaccount.com'}}));
  await page.goto('/admin/?view=reports');
  await expect(page.getByRole('button',{name:'Hours actions'})).toHaveCount(0);
  await expect(page.getByText('Avery Example',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Next'}).click();
  await expect(page.getByText('Page 2',{exact:true})).toBeVisible();
  await page.getByRole('link',{name:'Settings',exact:true}).click();
  await page.getByRole('radio',{name:'Sync',exact:true}).click();
  const transfer=page.getByRole('region',{name:'Attendance hours CSV'});
  await transfer.getByRole('button',{name:'Export CSV'}).click();
  const dialog=page.getByRole('dialog',{name:'Export attendance hours'});
  await expect(dialog.getByLabel('From',{exact:true})).toHaveValue('2026-12-01');
  await expect(dialog.getByLabel('To',{exact:true})).toHaveValue('2026-12-21');
  const downloaded=page.waitForEvent('download');
  await dialog.getByRole('button',{name:'Export CSV',exact:true}).click();
  const download=await downloaded;
  expect(download.suggestedFilename()).toBe('stark-hours-2026-12-01-to-2026-12-21.csv');
  const stream=await download.createReadStream();
  const chunks:Buffer[]=[];
  for await(const chunk of stream!)chunks.push(Buffer.from(chunk));
  expect(Buffer.concat(chunks).toString('utf8')).toContain('"Sage Example","0012346",0.00,0.00,0.00,0,0,0');
  expect(exports).toBe(1);
  await expect(dialog).toHaveCount(0);
  await transfer.getByRole('button',{name:'Export CSV'}).click();
  await dialog.getByLabel('To',{exact:true}).fill('2026-11-30');
  await dialog.getByRole('button',{name:'Export CSV',exact:true}).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  expect(exports).toBe(1);
  await dialog.getByLabel('To',{exact:true}).fill('2026-12-21');
  fail=true;
  await dialog.getByRole('button',{name:'Export CSV',exact:true}).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  expect(exports).toBe(2);
});

test('Hours filters use the menu, persist applied preferences and reset paging',async({page})=>{
  await page.setViewportSize({width:390,height:850});
  await page.clock.setFixedTime(new Date('2026-12-21T18:00:00Z'));
  let user={id:'hours-filters-mentor',email:'mentor@example.test',displayName:'Sample Mentor',role:'MENTOR'};
  await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user}}));
  await page.route('**/api/v1/admin/attendance/reviews/count',route=>route.fulfill({json:{count:0}}));
  await page.route('**/api/v1/admin/students/search',route=>route.fulfill({json:{students:[],total:0,matched:0,hasMore:false}}));
  await page.route('**/api/v1/auth/logout',route=>route.fulfill({status:204}));
  await page.route('**/api/v1/admin/attendance/reports?*',route=>{
    const p=new URL(route.request().url()).searchParams;
    const filtered=p.has('search')||p.has('minHours')||p.has('maxHours');
    return route.fulfill({json:{students:p.get('search')==='Nobody'?[]:filtered?[avery]:p.get('page')==='2'?[sage]:[avery,sage],hasMore:!filtered&&p.get('page')!=='2'}});
  });
  await page.goto('/admin/?view=reports');
  const trigger=page.getByRole('button',{name:'Hours filters'});
  const menu=page.getByRole('dialog',{name:'Filters and sorting'});
  const badges=page.getByRole('group',{name:'Applied Hours filters'});
  await expect(badges).toHaveText('Sort: Last name');
  await expect(badges.locator('.rt-Badge')).toHaveClass(/rt-variant-soft/);
  await expect(badges.locator('.rt-Badge')).toHaveAttribute('data-radius','full');
  await expect(badges.locator('.rt-Badge')).toHaveAttribute('data-accent-color','orange');
  await expect(badges.getByRole('button')).toHaveCount(0);
  await page.getByRole('button',{name:'Next'}).click();
  await expect(page.getByText('Page 2')).toBeVisible();
  await trigger.click();
  await expectStandardFields(menu,4);
  await expectLargeActions(menu);
  await menu.getByRole('searchbox',{name:'Search students'}).fill('Avery');
  await menu.getByRole('combobox',{name:'Sort by'}).click();
  await page.getByRole('option',{name:'Total hours: high to low'}).click();
  await menu.getByLabel('min',{exact:true}).fill('5');
  await menu.getByLabel('max',{exact:true}).fill('3');
  await menu.getByRole('button',{name:'Apply filters'}).click();
  await expect(menu.getByRole('alert')).toBeVisible();
  // The modal hides background content from assistive tech, but the applied
  // criteria must still be unchanged until a valid submission.
  await expect(page.locator('[aria-label="Applied Hours filters"]')).toHaveText('Sort: Last name');
  await menu.getByLabel('min',{exact:true}).fill('1');
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/hours-menu-mobile.png'});
  const requested=page.waitForRequest(req=>{
    const p=new URL(req.url()).searchParams;
    return new URL(req.url()).pathname.endsWith('/attendance/reports')&&p.get('page')==='1'&&p.get('search')==='Avery'&&p.get('sort')==='total-desc'&&p.get('minHours')==='1'&&p.get('maxHours')==='3';
  });
  await menu.getByRole('button',{name:'Apply filters'}).click();
  await requested;
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(badges).toContainText('Sort: Total hours: high to low');
  await expect(badges).toContainText('Search: Avery');
  await expect(badges).toContainText('Total: 1–3 h');
  await expect(page.getByRole('listitem',{name:'Avery Example'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Next'})).toHaveCount(0);
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/hours-applied-mobile.png',animations:'disabled'});
  await page.reload();
  await expect(badges).toContainText('Total: 1–3 h');
  await trigger.click();
  await expect(menu.getByRole('searchbox')).toHaveValue('Avery');
  await expect(menu.getByRole('combobox')).toHaveText('Total hours: high to low');
  await menu.getByRole('searchbox').fill('Nobody');
  await menu.getByRole('button',{name:'Close filters'}).click();
  await expect(menu).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(badges).toContainText('Search: Avery');
  await trigger.click();
  await menu.getByRole('searchbox').fill('Nobody');
  await menu.getByRole('button',{name:'Apply filters'}).click();
  await expect(page.locator('[data-admin-empty]')).toBeVisible();
  await trigger.click();
  await menu.getByRole('button',{name:'Reset'}).click();
  await menu.getByRole('button',{name:'Apply filters'}).click();
  await expect(badges).toHaveText('Sort: Last name');
  await expect(page.getByRole('listitem',{name:'Sage Example'})).toBeVisible();

  // Persist numeric/sort preferences but remove search on access change.
  await trigger.click();
  await menu.getByRole('searchbox').fill('Avery');
  await menu.getByLabel('max',{exact:true}).fill('3');
  await menu.getByRole('combobox').click();
  await page.getByRole('option',{name:'Total hours: low to high'}).click();
  await menu.getByRole('button',{name:'Apply filters'}).click();
  await expect(badges).toContainText('Search: Avery');
  const prefix='stark:admin-filters:v1:'+user.id+':';
  user={...user,id:'other-mentor'};
  await page.reload();
  await expect(badges).toHaveText('Sort: Last name');
  expect(await page.evaluate(key=>sessionStorage.getItem(key+'hours.search'),prefix)).toBeNull();
  expect(await page.evaluate(key=>localStorage.getItem(key+'hours.sort'),prefix)).toBe('"total-asc"');
  expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key+'hours.bounds')!),prefix)).toEqual({min:'',max:'3'});
});

for(const {width,theme} of [{width:320,theme:'dark'},{width:1080,theme:'light'}] as const) {
  test('Hours filter menu and badges fit '+width+'px '+theme,async({page})=>{
    await page.setViewportSize({width,height:850});
    await page.emulateMedia({colorScheme:theme});
    await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:{id:'preview',email:'mentor@example.test',displayName:'Sample Mentor',role:'MENTOR'}}}));
    await page.route('**/api/v1/admin/attendance/reviews/count',route=>route.fulfill({json:{count:0}}));
    await page.route('**/api/v1/admin/attendance/reports?*',route=>route.fulfill({json:{students:[avery,sage],hasMore:false}}));
    await page.goto('/admin/?view=reports');
    await page.getByRole('button',{name:'Hours filters'}).click();
    const menu=page.getByRole('dialog',{name:width<900?'Filters and sorting':'Filters',exact:true});
    const close=menu.getByRole('button',{name:'Close filters'});
    await expect(close).toHaveClass(/rt-IconButton/);
    await expect.poll(()=>menu.evaluate(el=>{
      const field=el.querySelector('.rt-TextFieldRoot') as HTMLElement|null;
      const button=el.querySelector('button[aria-label="Close filters"]') as HTMLElement|null;
      return !!field&&!!button&&field.offsetHeight>=32&&Math.abs(field.offsetHeight-button.offsetHeight)<=1;
    })).toBe(true);
    const totalHours=menu.getByRole('group',{name:'Total hours',exact:true});
    await expect(totalHours.getByLabel('min',{exact:true})).toBeVisible();
    await expect(totalHours.getByLabel('max',{exact:true})).toBeVisible();
    await expectEvenControlRows(menu,width<900?3:2);
    // The labels live in the fields, not on a separate row.
    await expect(totalHours.locator('.rt-TextFieldRoot label')).toHaveText(['min','max']);
    await expect.poll(()=>totalHours.evaluate(el=>{
      const controls=[...el.querySelectorAll('.rt-TextFieldRoot')].map(control=>control.getBoundingClientRect());
      return controls.length===2&&Math.abs(controls[0].top-controls[1].top)<=1;
    })).toBe(true);
    await expect(menu.getByRole('button',{name:'Cancel',exact:true})).toHaveCount(0);
    if(width>=900)await expect(menu.getByRole('searchbox')).toBeFocused();
    await menu.getByRole('searchbox').fill('Discard this draft');
    await close.click();
    await expect(menu).toBeHidden();
    await expect(page.getByRole('button',{name:'Hours filters'})).toBeFocused();
    if(width<900)await expect(page.getByRole('group',{name:'Applied Hours filters'})).toHaveText('Sort: Last name');
    else await expect(page.getByRole('group',{name:'Applied Hours filters'})).toHaveCount(0);
    await page.getByRole('button',{name:'Hours filters'}).click();
    await expect(menu.getByRole('searchbox')).toHaveValue('');
    await menu.getByRole('searchbox').fill('Example');
    if(width<900){await menu.getByRole('combobox').click();await page.getByRole('option',{name:'Total hours: high to low'}).click();}
    else await expect(menu.getByRole('combobox',{name:'Sort by'})).toHaveCount(0);
    await menu.getByLabel('max',{exact:true}).fill('5');
    await expectLargeActions(menu);
    const box=await menu.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x+box!.width).toBeLessThanOrEqual(width+1);
    if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/hours-menu-'+width+'.png'});
    await menu.getByRole('button',{name:'Apply filters'}).click();
    await expect(page.getByRole('group',{name:'Applied Hours filters'})).toContainText('Total: 5 h or less');
    if(width>=900){
      await page.getByRole('button',{name:'Sort by Total descending',exact:true}).click();
      await expect(page.getByRole('columnheader',{name:/Sort by Total ascending/})).toHaveAttribute('aria-sort','descending');
    }
    const brandColor=await page.locator('.stark-brand').evaluate(el=>getComputedStyle(el).color);
    const nav=page.getByRole('link',{name:'Attendance',exact:true});
    await expect.poll(()=>nav.evaluate(el=>getComputedStyle(el,'::before').backgroundColor)).toBe(brandColor);
    const pills=page.getByRole('group',{name:'Applied Hours filters'}).locator('.rt-Badge');
    const canvas=await page.locator('.stark-ui').evaluate(el=>getComputedStyle(el).backgroundColor);
    for(const {contrast,tabIndex} of await pills.evaluateAll((items,canvas)=>{
      // Resolve the native translucent badge fill against the actual page background.
      const ctx=document.createElement('canvas').getContext('2d')!;
      const sample=(background:string,foreground:string)=>{
        ctx.clearRect(0,0,1,1);
        ctx.fillStyle=background;ctx.fillRect(0,0,1,1);
        ctx.fillStyle=foreground;ctx.fillRect(0,0,1,1);
        return Array.from(ctx.getImageData(0,0,1,1).data).slice(0,3);
      };
      const luminance=(rgb:number[])=>rgb.map(v=>v/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[0.2126,0.7152,0.0722][i],0);
      return items.map(el=>{
        const style=getComputedStyle(el);
        const fill=sample(canvas,style.backgroundColor);
        const text=sample('rgb('+fill.join(',')+')',style.color);
        const levels=[luminance(fill),luminance(text)].sort((a,b)=>b-a);
        return {contrast:(levels[0]+0.05)/(levels[1]+0.05),tabIndex:(el as HTMLElement).tabIndex};
      });
    },canvas)){
      expect(tabIndex).toBe(-1);
      expect(contrast).toBeGreaterThanOrEqual(4.5);
    }
    await expect(page.getByRole('group',{name:'Applied Hours filters'}).getByRole('button')).toHaveCount(0);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/hours-applied-'+width+'.png',animations:'disabled'});
    await page.getByRole('button',{name:'Hours filters'}).click();
    await menu.getByRole('searchbox').fill('Synthetic'.repeat(20));
    await menu.getByRole('button',{name:'Apply filters'}).click();
    await expect(page.getByRole('group',{name:'Applied Hours filters'})).toContainText('Synthetic'.repeat(20));
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}

test('Mobile Hours dialog fits the keyboard visual viewport without auto-focusing search',async({browser,baseURL})=>{
  const context=await browser.newContext({baseURL,viewport:{width:390,height:844},isMobile:true,hasTouch:true,colorScheme:'dark'});
  const page=await context.newPage();
  try {
    await page.clock.setFixedTime(new Date('2026-12-21T18:00:00Z'));
    await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user:{id:'keyboard-mentor',email:'mentor@example.test',displayName:'Sample Mentor',role:'MENTOR'}}}));
    await page.route('**/api/v1/admin/attendance/reviews/count',r=>r.fulfill({json:{count:0}}));
    await page.route('**/api/v1/admin/attendance/reports?*',r=>r.fulfill({json:{students:[avery],hasMore:false}}));
    await page.goto('/admin/?view=reports');
    const trigger=page.getByRole('button',{name:'Hours filters'});
    await trigger.tap();
    const dialog=page.getByRole('dialog',{name:'Filters and sorting'});
    const search=dialog.getByRole('searchbox',{name:'Search students'});
    const title=dialog.getByRole('heading',{name:'Filters and sorting'});
    await expect(title).toBeFocused();
    await expectLargeActions(dialog);
    await expect(search).not.toBeFocused();
    if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/hours-dialog-mobile.png',animations:'disabled'});
    await search.tap();
    // Reproduce iOS Safari keeping its layout viewport while the keyboard reduces
    // only the visual viewport. This intentionally exercises the real resize path.
    await page.evaluate(()=>{
      const viewport=window.visualViewport!;
      Object.defineProperty(viewport,'height',{configurable:true,get:()=>320});
      viewport.dispatchEvent(new Event('resize'));
    });
    await expect.poll(async()=>{
      const rect=await dialog.boundingBox();
      return !!rect&&rect.y>=0&&rect.y+rect.height<=320;
    }).toBe(true);
    const rect=await search.boundingBox();
    expect(rect!.y).toBeGreaterThanOrEqual(0);
    expect(rect!.y+rect!.height).toBeLessThanOrEqual(320);
    await search.fill('Avery');
    if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/hours-dialog-keyboard-viewport.png',clip:{x:0,y:0,width:390,height:320},animations:'disabled'});
    // Safari may also pan the visual viewport without scrolling the layout.
    await page.evaluate(()=>{
      const viewport=window.visualViewport!;
      Object.defineProperty(viewport,'offsetTop',{configurable:true,get:()=>80});
      viewport.dispatchEvent(new Event('scroll'));
    });
    await expect.poll(async()=>{
      const box=await dialog.boundingBox();
      return !!box&&box.y>=80&&box.y+box.height<=400;
    }).toBe(true);
    await dialog.getByRole('button',{name:'Apply filters'}).scrollIntoViewIfNeeded();
    await expect.poll(async()=>{
      const box=await dialog.getByRole('button',{name:'Apply filters'}).boundingBox();
      return !!box&&box.y>=80&&box.y+box.height<=400;
    }).toBe(true);
    await dialog.getByRole('button',{name:'Apply filters'}).click();
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(page.getByRole('group',{name:'Applied Hours filters'})).toContainText('Search: Avery');
  } finally {await context.close();}
});

test('Wide touch Hours dialog ignores stale collapsed visual viewport measurements',async({browser,baseURL})=>{
  const context=await browser.newContext({baseURL,viewport:{width:951,height:690},isMobile:true,hasTouch:true,colorScheme:'dark'});
  const page=await context.newPage();
  try {
    await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user:{id:'wide-touch-mentor',email:'mentor@example.test',displayName:'Sample Mentor',role:'MENTOR'}}}));
    await page.route('**/api/v1/admin/attendance/reviews/count',r=>r.fulfill({json:{count:0}}));
    await page.route('**/api/v1/admin/attendance/reports?*',r=>r.fulfill({json:{students:[avery],hasMore:false}}));
    await page.goto('/admin/?view=reports');
    const trigger=page.getByRole('button',{name:'Hours filters'});
    const setHeight=async(height:number,top:number)=>page.evaluate(({height,top})=>{
      const viewport=window.visualViewport!;
      Object.defineProperty(viewport,'height',{configurable:true,get:()=>height});
      Object.defineProperty(viewport,'offsetTop',{configurable:true,get:()=>top});
      viewport.dispatchEvent(new Event('resize'));
      viewport.dispatchEvent(new Event('scroll'));
    },{height,top});
    // A fold/resize can leave the visual viewport reporting only a sliver
    // while the layout viewport is still tall. No keyboard has been opened.
    await setHeight(112,0);
    await trigger.tap();
    const dialog=page.getByRole('dialog',{name:'Filters'});
    const search=dialog.getByRole('searchbox',{name:'Search students'});
    const apply=dialog.getByRole('button',{name:'Apply filters'});
    await expect(dialog.getByRole('heading',{name:'Filters'})).toBeFocused();
    await expect(search).toBeInViewport({ratio:1});
    await expect(apply).toBeInViewport({ratio:1});
    await expect(dialog.getByRole('button',{name:'Close filters'})).toBeInViewport({ratio:1});
    if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/hours-dialog-wide-touch.png',animations:'disabled'});
    // A legitimate keyboard resize remains bounded. Then simulate a stale
    // measurement after unfolding, without losing the draft or trapping focus.
    await search.tap();
    await search.fill('Avery');
    await setHeight(320,0);
    await expect.poll(async()=>{
      const bounds=await dialog.boundingBox();
      return !!bounds&&bounds.y>=0&&bounds.y+bounds.height<=320;
    }).toBe(true);
    await page.setViewportSize({width:1000,height:720});
    await setHeight(112,0);
    await expect(search).toHaveValue('Avery');
    await expect(apply).toBeInViewport({ratio:1});
    await apply.tap();
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(page.getByRole('group',{name:'Applied Hours filters'})).toContainText('Search: Avery');
    await setHeight(720,0);
    await trigger.tap();
    await search.fill('Discarded draft');
    await page.touchscreen.tap(2,2);
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(page.getByRole('group',{name:'Applied Hours filters'})).toContainText('Search: Avery');
    await trigger.tap();
    await expect(search).toHaveValue('Avery');
    await dialog.getByRole('button',{name:'Close filters'}).tap();
  } finally {await context.close();}
});

for(const width of [320,951]) {
  test('Last attended sort shows dates in range at '+width+'px',async({page})=>{
    await page.setViewportSize({width,height:850});
    await page.clock.setFixedTime(new Date('2026-12-21T18:00:00Z'));
    await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user:{id:'dates-mentor',email:'mentor@example.test',displayName:'Sample Mentor',role:'MENTOR'}}}));
    await page.route('**/api/v1/admin/attendance/reviews/count',r=>r.fulfill({json:{count:0}}));
    const newest={...avery,lastAttendedDay:'2026-12-19'};
    const older={...avery,id:'jordan',studentName:'Jordan Example',lastAttendedDay:'2026-12-15',totalMs:3600000,completedMs:3600000,approvedMs:0,pendingCount:0,meetingCount:1,sessionCount:1};
    const none={...sage,lastAttendedDay:null};
    await page.route('**/api/v1/admin/attendance/reports?*',route=>{
      const p=new URL(route.request().url()).searchParams;
      expect(p.get('from')).toBe('2026-12-01');
      expect(p.get('to')).toBe('2026-12-21');
      const rows=p.get('sort')==='date-asc'?[none,older,newest]:[newest,older,none];
      return route.fulfill({json:{students:rows,hasMore:false}});
    });
    await page.goto('/admin/?view=reports');
    const trigger=page.getByRole('button',{name:'Hours filters'});
    const menu=page.getByRole('dialog',{name:'Filters and sorting'});
    const badges=page.getByRole('group',{name:'Applied Hours filters'});
    const report=page.getByRole('region',{name:'Attendance hours'});
    const names=report.getByRole(width<900?'listitem':'rowheader');
    await expect(names).toHaveCount(3);
    if(width<900){
      await expect(report.getByText('Dec 19, 2026',{exact:false})).toHaveCount(0);
      await trigger.click();
      await menu.getByRole('combobox',{name:'Sort by'}).click();
      await page.getByRole('option',{name:'Last attended: newest first'}).click();
      if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/hours-date-sort-menu.png'});
      await menu.getByRole('button',{name:'Apply filters'}).click();
      await expect(badges).toContainText('Last attended: newest first');
      await expect(names).toHaveText([/Avery Example.*Dec 19, 2026/s,/Jordan Example.*Dec 15, 2026/s,/Sage Example.*No attendance for these dates/s]);
      await trigger.click();
      await menu.getByRole('combobox',{name:'Sort by'}).click();
      await page.getByRole('option',{name:'Last attended: oldest first'}).click();
      await menu.getByRole('button',{name:'Apply filters'}).click();
      await expect(badges).toContainText('Last attended: oldest first');
      await expect(names).toHaveText([/Sage Example.*No attendance for these dates/s,/Jordan Example.*Dec 15, 2026/s,/Avery Example.*Dec 19, 2026/s]);
    }else{
      await expect(report.getByText('Dec 19, 2026',{exact:true})).toBeVisible();
      const request=page.waitForRequest(req=>new URL(req.url()).searchParams.get('sort')==='date-desc');
      await report.getByRole('button',{name:'Sort by Last attended descending'}).click();
      await request;
      await expect(names).toHaveText(['Avery Example','Jordan Example','Sage Example']);
      await expect(report.getByRole('columnheader',{name:/Sort by Last attended ascending/})).toHaveAttribute('aria-sort','descending');
      await report.getByRole('button',{name:'Sort by Last attended ascending'}).press('Enter');
      await expect(names).toHaveText(['Sage Example','Jordan Example','Avery Example']);
      await expect(report.getByRole('columnheader',{name:/Sort by Last attended descending/})).toHaveAttribute('aria-sort','ascending');
      await expect(report.getByRole('button',{name:'Sort by Last attended descending'})).toBeFocused();
      await page.reload();
      await expect(report.getByRole('columnheader',{name:/Sort by Last attended descending/})).toHaveAttribute('aria-sort','ascending');
      await expect(names).toHaveText(['Sage Example','Jordan Example','Avery Example']);
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/hours-last-attended-'+width+'.png'});
    if(width===320){
      await page.reload();
      await expect(badges).toContainText('Last attended: oldest first');
      await expect(names).toHaveText([/Sage Example.*No attendance for these dates/s,/Jordan Example.*Dec 15, 2026/s,/Avery Example.*Dec 19, 2026/s]);
    }
  });
}


test('Attendance bars use a report-wide scale and appear only when room permits',async({page})=>{
  await page.setViewportSize({width:1280,height:850});
  await page.emulateMedia({colorScheme:'dark'});
  await page.clock.setFixedTime(new Date('2026-12-21T18:00:00Z'));
  await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user:{id:'bars-mentor',email:'mentor@example.test',displayName:'Sample Mentor',role:'MENTOR'}}}));
  await page.route('**/api/v1/admin/attendance/reviews/count',r=>r.fulfill({json:{count:0}}));
  const other={...avery,id:'jordan',studentName:'Jordan Example',completedMs:17_400_000,approvedMs:0,totalMs:17_400_000};
  const third={...avery,id:'casey',studentName:'Casey Example',completedMs:3_625_000,approvedMs:0,totalMs:3_625_000};
  await page.route('**/api/v1/admin/attendance/reports?*',r=>{
    const params=new URL(r.request().url()).searchParams;
    const zero=params.get('maxHours')==='0';
    const next=params.get('page')==='2';
    return r.fulfill({json:{students:zero?[sage]:next?[other]:[avery,third,sage],hasMore:!zero&&!next,maxTotalMs:zero?0:other.totalMs}});
  });
  await page.goto('/admin/?view=reports');
  await expect(page.getByRole('link',{name:'Attendance',exact:true})).toBeVisible();
  const report=page.getByRole('region',{name:'Attendance hours'});
  const table=report.getByRole('table');
  const bars=table.locator('[data-slot="relative-value-bar"]');
  await expect(bars).toHaveCount(3);
  await expect(table.getByRole('columnheader',{name:'Scale: 0–4.83 h'})).toBeVisible();
  await expect(bars.nth(0).locator('rect').last()).toHaveAttribute('width','48');
  const brandColor=await page.locator('.stark-brand').evaluate(el=>getComputedStyle(el).color);
  await expect(bars.nth(0).locator('rect').last()).toHaveCSS('fill',brandColor);
  await page.emulateMedia({colorScheme:'light'});
  await expect(bars.nth(0).locator('rect').last()).toHaveCSS('fill',brandColor);
  await page.emulateMedia({colorScheme:'dark'});
  await expect(bars.nth(1).locator('rect').last()).toHaveAttribute('width','20');
  await expect(bars.nth(2).locator('rect')).toHaveCount(1);
  const boxes=await bars.evaluateAll(elements=>elements.map(e=>e.getBoundingClientRect().x));
  expect(new Set(boxes).size).toBe(1);
  const total=await table.getByRole('row').filter({hasText:'Avery Example'}).getByText('2.42',{exact:true}).boundingBox();
  expect(total!.x+total!.width).toBeLessThan(boxes[0]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(1280);
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/admin-attendance-wide.png',animations:'disabled'});
  await page.setViewportSize({width:1100,height:850});
  await expect(bars).toHaveCount(3);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(1100);
  await page.setViewportSize({width:951,height:850});
  await expect(bars).toHaveCount(0);
  await expect(table.getByText('2.42',{exact:true})).toBeVisible();
  await page.setViewportSize({width:320,height:850});
  await expect(report.getByRole('list')).toBeVisible();
  await expect(report.getByText('2.42 hours',{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/admin-attendance-mobile.png',animations:'disabled'});
  await page.setViewportSize({width:1280,height:850});
  await report.getByRole('button',{name:'Next'}).click();
  await expect(table.getByText('Jordan Example')).toBeVisible();
  await expect(bars.nth(0).locator('rect').last()).toHaveAttribute('width','96');
  await expect(table.getByRole('columnheader',{name:'Scale: 0–4.83 h'})).toBeVisible();
  await report.getByRole('button',{name:'Hours filters'}).click();
  const dialog=page.getByRole('dialog',{name:'Filters',exact:true});
  await dialog.getByLabel('max',{exact:true}).fill('0');
  await dialog.getByRole('button',{name:'Apply filters'}).click();
  await expect(table.getByRole('columnheader',{name:'Scale: 0–0.00 h'})).toBeVisible();
  await expect(bars).toHaveCount(1);
  await expect(bars.first().locator('rect')).toHaveCount(1);
});



for(const width of [320,1280])test('Attendance by day calendar highlights actual meeting dates at '+width+'px',async({page})=>{
  await page.setViewportSize({width,height:900});
  await page.emulateMedia({colorScheme:'dark'});
  // UTC Dec 22 is still Dec 21 in Central time.
  await page.clock.setFixedTime(new Date('2026-12-22T03:00:00Z'));
  await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user:{id:'day-review',email:'admin@example.test',displayName:'Sample Admin',role:'SYSTEM_ADMIN'}}}));
  await page.route('**/api/v1/admin/attendance/reviews/count',r=>r.fulfill({json:{count:1}}));
  let totalsReads=0;
  await page.route('**/api/v1/admin/attendance/reports?*',r=>{totalsReads++;return r.fulfill({json:{students:[avery,sage],hasMore:false,maxTotalMs:avery.totalMs}});});
  const row=(studentId:string,studentName:string,meetingDay:string,totalMs:number,sessionCount:number,status:string,attendeeCount:number,checkedInCount:number)=>
    ({id:meetingDay+':'+studentId,studentId,studentName,meetingDay,totalMs,maxTotalMs:meetingDay==='2026-12-21'?9_000_000:7_200_000,sessionCount,status,attendeeCount,checkedInCount});
  const today=[
    row('avery','Avery Example','2026-12-21',3_600_000,2,'checked_in',3,1),
    row('jordan','Jordan Example','2026-12-21',9_000_000,1,'recorded',3,1),
    row('casey','Casey Example','2026-12-21',7_200_000,1,'recorded',3,1),
  ];
  const prior=[row('avery','Avery Example','2026-12-18',0,1,'missed_checkout',26,0),
    ...Array.from({length:24},(_,i)=>row('example-'+i,'Example '+String(i).padStart(2,'0'),'2026-12-18',3600000,1,'recorded',26,0))];
  const nextPage=[row('zed','Zed Example','2026-12-18',7_200_000,1,'recorded',26,0)];
  const requests:string[][]=[];
  await page.route('**/api/v1/admin/attendance/reports/days?*',r=>{
    const p=new URL(r.request().url()).searchParams;
    requests.push([p.get('from')!,p.get('to')!,p.get('page')!]);
    expect(p.get('from')).toBe(p.get('to'));
    const sort=p.get('sort')??'name';
    expect([...p.keys()].sort()).toEqual(sort==='name'?['from','page','to']:['from','page','sort','to']);
    const entries=[...(p.get('from')==='2026-12-21'?today:p.get('from')==='2026-12-18'?[...prior,...nextPage]:[])];
    const statusOrder:Record<string,number>={checked_in:0,recorded:1,missed_checkout:2};
    entries.sort((a,b)=>{
      const base=a.studentName.localeCompare(b.studentName);
      switch(sort){
        case 'name-desc':return -base;
        case 'hours-asc':return a.totalMs-b.totalMs||base;
        case 'hours-desc':return b.totalMs-a.totalMs||base;
        case 'sessions-asc':return a.sessionCount-b.sessionCount||base;
        case 'sessions-desc':return b.sessionCount-a.sessionCount||base;
        case 'status-asc':return statusOrder[a.status]-statusOrder[b.status]||base;
        case 'status-desc':return statusOrder[b.status]-statusOrder[a.status]||base;
        default:return base;
      }
    });
    const offset=(Number(p.get('page'))-1)*25;
    return r.fulfill({json:{entries:entries.slice(offset,offset+25),hasMore:entries.length>offset+25}});
  });
  const months:string[]=[];
  await page.route('**/api/v1/admin/attendance/reports/days/calendar?*',r=>{
    const p=new URL(r.request().url()).searchParams;const month=p.get('month')!;months.push(month);
    expect([...p.keys()]).toEqual(['month']);
    return r.fulfill({json:{days:month==='2026-12'?['2026-12-18','2026-12-21'].map(day=>({id:day,day})):[]}});
  });
  await page.goto('/admin/?view=reports');
  const nav=page.getByRole('navigation',{name:'Attendance navigation'});
  await expect(nav.getByRole('radio',{name:'Total hours'})).toBeChecked();
  await expect(page.getByText('Sage Example',{exact:true})).toBeVisible();
  expect(requests).toHaveLength(0);
  const dayTab=nav.getByRole('radio',{name:'By day'});
  await dayTab.click();
  const report=page.getByRole('region',{name:'Attendance by day'});
  const latest=report.getByRole('region',{name:'Dec 21, 2026'});
  await expect(latest.getByText('3 attendees',{exact:true})).toBeVisible();
  await expect(latest.getByText('1 checked in',{exact:true})).toBeVisible();
  await expect(latest.getByText('Checked in',{exact:true})).toBeVisible();
  await expect(latest.getByText('Hours recorded',{exact:true})).toHaveCount(2);
  await expect(report.getByText('Sage Example')).toHaveCount(0);
  await expect(report.getByRole('button',{name:'Hours filters'})).toHaveCount(0);
  const todayButton=report.getByRole('button',{name:'Today',exact:true});
  const datePicker=report.getByRole('button',{name:/Choose date/});
  await expect(todayButton).toBeDisabled();
  const dateBounds=(await datePicker.boundingBox())!,todayBounds=(await todayButton.boundingBox())!;
  expect(Math.abs(dateBounds.y-todayBounds.y)).toBeLessThanOrEqual(1);
  expect(todayBounds.x-(dateBounds.x+dateBounds.width)).toBeGreaterThan(0);
  expect(todayBounds.x-(dateBounds.x+dateBounds.width)).toBeLessThanOrEqual(16);
  expect(todayBounds.height).toBe(dateBounds.height);
  const counts=latest.getByRole('group',{name:'Attendance counts'});
  const firstBadge=(await counts.getByText('3 attendees',{exact:true}).boundingBox())!;
  expect(Math.abs(firstBadge.x-dateBounds.x)).toBeLessThanOrEqual(1);
  if(width>=900){
    const table=latest.getByRole('table');
    await expectActionsAligned(table);
    await expect(table.getByRole('button',{name:'Sort by Hours descending'})).toBeVisible();
    await expect(table.getByRole('columnheader',{name:'Scale: 0–2.50 h'})).toBeVisible();
    const bars=table.locator('[data-slot="relative-value-bar"]');
    await expect(bars).toHaveCount(3);
    await expect(table.getByRole('row').filter({hasText:'Jordan Example'}).locator('[data-slot="relative-value-bar"] rect').last()).toHaveAttribute('width','96');
    await page.setViewportSize({width:1100,height:900});
    await expect(bars).toHaveCount(3);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(1100);
    await page.setViewportSize({width:951,height:900});
    await expect(bars).toHaveCount(0);
    await expect(table.getByRole('button',{name:'Sort by Hours descending'})).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(951);
    await page.setViewportSize({width,height:900});
  }else{
    await expect(latest.locator('[data-slot="relative-value-bar"]')).toHaveCount(0);
    await expect(report.getByLabel('Sort by')).toBeVisible();
  }
  expect(requests).toEqual([['2026-12-21','2026-12-21','1']]);
  expect(totalsReads).toBe(1);
  expect(months).toHaveLength(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/admin-attendance-days-'+width+'.png',animations:'disabled'});
  await page.route('**/api/v1/admin/attendance/reports/students/avery/history?*',r=>{
    const p=new URL(r.request().url()).searchParams;
    expect(p.get('from')).toBe('2026-12-21');expect(p.get('to')).toBe('2026-12-21');
    return r.fulfill({json:{logs:[],hasMore:false}});
  });
  await latest.getByRole('button',{name:'Attendance history for Avery Example'}).click();
  const history=page.getByRole('dialog',{name:'Avery Example'});
  await expect(history.locator('[data-admin-empty]')).toBeVisible();
  await history.getByRole('button',{name:'Close'}).click();
  await expect(latest.getByText('Casey Example')).toBeVisible();
  await expect(report.getByRole('button',{name:'Next'})).toHaveCount(0);
  const picker=report.getByRole('button',{name:/Choose date/});
  await picker.click();
  const calendar=page.getByRole('dialog',{name:'Choose date'});
  const friday=calendar.getByRole('button',{name:'Friday, December 18, 2026, Attendance recorded'});
  const monday=calendar.getByRole('button',{name:'Monday, December 21, 2026, Attendance recorded'});
  await expect(friday).toHaveClass(/rt-variant-outline/);
  await expect(monday).toHaveAttribute('aria-pressed','true');
  const brandColor=await page.locator('.stark-brand').evaluate(el=>getComputedStyle(el).color);
  await expect(monday).toHaveCSS('background-color',brandColor);
  await page.emulateMedia({colorScheme:'light'});
  await expect(monday).toHaveCSS('background-color',brandColor);
  await page.emulateMedia({colorScheme:'dark'});
  await expect(calendar.getByRole('button',{name:'Thursday, December 17, 2026',exact:true})).toHaveClass(/rt-variant-soft/);
  const dateButtons=calendar.getByRole('group',{name:'Calendar dates'}).getByRole('button');
  // Radix scales the dialog during its opening animation. Measure rendered
  // targets after that transient transform has settled, not on an arbitrary frame.
  await expect.poll(async()=>{
    const heights=await dateButtons.evaluateAll(buttons=>buttons.map(button=>Math.round(button.getBoundingClientRect().height)));
    return {count:heights.length,uniform:new Set(heights).size===1,minimum:Math.min(...heights)>=(width>=1024?24:32)};
  }).toEqual({count:31,uniform:true,minimum:true});
  const box=await calendar.boundingBox();expect(box!.x).toBeGreaterThanOrEqual(0);expect(box!.x+box!.width).toBeLessThanOrEqual(width+1);
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/admin-attendance-calendar-'+width+'.png',animations:'disabled'});
  await calendar.getByRole('button',{name:'Next month'}).click();
  await expect(calendar.getByText('January 2027')).toBeVisible();
  await expect(calendar.getByRole('button',{name:/Attendance recorded/})).toHaveCount(0);
  await calendar.getByRole('button',{name:'Previous month'}).click();
  await expect(friday).toBeVisible();
  await friday.click();
  await expect(calendar).toHaveCount(0);
  await expect(picker).toBeFocused();
  await expect(report.getByRole('region',{name:'Dec 18, 2026'})).toBeVisible();
  await expect(report.getByText('Missed checkout',{exact:true})).toBeVisible();
  await expect(report.getByText('26 attendees',{exact:true})).toBeVisible();
  if(width>=900){
    const priorTable=report.getByRole('region',{name:'Dec 18, 2026'}).getByRole('table');
    await expect(priorTable.getByRole('columnheader',{name:'Scale: 0–2.00 h'})).toBeVisible();
    await expect(priorTable.getByRole('row').filter({hasText:'Avery Example'}).locator('[data-slot="relative-value-bar"] rect')).toHaveCount(1);
    await expect(priorTable.getByRole('row').filter({hasText:'Example 00'}).locator('[data-slot="relative-value-bar"] rect').last()).toHaveAttribute('width','48');
  }
  await report.getByRole('button',{name:'Next'}).click();
  await expect(report.getByText('Zed Example')).toBeVisible();
  await expect(report.getByText('26 attendees')).toBeVisible();
  await expect(report.getByText('Page 2')).toBeVisible();
  const priorRegion=report.getByRole('region',{name:'Dec 18, 2026'});
  if(width>=900){
    await expect(priorRegion.getByRole('columnheader',{name:'Scale: 0–2.00 h'})).toBeVisible();
    await expect(priorRegion.locator('[data-slot="relative-value-bar"] rect').last()).toHaveAttribute('width','96');
    await priorRegion.getByRole('button',{name:'Sort by Hours descending'}).focus();
    await priorRegion.getByRole('button',{name:'Sort by Hours descending'}).press('Enter');
    await expect(priorRegion.getByRole('columnheader',{name:'Sort by Hours ascending'})).toHaveAttribute('aria-sort','descending');
    await expect(priorRegion.getByRole('rowheader').first()).toHaveText('Zed Example');
    await expect(priorRegion.getByRole('button',{name:'Sort by Hours ascending'})).toBeFocused();
    await priorRegion.getByRole('button',{name:'Sort by Hours ascending'}).click();
    await expect(priorRegion.getByRole('rowheader').first()).toHaveText('Avery Example');
    await priorRegion.getByRole('button',{name:'Sort by Status ascending'}).click();
    await expect(priorRegion.getByRole('columnheader',{name:'Sort by Status descending'})).toHaveAttribute('aria-sort','ascending');
    await priorRegion.getByRole('button',{name:'Sort by Sessions descending'}).click();
    await expect(priorRegion.getByRole('columnheader',{name:'Sort by Sessions ascending'})).toHaveAttribute('aria-sort','descending');
    await priorRegion.getByRole('button',{name:'Sort by Student ascending'}).click();
    await expect(priorRegion.getByRole('columnheader',{name:'Sort by Student descending'})).toHaveAttribute('aria-sort','ascending');
    await priorRegion.getByRole('button',{name:'Sort by Hours descending'}).click();
    await expect(priorRegion.getByRole('rowheader').first()).toHaveText('Zed Example');
  }else{
    await report.getByLabel('Sort by').click();
    await page.getByRole('option',{name:'Hours: high to low'}).click();
    await expect(priorRegion.getByText('Zed Example',{exact:true})).toBeVisible();
  }
  await expect(report.getByText('Page 1')).toBeVisible();
  await page.reload();
  await expect(dayTab).toBeChecked();
  await expect(report.getByRole('region',{name:'Dec 18, 2026'})).toBeVisible();
  if(width>=900)await expect(priorRegion.getByRole('rowheader').first()).toHaveText('Zed Example');
  else await expect(report.getByLabel('Sort by')).toHaveText('Hours: high to low');
  await report.getByRole('button',{name:'Today',exact:true}).click();
  await expect(latest.getByText('3 attendees',{exact:true})).toBeVisible();
  await nav.getByRole('radio',{name:'Total hours'}).click();
  await expect(page.getByRole('region',{name:'Attendance hours'}).getByLabel('From',{exact:true})).toHaveValue('2026-12-01');
  await expect(page.getByRole('button',{name:'Hours filters'})).toBeVisible();
});
