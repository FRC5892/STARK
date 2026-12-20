import { expect, test } from '@playwright/test';

const avery={id:'avery',studentName:'Avery Example',completedMs:5_100_000,approvedMs:3_600_000,pendingCount:1,totalMs:8_700_000,meetingCount:2,sessionCount:3};
const sage={id:'sage',studentName:'Sage Example',completedMs:0,approvedMs:0,pendingCount:0,totalMs:0,meetingCount:0,sessionCount:0};

for(const {width,role} of [{width:320,role:'MENTOR'},{width:390,role:'MENTOR'},{width:469,role:'SYSTEM_ADMIN'},{width:951,role:'SYSTEM_ADMIN'}]) {
  test(`attendance reports use Central dates and show credited totals at ${width}px`,async({page})=>{
    await page.setViewportSize({width,height:850});
    await page.emulateMedia({colorScheme:'dark'});
    // January in UTC but still December in Chicago.
    await page.clock.setFixedTime(new Date('2027-01-01T03:30:00.000Z'));
    await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:{id:'report-user',email:'staff@example.test',displayName:'Sample Staff',role}}}));
    await page.route('**/api/v1/admin/attendance/reviews/count',route=>route.fulfill({json:{count:0}}));
    await page.route('**/api/v1/admin/students',route=>route.fulfill({json:{students:[]}}));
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
    await page.getByRole('link',{name:'Hours',exact:true}).click();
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
    if(width<900) {
      expect(endBox!.y).toBeGreaterThan(startBox!.y+startBox!.height);
      expect(endBox!.x).toBe(startBox!.x);
    } else {
      expect(endBox!.y).toBe(startBox!.y);
      expect(endBox!.x).toBeGreaterThan(startBox!.x);
    }
    const refresh=report.getByRole('button',{name:'Refresh',exact:true});
    const refreshBox=await refresh.boundingBox();
    expect(refreshBox).not.toBeNull();
    const apply=report.getByRole('button',{name:'Apply',exact:true});
    const applyBox=await apply.boundingBox();
    expect(applyBox).not.toBeNull();
    if(width>=900) {
      expect(startBox?.y).toBe(applyBox?.y);
      expect(endBox?.y).toBe(applyBox?.y);
      expect(endBox?.height).toBe(applyBox?.height);
      expect(refreshBox?.y).toBe(applyBox?.y);
      expect(refreshBox!.x).toBeGreaterThan(applyBox!.x+applyBox!.width);
    } else {
      if(width===320) {
        expect(refreshBox!.y+refreshBox!.height).toBeLessThan(startBox!.y);
      } else {
        const form=report.getByRole('form',{name:'Report date range'});
        expect(refreshBox!.y).toBe((await form.boundingBox())!.y);
        expect(refreshBox!.x).toBeGreaterThan(startBox!.x+startBox!.width);
        expect(startBox!.y).toBeLessThan(refreshBox!.y+refreshBox!.height);
      }
      expect(applyBox!.y).toBeGreaterThan(endBox!.y+endBox!.height);
      expect(applyBox!.x).toBe(endBox!.x);
    }
    const list=report.getByRole(width<900?'list':'table',{name:'Attendance totals by student'});
    if(width>=900)await expect(list.getByRole('columnheader')).toHaveText(['Student','Hours','Approved','Total','Pending checkouts','Participation']);
    const item=width<900?'listitem':'row';
    const entry=list.getByRole(item).filter({hasText:'Avery Example'});
    await expect(entry).toContainText('2 meetings · 3 sessions');
    await expect(entry.getByText('1.42',{exact:true})).toBeVisible();
    await expect(entry.getByText('1.00',{exact:true})).toBeVisible();
    await expect(entry.getByText('1',{exact:true})).toBeVisible();
    await expect(entry.getByText(width<900?'2.42 hours':'2.42',{exact:true})).toBeVisible();
    expect(requests).toEqual([{from:'2026-12-01',to:'2026-12-31',page:'1'}]);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:`${process.env.STARK_PREVIEW_DIR}/reports-${width}.png`});
    await report.getByRole('button',{name:'Next'}).click();
    await expect(report.getByText('Page 2',{exact:true})).toBeVisible();
    await expect(list.getByRole(item).filter({hasText:'Sage Example'})).toBeVisible();
    await expect(entry).toHaveCount(0);
    await expect(report.getByRole('button',{name:'Next'})).toBeDisabled();
    expect(requests.at(-1)).toEqual({from:'2026-12-01',to:'2026-12-31',page:'2'});
    await from.fill('2026-12-18');
    await to.fill('2026-12-17');
    await report.getByRole('button',{name:'Apply',exact:true}).click();
    await expect(report.getByRole('alert')).toHaveText('End date must be on or after the start date');
    expect(requests).toHaveLength(2);
    await to.fill('2026-12-19');
    expect(requests).toHaveLength(2);
    await report.getByRole('button',{name:'Apply',exact:true}).click();
    await expect(report.getByText('No students for this date range')).toBeVisible();
    expect(requests.at(-1)).toEqual({from:'2026-12-18',to:'2026-12-19',page:'1'});
    // Refresh re-fetches the applied range and must not submit the form on wide screens.
    await to.fill('2026-12-21');
    await refresh.click();
    await expect.poll(()=>requests.length).toBe(4);
    expect(requests.at(-1)).toEqual({from:'2026-12-18',to:'2026-12-19',page:'1'});
    await expect(to).toHaveValue('2026-12-21');
  });
}
