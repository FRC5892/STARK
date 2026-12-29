import { expect,test } from '@playwright/test';

test('empty Admin lists and histories give distinct, plain-English messages',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  const user={id:'empty-state-owner',email:'owner@example.test',displayName:'Sample System',role:'SYSTEM_ADMIN'};
  await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user}}));
  await page.route('**/api/v1/admin/students/search',r=>r.fulfill({json:{students:[],total:0,matched:0,hasMore:false}}));
  await page.route('**/api/v1/admin/attendance/reviews/count',r=>r.fulfill({json:{count:0}}));
  await page.route('**/api/v1/admin/attendance/reviews?*',r=>r.fulfill({json:{reviews:[],hasMore:false}}));
  await page.route('**/api/v1/admin/attendance/reviews/scans?*',r=>r.fulfill({json:{scans:[],hasMore:false,total:0,windowDays:14}}));
  await page.route('**/api/v1/admin/attendance/reports?*',r=>r.fulfill({json:{students:[],hasMore:false}}));
  await page.route('**/api/v1/admin/users',r=>r.fulfill({json:{users:[]}}));
  await page.route('**/api/v1/admin/security-logs?*',r=>r.fulfill({json:{logs:[]}}));
  await page.route('**/api/v1/admin/kiosks',r=>r.fulfill({json:{devices:[]}}));
  await page.route('**/api/v1/admin/kiosks/audit?*',r=>r.fulfill({json:{logs:[]}}));
  await page.route('**/api/v1/admin/enrollment/sessions',r=>r.fulfill({json:{sessions:[],pending:[],activity:[]}}));
  const preview=process.env.STARK_PREVIEW_DIR;
  async function show(view:string,copy:string,filename:string){
    await page.goto('/admin/?view='+view);
    const text=page.getByText(copy,{exact:true});
    await expect(text).toBeVisible();
    await expect(text).toHaveCSS('padding-left','16px');
    await expect(text).toHaveCSS('padding-right','16px');
    if(preview)await page.screenshot({path:preview+'/'+filename+'.png'});
  }
  await show('reports','No students to show for these dates','empty-hours');
  await show('reviews','No missed checkouts to review','empty-pending');
  await expect(page.getByRole('region',{name:'Kiosk scans not recorded'})).toHaveCount(0);
  await page.getByRole('button',{name:'Review actions menu',exact:true}).click();
  await page.getByRole('menuitem',{name:'History',exact:true}).click();
  await expect(page.getByText('No reviews yet',{exact:true})).toBeVisible();
  if(preview)await page.screenshot({path:preview+'/empty-review-audit.png'});
  await show('admins','No users yet','empty-users');
  await page.getByRole('button',{name:'User actions menu',exact:true}).click();
  await page.getByRole('menuitem',{name:'History',exact:true}).click();
  await expect(page.getByText('No user history yet',{exact:true})).toBeVisible();
  if(preview)await page.screenshot({path:preview+'/empty-account-audit.png'});
  await show('kiosks','No kiosks yet','empty-kiosks');
  await page.getByRole('button',{name:'Kiosk actions menu',exact:true}).click();
  await page.getByRole('menuitem',{name:'History',exact:true}).click();
  await expect(page.getByText('No kiosk history yet',{exact:true})).toBeVisible();
  if(preview)await page.screenshot({path:preview+'/empty-kiosk-audit.png'});
  await show('students','No students yet','empty-students');
  await page.getByRole('radio',{name:'Enrollment',exact:true}).click();
  await expect(page.getByText('No enrollment sessions yet',{exact:true})).toBeVisible();
  await expect(page.getByRole('region',{name:'Enrollment reviews'})).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Needs review'})).toHaveCount(0);
  await expect(page.getByText('Nothing to review',{exact:true})).toHaveCount(0);
  const emptySessions=page.getByText('No enrollment sessions yet',{exact:true});
  await expect(emptySessions).toHaveCSS('padding-left','16px');
  await expect(emptySessions).toHaveCSS('padding-right','16px');
  if(preview)await page.screenshot({path:preview+'/empty-enrollment-management.png',animations:'disabled'});
  await page.goto('/enrollment/');
  await expect(page.getByRole('heading',{name:'You need an enrollment link'})).toBeVisible();
  if(preview)await page.screenshot({path:preview+'/empty-enrollment-public.png'});
});

test('failed loads never claim a roster is empty',async({page})=>{
  const user={id:'empty-state-owner',email:'owner@example.test',displayName:'Sample System',role:'SYSTEM_ADMIN'};
  await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user}}));
  await page.route('**/api/v1/admin/students/search',r=>r.fulfill({status:503,json:{error:'unavailable'}}));
  await page.route('**/api/v1/admin/users',r=>r.fulfill({status:503,json:{error:'unavailable'}}));
  await page.route('**/api/v1/admin/kiosks',r=>r.fulfill({status:503,json:{error:'unavailable'}}));
  for(const [view,error,empty,duplicate] of [
    ['students','Could not load students. Try reloading the app','No students yet','No students match your filters'],
    ['admins','Could not load users. Try reloading the app','No users yet','Could not load users'],
    ['kiosks','Could not load kiosks. Try reloading the app','No kiosks yet','Could not load kiosks'],
  ]){
    await page.goto('/admin/?view='+view);
    await expect(page.getByRole('alert').filter({hasText:error})).toBeVisible();
    await expect(page.getByText(empty,{exact:true})).toHaveCount(0);
    await expect(page.getByText(duplicate,{exact:true})).toHaveCount(0);
  }
});
