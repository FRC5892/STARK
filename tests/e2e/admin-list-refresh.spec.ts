import {test, expect} from '@playwright/test';
test('header Reload preserves every Admin tab and applied Hours dates',async({page})=>{
  await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user:{id:'route-fixture',role:'SYSTEM_ADMIN',email:'synthetic@example.test'}}}));
  for(const [path,json] of Object.entries({users:{users:[]},kiosks:{devices:[],activeActivationId:null},students:{students:[]},'attendance/reports?*':{students:[],hasMore:false},'attendance/reviews?*':{reviews:[],hasMore:false},'attendance/reviews/count':{count:0},'attendance/reviews/scans?*':{scans:[],hasMore:false,total:0,windowDays:14}})) {
    await page.route('**/api/v1/admin/'+path,r=>r.fulfill({json}));
  }
  await page.goto('/admin/');
  const top=page.getByRole('navigation',{name:'Admin navigation'});
  const settings=page.getByRole('navigation',{name:'Settings navigation'});
  for(const [tab,view] of [['Attendance','reports'],['Pending','reviews'],['Students','students'],['Kiosks','kiosks'],['Users','admins']]) {
    const nested=tab==='Users'||tab==='Kiosks';
    if(nested)await top.getByRole('link',{name:'Settings',exact:true}).click();
    const item=(nested?settings:top).getByRole(nested?'radio':'link',{name:tab,exact:true});
    await item.click();
    await expect(page.getByRole('button',{name:'Refresh',exact:true})).toHaveCount(0);
    await expect(page.getByText('Last updated',{exact:true})).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp('view='+view));
    if(tab==='Attendance') {
      await page.getByLabel('From',{exact:true}).fill('2026-01-01');
      await page.getByLabel('To',{exact:true}).fill('2026-01-31');
      await page.getByRole('button',{name:'Apply',exact:true}).click();
      await expect(page.getByRole('button',{name:'Apply',exact:true})).toBeDisabled();
    }
    const req=page.waitForRequest(r=>r.isNavigationRequest()&&r.resourceType()==='document');
    await page.getByRole('button',{name:'Reload app',exact:true}).click();
    expect(new URL((await req).url()).searchParams.get('view')).toBe(view);
    await expect(item).toHaveAttribute(nested?'aria-checked':'aria-current',nested?'true':'page');
    if(tab==='Attendance') {
      await expect(page.getByLabel('From',{exact:true})).toHaveValue('2026-01-01');
      await expect(page.getByLabel('To',{exact:true})).toHaveValue('2026-01-31');
    }
  }
});
