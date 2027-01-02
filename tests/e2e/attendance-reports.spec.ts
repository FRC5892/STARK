import {expectSectionTitleAligned,expectLargeActions,expectCenteredTableRows} from './shared-form-checks';
import {rosterPage} from './roster-fixture';
import { expect, test, type Locator } from '@playwright/test';

const avery={id:'avery',studentName:'Avery Example',firstName:'Avery',lastName:'Example',externalId:'0007401',preferredName:null,graduationYear:2028,active:true,completedMs:5_100_000,approvedMs:3_600_000,pendingCount:1,totalMs:8_700_000,meetingCount:2,sessionCount:3};
async function expectActionsHeader(table:Locator){
  await expectCenteredTableRows(table);
  const header=table.getByRole('columnheader',{name:'Actions',exact:true});
  await expect(header).toBeVisible();
  await expect(header).toHaveText('');
  await expect(table.getByRole('button',{name:/Attendance history for/}).first()).toBeVisible();
}
const sage={id:'sage',studentName:'Sage Example',firstName:'Sage',lastName:'Example',externalId:'0007402',preferredName:null,graduationYear:2029,active:true,completedMs:0,approvedMs:0,pendingCount:0,totalMs:0,meetingCount:0,sessionCount:0};

test('Hours CSV in Sync exports the entire selected date range',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.clock.setFixedTime(new Date('2026-12-21T18:00:00Z'));
  await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:{id:'export-admin',email:'admin@example.test',displayName:'Sample Admin',role:'SYSTEM_ADMIN'}}}));
  await page.route('**/api/v1/admin/attendance/reviews/count',route=>route.fulfill({json:{count:0}}));
  await page.route('**/api/v1/admin/students/search',route=>route.fulfill({json:{students:[avery],total:26,matched:26,hasMore:true,maxTotalMs:avery.totalMs}}));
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
  await page.goto('/admin/?view=students');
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

test('Mobile Hours dialog fits the keyboard visual viewport without auto-focusing number input',async({browser,baseURL})=>{
  const context=await browser.newContext({baseURL,viewport:{width:390,height:844},isMobile:true,hasTouch:true,colorScheme:'dark'});
  const page=await context.newPage();
  try {
    await page.clock.setFixedTime(new Date('2026-12-21T18:00:00Z'));
    await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user:{id:'keyboard-mentor',email:'mentor@example.test',displayName:'Sample Mentor',role:'MENTOR'}}}));
    await page.route('**/api/v1/admin/attendance/reviews/count',r=>r.fulfill({json:{count:0}}));
    await page.route('**/api/v1/admin/students/search',r=>rosterPage(r,[avery]));
    await page.goto('/admin/?view=students');
    const trigger=page.getByRole('button',{name:'Hours filters'});
    await trigger.tap();
    const dialog=page.getByRole('dialog',{name:'Filters and sorting'});
    const search=dialog.getByLabel('min',{exact:true});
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
    await search.fill('1');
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
    await expect(page.getByRole('group',{name:'Applied Hours filters'})).toContainText('Total: 1 h or more');
  } finally {await context.close();}
});

test('Wide touch Hours dialog ignores stale collapsed visual viewport measurements',async({browser,baseURL})=>{
  const context=await browser.newContext({baseURL,viewport:{width:951,height:690},isMobile:true,hasTouch:true,colorScheme:'dark'});
  const page=await context.newPage();
  try {
    await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user:{id:'wide-touch-mentor',email:'mentor@example.test',displayName:'Sample Mentor',role:'MENTOR'}}}));
    await page.route('**/api/v1/admin/attendance/reviews/count',r=>r.fulfill({json:{count:0}}));
    await page.route('**/api/v1/admin/students/search',r=>rosterPage(r,[avery]));
    await page.goto('/admin/?view=students');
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
    const dialog=page.getByRole('dialog',{name:'Filters and sorting'});
    const search=dialog.getByLabel('min',{exact:true});
    const apply=dialog.getByRole('button',{name:'Apply filters'});
    await expect(dialog.getByRole('heading',{name:'Filters and sorting'})).toBeFocused();
    await expect(search).toBeInViewport({ratio:1});
    await expect(apply).toBeInViewport({ratio:1});
    await expect(dialog.getByRole('button',{name:'Close filters'})).toBeInViewport({ratio:1});
    if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/hours-dialog-wide-touch.png',animations:'disabled'});
    // A legitimate keyboard resize remains bounded. Then simulate a stale
    // measurement after unfolding, without losing the draft or trapping focus.
    await search.tap();
    await search.fill('1');
    await setHeight(320,0);
    await expect.poll(async()=>{
      const bounds=await dialog.boundingBox();
      return !!bounds&&bounds.y>=0&&bounds.y+bounds.height<=320;
    }).toBe(true);
    await page.setViewportSize({width:1000,height:720});
    await setHeight(112,0);
    await expect(search).toHaveValue('1');
    await expect(apply).toBeInViewport({ratio:1});
    await apply.tap();
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(page.getByRole('group',{name:'Applied Hours filters'})).toContainText('Total: 1 h or more');
    await setHeight(720,0);
    await trigger.tap();
    await search.fill('2');
    await page.touchscreen.tap(2,2);
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(page.getByRole('group',{name:'Applied Hours filters'})).toContainText('Total: 1 h or more');
    await trigger.tap();
    await expect(search).toHaveValue('1');
    await dialog.getByRole('button',{name:'Close filters'}).tap();
  } finally {await context.close();}
});

for(const width of [320,1280])test('Attendance by day calendar highlights actual meeting dates at '+width+'px',async({page})=>{
  await page.setViewportSize({width,height:900});
  await page.emulateMedia({colorScheme:'dark'});
  // UTC Dec 22 is still Dec 21 in Central time.
  await page.clock.setFixedTime(new Date('2026-12-22T03:00:00Z'));
  await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user:{id:'day-review',email:'admin@example.test',displayName:'Sample Admin',role:'SYSTEM_ADMIN'}}}));
  await page.route('**/api/v1/admin/attendance/reviews/count',r=>r.fulfill({json:{count:1}}));
  let totalsReads=0;
  await page.route('**/api/v1/admin/students/search',r=>{totalsReads++;return rosterPage(r,[avery,sage]);});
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
  const report=page.getByRole('region',{name:'Attendance by day'});
  const latest=report.getByRole('region',{name:'Dec 21, 2026'});
  await expect(latest.getByRole('heading',{name:'Attendees · 3',exact:true})).toBeVisible();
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
  if(width<900)await expectSectionTitleAligned(latest,latest.getByRole('listitem').first());
  if(width>=900){
    const table=latest.getByRole('table');
    await expectActionsHeader(table);
    const titleRow=table.getByRole('row').first();
    await expect(titleRow.getByRole('columnheader',{name:'Attendees · 3',exact:true})).toHaveAttribute('colspan','6');
    await expect(titleRow.getByText('1 checked in',{exact:true})).toBeVisible();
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
    await expect(table.getByRole('row').first().getByRole('columnheader',{name:'Attendees · 3',exact:true})).toHaveAttribute('colspan','5');
    await expect(table.getByRole('button',{name:'Sort by Hours descending'})).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(951);
    await page.setViewportSize({width,height:900});
  }else{
    await expect(latest.locator('[data-slot="relative-value-bar"]')).toHaveCount(0);
    await expect(report.getByLabel('Sort by')).toBeVisible();
  }
  expect(requests).toEqual([['2026-12-21','2026-12-21','1']]);
  expect(totalsReads).toBe(0);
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
  await expect(report.getByRole('heading',{name:'Attendees · 26',exact:true})).toBeVisible();
  if(width>=900){
    const priorTable=report.getByRole('region',{name:'Dec 18, 2026'}).getByRole('table');
    await expect(priorTable.getByRole('columnheader',{name:'Scale: 0–2.00 h'})).toBeVisible();
    await expect(priorTable.getByRole('row').filter({hasText:'Avery Example'}).locator('[data-slot="relative-value-bar"] rect')).toHaveCount(1);
    await expect(priorTable.getByRole('row').filter({hasText:'Example 00'}).locator('[data-slot="relative-value-bar"] rect').last()).toHaveAttribute('width','48');
  }
  await report.getByRole('button',{name:'Next'}).click();
  await expect(report.getByText('Zed Example')).toBeVisible();
  await expect(report.getByRole('heading',{name:'Attendees · 26',exact:true})).toBeVisible();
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
  await expect(report.getByRole('region',{name:'Dec 18, 2026'})).toBeVisible();
  if(width>=900)await expect(priorRegion.getByRole('rowheader').first()).toHaveText('Zed Example');
  else await expect(report.getByLabel('Sort by')).toHaveText('Hours: high to low');
  await report.getByRole('button',{name:'Today',exact:true}).click();
  await expect(latest.getByRole('heading',{name:'Attendees · 3',exact:true})).toBeVisible();
  await page.getByRole('link',{name:'Students',exact:true}).click();
  await expect(page.getByRole('region',{name:'Student roster'}).getByLabel('From',{exact:true})).toHaveValue('2026-12-01');
  await expect(page.getByRole('button',{name:'Hours filters'})).toBeVisible();
});
