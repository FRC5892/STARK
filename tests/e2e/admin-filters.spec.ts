import { expect, test, type Page } from '@playwright/test';

const account = {id:'filters-owner',email:'filters@example.test',displayName:'Filters owner',role:'SYSTEM_ADMIN'};
const prefix = 'stark:admin-filters:v1:'+account.id+':';
async function mockAdmin(page:Page, getAccount=()=>account) {
  await page.clock.setFixedTime(new Date('2026-12-20T18:00:00Z'));
  await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:getAccount()}}));
  await page.route('**/api/v1/admin/students',route=>route.fulfill({json:{students:[]}}));
  await page.route('**/api/v1/admin/attendance/reviews**',route=>route.fulfill({json:{count:0,reviews:[],hasMore:false}}));
  await page.route('**/api/v1/admin/attendance/reports?*',route=>route.fulfill({json:{students:[],hasMore:false}}));
}

test('Admin restores the last applied filters per screen and per account',async({page})=>{
  let signedIn=account;
  await mockAdmin(page,()=>signedIn);
  await page.goto('/admin/?view=students');
  const search=page.getByRole('searchbox',{name:'Search students'});
  const status=page.getByRole('combobox',{name:'Status'});
  const sort=page.getByRole('combobox',{name:'Sort by'});
  const nav=page.getByRole('navigation',{name:'Admin navigation'});
  const from=page.getByLabel('From',{exact:true});
  const to=page.getByLabel('To',{exact:true});
  await search.fill('Synthetic');
  await status.click();
  await page.getByRole('option',{name:'Inactive',exact:true}).click();
  await sort.click();
  await page.getByRole('option',{name:'Graduation year',exact:true}).click();

  await nav.getByRole('link',{name:'Hours',exact:true}).click();
  await from.fill('2026-11-01');
  await to.fill('2026-11-30');
  const applied=page.waitForRequest(req=>new URL(req.url()).pathname.endsWith('/attendance/reports')&&new URL(req.url()).searchParams.get('to')==='2026-11-30');
  await page.getByRole('button',{name:'Apply',exact:true}).click();
  await applied;
  await from.fill('2026-11-03');
  await expect(page.getByText(/^Showing /)).toBeVisible();
  await nav.getByRole('link',{name:'Students',exact:true}).click();
  await expect(search).toHaveValue('Synthetic');
  await expect(status).toHaveText('Inactive');
  await expect(sort).toHaveText('Graduation year');

  await page.reload();
  await expect(search).toHaveValue('Synthetic');
  await expect(status).toHaveText('Inactive');
  await expect(sort).toHaveText('Graduation year');
  await nav.getByRole('link',{name:'Hours',exact:true}).click();
  await expect(from).toHaveValue('2026-11-01');
  await expect(to).toHaveValue('2026-11-30');
  await expect(page.getByRole('button',{name:'Apply',exact:true})).toBeDisabled();

  signedIn={...account,id:'filters-other'};
  await page.reload();
  await expect(from).toHaveValue('2026-12-01');
  await expect(to).toHaveValue('2026-12-20');
  await nav.getByRole('link',{name:'Students',exact:true}).click();
  await expect(search).toHaveValue('');
  await expect(status).toHaveText('Active');
  await expect(sort).toHaveText('Last name');
});

test('Admin ignores invalid stored filters and works when saving filter settings is blocked',async({page})=>{
  await mockAdmin(page);
  await page.goto('/admin/?view=students');
  await page.evaluate(key=>{
    localStorage.setItem(key+'students.status',JSON.stringify('invalid'));
    localStorage.setItem(key+'students.sort','{');
    localStorage.setItem(key+'hours.range',JSON.stringify({from:'2026-12-20',to:'2026-12-01'}));
  },prefix);
  await page.reload();
  await expect(page.getByRole('combobox',{name:'Status'})).toHaveText('Active');
  await expect(page.getByRole('combobox',{name:'Sort by'})).toHaveText('Last name');
  await page.getByRole('link',{name:'Hours',exact:true}).click();
  await expect(page.getByLabel('From',{exact:true})).toHaveValue('2026-12-01');

  await page.addInitScript(()=>{
    const get=Storage.prototype.getItem;
    const set=Storage.prototype.setItem;
    Storage.prototype.getItem=function(key){
      if(key.startsWith('stark:admin-filters:'))throw new DOMException('Blocked','SecurityError');
      return get.call(this,key);
    };
    Storage.prototype.setItem=function(key,value){
      if(key.startsWith('stark:admin-filters:'))throw new DOMException('Blocked','QuotaExceededError');
      return set.call(this,key,value);
    };
  });
  await page.goto('/admin/?view=students');
  const search=page.getByRole('searchbox',{name:'Search students'});
  await search.fill('Synthetic');
  await expect(search).toHaveValue('Synthetic');
  await expect(page.getByText('No matching students',{exact:true})).toBeVisible();
});
