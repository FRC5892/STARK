import { expect,test } from '@playwright/test';

test('empty Admin lists and histories expose an empty state but no review actions',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  const user={id:'empty-state-owner',email:'owner@example.test',displayName:'Sample System',role:'SYSTEM_ADMIN'};
  await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user}}));
  await page.route('**/api/v1/admin/students/search',r=>r.fulfill({json:{students:[],total:0,matched:0,hasMore:false}}));
  await page.route('**/api/v1/admin/attendance/reviews/count',r=>r.fulfill({json:{count:0}}));
  await page.route('**/api/v1/admin/attendance/reviews?*',r=>r.fulfill({json:{reviews:[],hasMore:false}}));
  await page.route('**/api/v1/admin/attendance/reviews/scans?*',r=>r.fulfill({json:{scans:[],hasMore:false,total:0,windowDays:14}}));
  await page.route('**/api/v1/admin/attendance/reports/days?*',r=>r.fulfill({json:{entries:[],hasMore:false}}));
  await page.route('**/api/v1/admin/users',r=>r.fulfill({json:{users:[]}}));
  await page.route('**/api/v1/admin/security-logs?*',r=>r.fulfill({json:{logs:[]}}));
  await page.route('**/api/v1/admin/kiosks',r=>r.fulfill({json:{devices:[]}}));
  await page.route('**/api/v1/admin/kiosks/audit?*',r=>r.fulfill({json:{logs:[]}}));
  await page.route('**/api/v1/admin/enrollment/sessions/open',r=>r.fulfill({json:{sessions:[],pendingReviewCount:0}}));
  await page.route('**/api/v1/admin/enrollment/sessions',r=>r.fulfill({json:{sessions:[],pending:[],activity:[]}}));
  const preview=process.env.STARK_PREVIEW_DIR;
  async function show(view:string,filename:string){
    await page.goto('/admin/?view='+view);
    const text=page.locator('[data-admin-empty]').first();
    await expect(text).toBeVisible();
    await expect(text).not.toHaveText('');
    if(preview)await page.screenshot({path:preview+'/'+filename+'.png'});
  }
  await show('reports','empty-hours');
  await expect(page.getByRole('heading',{name:'Attendees · 0',exact:true})).toBeVisible();
  await show('reviews','empty-pending');
  const pendingTabs=page.getByRole('radiogroup',{name:'Pending section'});
  await pendingTabs.getByRole('radio',{name:'Enrollment',exact:true}).click();
  await expect(page.getByRole('region',{name:'Enrollment reviews'}).locator('[data-admin-empty]')).toBeVisible();
  await pendingTabs.getByRole('radio',{name:'Attendance',exact:true}).click();
  await expect(page.getByRole('region',{name:'Scans not recorded'})).toHaveCount(0);
  await page.getByRole('button',{name:'Review history',exact:true}).click();
  await expect(page.getByRole('dialog').locator('[data-admin-empty]')).toBeVisible();
  if(preview)await page.screenshot({path:preview+'/empty-review-audit.png'});
  await show('admins','empty-users');
  await expect(page.getByRole('heading',{name:'Users · 0',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'User history',exact:true}).click();
  await expect(page.getByRole('dialog').locator('[data-admin-empty]')).toBeVisible();
  if(preview)await page.screenshot({path:preview+'/empty-account-audit.png'});
  await show('kiosks','empty-kiosks');
  await expect(page.getByRole('heading',{name:'Kiosks · 0',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Kiosk history',exact:true}).click();
  await expect(page.getByRole('dialog').locator('[data-admin-empty]')).toBeVisible();
  if(preview)await page.screenshot({path:preview+'/empty-kiosk-audit.png'});
  await show('students','empty-students');
  await expect(page.getByRole('heading',{name:'Students · 0 of 0',exact:true})).toBeVisible();
  await page.getByRole('radio',{name:'Enrollment',exact:true}).click();
  await expect(page.locator('[data-admin-empty]')).toBeVisible();
  await expect(page.getByRole('region',{name:'Enrollment reviews'})).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Needs review'})).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Sessions · 0',exact:true})).toBeVisible();

  if(preview)await page.screenshot({path:preview+'/empty-enrollment-management.png',animations:'disabled'});
  await page.goto('/enrollment/');
  await expect(page.getByRole('heading',{name:'Enrollment link needed'})).toBeVisible();
  if(preview)await page.screenshot({path:preview+'/empty-enrollment-public.png'});
});

test('failed loads never claim a roster is empty',async({page})=>{
  const user={id:'empty-state-owner',email:'owner@example.test',displayName:'Sample System',role:'SYSTEM_ADMIN'};
  await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user}}));
  await page.route('**/api/v1/admin/students/search',r=>r.fulfill({status:503,json:{error:'unavailable'}}));
  await page.route('**/api/v1/admin/users',r=>r.fulfill({status:503,json:{error:'unavailable'}}));
  await page.route('**/api/v1/admin/kiosks',r=>r.fulfill({status:503,json:{error:'unavailable'}}));
  for(const view of ['students','admins','kiosks']){
    await page.goto('/admin/?view='+view);
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.locator('[data-admin-empty]')).toHaveCount(0);
  }
});
