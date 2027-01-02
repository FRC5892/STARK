import {expectTimestampGroups,expectSectionTitleAligned,expectStandardFields,expectLargeActions,expectEvenControlRows,expectHistoryHeader,expectCenteredTableRows} from './shared-form-checks';
import { expect, test, type Locator } from '@playwright/test';

const rows=[
  {id:'a',studentId:'sage',studentName:'Sage Example',meetingDay:'2026-12-18',checkInAt:'2026-12-18T23:44:00.000Z',
    earlier:[{checkInAt:'2026-12-18T21:15:00.000Z',checkOutAt:'2026-12-18T23:42:00.000Z'}],decision:null},
  {id:'b',studentId:'avery',studentName:'Avery Example',meetingDay:'2026-12-18',checkInAt:'2026-12-18T21:07:00.000Z',earlier:[],decision:null},
  {id:'c',studentId:'robin',studentName:'Robin Example',meetingDay:'2026-12-18',checkInAt:'2026-12-18T21:22:00.000Z',earlier:[],decision:null},
];
const scans=[
  {id:'s1',studentName:'Jordan Example',kiosk:'Main check-in kiosk',reason:'activation_closed',
    capturedAt:'2026-12-18T23:50:00.000Z',receivedAt:'2026-12-18T23:58:00.000Z',attendedThatDay:true},
  {id:'s2',studentName:'ID 1234567',kiosk:'Main check-in kiosk',reason:'state_changed',
    capturedAt:'2026-12-18T23:51:00.000Z',receivedAt:'2026-12-18T23:59:00.000Z',attendedThatDay:null},
];
// Individual and bulk pairs remain together, inside the visible list, at every layout.
async function expectInlinePair(container:Locator,left:Locator,right:Locator){
  await expect(left).toBeVisible();await expect(right).toBeVisible();
  const [a,b,bounds]=await Promise.all([left.boundingBox(),right.boundingBox(),container.boundingBox()]);
  expect(Math.abs(a!.y-b!.y)).toBeLessThanOrEqual(1);
  expect(b!.x).toBeGreaterThanOrEqual(a!.x+a!.width);
  expect(a!.x).toBeGreaterThanOrEqual(bounds!.x-1);
  expect(b!.x+b!.width).toBeLessThanOrEqual(bounds!.x+bounds!.width+1);
}
for(const width of [305,320,900,1100]){
  test(`a mentor can review earlier attendance at ${width}px`,async({page})=>{
    await page.setViewportSize({width,height:950});
    await page.emulateMedia({colorScheme:width===1100?'light':'dark'});
    let pending=[...rows];
    let resolved:unknown[]=[];
    const writes:unknown[]=[];
    const auditPages:string[]=[];
    const endpoint='**/api/v1/admin/attendance/reviews';
    await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:{id:'m',email:'mentor@example.test',displayName:'Sample Mentor',role:'MENTOR'}}}));
    await page.route('**/api/v1/admin/students/search',route=>route.fulfill({json:{students:[],total:0,matched:0,hasMore:false}}));
    await page.route(endpoint+'/count',route=>route.fulfill({json:{count:pending.length}}));
    await page.route(endpoint+'/scans?*',route=>route.fulfill({json:{scans,hasMore:false,total:scans.length,windowDays:14}}));
    await page.route(endpoint+'?*',route=>{
      const params=new URL(route.request().url()).searchParams;
      if(params.get('state')!=='resolved')return route.fulfill({json:{reviews:pending,hasMore:false}});
      const auditPage=params.get('page')??'1';
      auditPages.push(auditPage);
      return route.fulfill({json:{reviews:auditPage==='1'?resolved.slice(0,2):resolved.slice(2),hasMore:auditPage==='1'&&resolved.length>2}});
    });
    await page.route(endpoint,async route=>{
      expect(route.request().method()).toBe('POST');
      const input=route.request().postDataJSON();
      writes.push(input);
      resolved=[...resolved,...pending.filter(row=>input.sessionIds.includes(row.id)).map(row=>({
        ...row,decision:{hours:input.hours,kind:input.kind,actor:'Sample Mentor',reviewedAt:'2026-12-19T20:00:00.000Z'},
      }))];
      pending=pending.filter(row=>!input.sessionIds.includes(row.id));
      await route.fulfill({json:{resolved:input.sessionIds.length}});
    });
    await page.route('**/api/v1/admin/enrollment/sessions/open',route=>route.fulfill({json:{sessions:[],pendingReviewCount:0}}));
    await page.route('**/api/v1/admin/enrollment/sessions',route=>route.fulfill({json:{sessions:[],pending:[],activity:[]}}));
    await page.goto('/admin/');
    await page.getByRole('link',{name:/Pending/}).click();
    const pendingSection=page.getByRole('region',{name:'Attendance reviews'});
    await expect(pendingSection.getByRole('heading',{name:'Attendance reviews · 3'})).toBeVisible();
    await expect(pendingSection.getByRole('button',{name:'Review history'})).toBeVisible();
    const entryRole=width<900?'article':'row';
    // Scans the server sent to review have no session, so they are listed separately and read-only.
    const notRecorded=page.getByRole('region',{name:'Scans not recorded'});
    await expect(notRecorded.getByRole('heading',{name:'Scans not recorded · 2'})).toBeVisible();
    await expectTimestampGroups(notRecorded);await expectTimestampGroups(pendingSection);
    if(width<900){
      await expectSectionTitleAligned(pendingSection,pendingSection.getByRole('article').first());
      await expectSectionTitleAligned(notRecorded,notRecorded.getByRole('listitem').first());
    }
    if(width===1100){
      const scansTable=notRecorded.getByRole('table');
      const pendingTable=pendingSection.getByRole('table');
      await expectCenteredTableRows(scansTable);
      await expectCenteredTableRows(pendingTable);
      await expect(scansTable.getByRole('heading',{name:'Scans not recorded · 2'})).toBeVisible();
      await expect(scansTable.getByRole('columnheader',{name:'Scans not recorded · 2'})).toHaveAttribute('colspan','5');
      await expect(scansTable.getByText(/Last 14 days/)).toBeVisible();
      await expect(pendingTable.getByRole('heading',{name:'Attendance reviews · 3'})).toBeVisible();
      await expect(pendingTable.getByRole('columnheader',{name:'Attendance reviews · 3'})).toHaveAttribute('colspan','6');
      await expect(pendingTable.getByRole('button',{name:'Review history'})).toBeVisible();
      const textStart=async(locator:import('@playwright/test').Locator)=>locator.evaluate(el=>el.getBoundingClientRect().left+parseFloat(getComputedStyle(el).paddingLeft));
      const [heading,studentHeader,studentRow]=await Promise.all([
        textStart(notRecorded.getByRole('heading')),
        textStart(notRecorded.getByRole('columnheader',{name:'Student',exact:true})),
        textStart(notRecorded.getByRole('rowheader',{name:'Jordan Example',exact:true})),
      ]);
      expect(Math.max(heading,studentHeader,studentRow)-Math.min(heading,studentHeader,studentRow)).toBeLessThanOrEqual(2);
    }
    if(process.env.STARK_PREVIEW_DIR){
      await page.screenshot({path:`${process.env.STARK_PREVIEW_DIR}/reviews-${width}.png`,fullPage:true,animations:'disabled'});
      await notRecorded.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Scans not recorded '+width+'.png',animations:'disabled'});
    }
    const scan=notRecorded.getByRole(width<900?'listitem':'row',{name:'Jordan Example scan'});
    await expect(scan.getByText('Kiosk turned off',{exact:true})).toBeVisible();
    await expect(scan.getByText('Attended',{exact:true})).toBeVisible();
    await expect(scan.getByText(/Dec 18, 5:50/)).toBeVisible();
    await expect(scan.getByRole('button')).toHaveCount(0);
    await expect(notRecorded.getByRole(width<900?'listitem':'row',{name:'ID 1234567 scan'}).getByText('Unknown',{exact:true})).toBeVisible();
    if(width>=900) await expect(page.getByRole('table',{name:'Attendance reviews'})).toBeVisible();
    const sage=page.getByRole(entryRole,{name:/Sage Example/});
    await expect(sage.getByText('5:44 PM',{exact:true})).toBeVisible();
    await expect(sage.getByText(/Out 5:42 PM/)).toBeVisible();
    const approve=sage.getByRole('button',{name:'Approve',exact:true});
    await expectInlinePair(pendingSection,sage.getByRole('button',{name:'Dismiss',exact:true}),approve);
    if(width===1100){
      const centers=await Promise.all([
        sage.getByText('Sage Example',{exact:true}),sage.getByText('5:44 PM',{exact:true}),
        sage.getByRole('checkbox',{name:'Select Sage Example'}),approve,
      ].map(async locator=>{
        const box=await locator.boundingBox();
        return box!.y+box!.height/2;
      }));
      expect(Math.max(...centers)-Math.min(...centers)).toBeLessThanOrEqual(2);
    }
    const navigation=page.getByRole('navigation',{name:'Admin navigation'});
    await expect(navigation.getByRole('link',{name:'Attendance',exact:true})).toHaveAttribute('href','/admin/?view=reports');
    await expect(navigation.getByRole('link',{name:'Settings',exact:true})).toHaveCount(0);
    await expect(page.getByRole('radio',{name:'Users',exact:true})).toHaveCount(0);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await sage.getByRole('button',{name:'Dismiss'}).click();
    await expect(page.getByRole('dialog')).toContainText('will receive no hours for this check-in');
    await expectLargeActions(page.getByRole('dialog'));
    await expect(page.getByRole('dialog').getByRole('button',{name:'Dismiss',exact:true})).toHaveAttribute('data-accent-color','red');
    if(process.env.STARK_PREVIEW_DIR&&width===320) await page.getByRole('dialog').screenshot({path:`${process.env.STARK_PREVIEW_DIR}/reviews-dismiss-dialog.png`,animations:'disabled'});
    await page.getByRole('dialog').getByRole('button',{name:'Dismiss'}).click();
    await expect(sage).toHaveCount(0);
    await expect(pendingSection.getByRole('heading',{name:'Attendance reviews · 2'})).toBeVisible();
    const avery=page.getByRole(entryRole,{name:/Avery Example/});
    const checkbox=avery.getByRole('checkbox',{name:'Select Avery Example'});
    const name=avery.getByText('Avery Example',{exact:true});
    const [checkboxBox,nameBox]=await Promise.all([checkbox.boundingBox(),name.boundingBox()]);
    expect(checkboxBox!.x+checkboxBox!.width).toBeLessThan(nameBox!.x);
    await name.click();
    await expect(checkbox).toBeChecked();
    if(width>=900) {
      await expect(pendingSection.getByRole('table').getByRole('button',{name:'Approve selected'})).toBeVisible();
      await expect(page.getByRole('checkbox',{name:'Select all on this page'})).toHaveAttribute('aria-checked','mixed');
      await page.getByRole('checkbox',{name:'Select all on this page'}).click();
    } else await page.getByRole('checkbox',{name:'Select Robin Example'}).check();
    const clear=pendingSection.getByRole('button',{name:'Clear selection'});
    const bulkApprove=pendingSection.getByRole('button',{name:'Approve selected'});
    await expect(clear).toHaveText('Clear');
    await expectInlinePair(pendingSection,clear,bulkApprove);
    if(width<900){
      await clear.click();
      await expect(checkbox).not.toBeChecked();
      await expect(bulkApprove).toHaveCount(0);
      await checkbox.check();
      await page.getByRole('checkbox',{name:'Select Robin Example'}).check();
      await expectInlinePair(pendingSection,clear,bulkApprove);
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:`${process.env.STARK_PREVIEW_DIR}/reviews-selected-${width}.png`,animations:'disabled'});
    await page.getByRole('button',{name:'Approve selected'}).click();
    const dialog=page.getByRole('dialog');
    await expectStandardFields(dialog,1);
    await expectEvenControlRows(dialog,1);
    await expectLargeActions(dialog);
    expect(writes).toHaveLength(1);
    if(process.env.STARK_PREVIEW_DIR&&width===320) await dialog.screenshot({path:`${process.env.STARK_PREVIEW_DIR}/reviews-approve-dialog.png`,animations:'disabled'});
    await dialog.getByRole('button',{name:'Approve 1 hour'}).click();
    const empty=page.locator('[data-admin-empty]');
    await expect(empty).toBeVisible();
    await expect(pendingSection.getByRole('heading',{name:'Attendance reviews · 0'})).toBeVisible();
    await expect(pendingSection.getByRole('button',{name:'Review history'})).toBeVisible();
    expect(writes).toEqual([{sessionIds:['a'],hours:0,kind:'stray_scan'},{sessionIds:['b','c'],hours:1,kind:'bulk'}]);
    const trigger=page.getByRole('button',{name:'Review history',exact:true});
    const history=page.getByRole('region',{name:'Review history entries'});
    await expect(trigger).toHaveAttribute('aria-expanded','false');
    await expect(history).toHaveCount(0);
    expect(auditPages).toEqual([]);
    if(process.env.STARK_PREVIEW_DIR&&width===320) await page.screenshot({path:`${process.env.STARK_PREVIEW_DIR}/reviews-audit-closed.png`});
    await trigger.click();
    await expectHistoryHeader(page.getByRole('dialog',{name:'Review history'}),'Review history');
    await expect(history.getByRole('article',{name:/Sage Example/}).getByText('Dismissed',{exact:true})).toBeVisible();
    await expect(history.getByRole('article',{name:/Avery Example/}).getByText('Sample Mentor · Bulk approval')).toBeVisible();
    await expect(history.getByRole('button',{name:'Approve',exact:true})).toHaveCount(0);
    await expectTimestampGroups(history);
    if(process.env.STARK_PREVIEW_DIR&&width===1100) await page.screenshot({path:`${process.env.STARK_PREVIEW_DIR}/reviews-audit-open.png`});
    await history.getByRole('button',{name:'Next'}).click();
    await expect(history.getByRole('article',{name:/Robin Example/})).toBeVisible();
    expect(auditPages).toEqual(['1','2']);
    await page.getByRole('dialog',{name:'Review history'}).getByRole('button',{name:'Close',exact:true}).click();
    await expect(trigger).toBeFocused();
    await expect(history).toHaveCount(0);
  });
}

for(const width of [305,320])test('all four tabs fit or scroll within the phone shell at '+width+'px with a pending count',async({page})=>{
  await page.setViewportSize({width,height:844});
  await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:{id:'a',email:'admin@example.test',displayName:'Sample Admin',role:'SYSTEM_ADMIN'}}}));
  await page.route('**/api/v1/admin/attendance/reviews/count',route=>route.fulfill({json:{count:25}}));
  await page.route('**/api/v1/admin/attendance/reviews?*',route=>route.fulfill({json:{reviews:[],hasMore:false}}));
  await page.route('**/api/v1/admin/attendance/reviews/scans?*',route=>route.fulfill({json:{scans:[],hasMore:false,total:0,windowDays:14}}));
  await page.route('**/api/v1/admin/enrollment/sessions/open',route=>route.fulfill({json:{sessions:[],pendingReviewCount:4}}));
  await page.route('**/api/v1/admin/enrollment/sessions',route=>route.fulfill({json:{sessions:[],pending:[],activity:[]}}));
  await page.goto('/admin/?view=reviews');
  const nav=page.getByRole('navigation',{name:'Admin navigation'});
  await expect(nav.getByRole('link')).toHaveCount(4);
  for(const [index,name] of ['Attendance','Pending 29','Students','Settings'].entries()){
    const link=nav.getByRole('link').nth(index);
    await expect(link).toBeVisible();
    await expect(link).toHaveAccessibleName(name);
  }
  await expect(page.getByRole('navigation',{name:'Settings navigation'})).toHaveCount(0);
  await expect(nav.getByRole('link',{name:/Pending/})).toContainText('29');
  const tabs=page.getByRole('radiogroup',{name:'Pending section'});
  await expect(tabs.getByRole('radio',{name:'Attendance, 25 pending reviews'})).toBeVisible();
  await expect(tabs.getByRole('radio',{name:'Enrollment, 4 pending reviews'})).toBeVisible();
  for(const tab of await tabs.getByRole('radio').all()){
    await tab.scrollIntoViewIfNeeded();
    await expect(tab).toBeInViewport({ratio:0.99});
  }
  // Font metrics vary by browser/OS. The stock tab bar may scroll
  // horizontally, but every link must be reachable in the viewport.
  const tabList=nav.getByRole('list');
  await expect(tabList).toHaveCSS('overflow-x','auto');
  for(const link of await nav.getByRole('link').all()){
    await link.scrollIntoViewIfNeeded();
    await link.focus();
    await expect(link).toBeInViewport({ratio:0.99});
    await expect(link).toBeFocused();
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await page.route('**/api/v1/admin/users',route=>route.fulfill({json:{users:[]}}));
  await nav.getByRole('link',{name:'Settings',exact:true}).press('Enter');
  await expect(page).toHaveURL(/view=admins/);
  await expect(page.getByRole('radio',{name:'Users',exact:true})).toBeVisible();
});
