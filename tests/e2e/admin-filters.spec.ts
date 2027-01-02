import {rosterPage} from './roster-fixture';
import { expect, test, type Page } from '@playwright/test';

const account = {id:'filters-owner',email:'filters@example.test',displayName:'Filters owner',role:'SYSTEM_ADMIN'};
const prefix = 'stark:admin-filters:v1:'+account.id+':';
async function mockAdmin(page:Page, getAccount=()=>account) {
  await page.clock.setFixedTime(new Date('2026-12-20T18:00:00Z'));
  await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:getAccount()}}));
  await page.route('**/api/v1/admin/students/search',route=>route.fulfill({json:{students:[],total:0,matched:0,hasMore:false}}));
  await page.route('**/api/v1/admin/attendance/reviews**',route=>route.fulfill({json:{count:0,reviews:[],hasMore:false}}));
  await page.route('**/api/v1/admin/attendance/reports/days?*',route=>route.fulfill({json:{entries:[],hasMore:false}}));
}

test('Admin ignores invalid stored filters and works when saving filter settings is blocked',async({page})=>{
  await page.setViewportSize({width:390,height:850});
  await mockAdmin(page);
  await page.goto('/admin/?view=students');
  await page.evaluate(key=>{
    localStorage.setItem(key+'students.status',JSON.stringify('invalid'));
    localStorage.setItem(key+'students.sort','{');
    localStorage.setItem(key+'hours.range',JSON.stringify({from:'2026-12-20',to:'2026-12-01'}));
  },prefix);
  await page.reload();
  await expect(page.getByRole('combobox',{name:'Status'})).toHaveText('Active');
  await page.getByRole('button',{name:'Hours filters'}).click();
  await expect(page.getByRole('combobox',{name:'Sort by'})).toHaveText('Last name');
  await page.getByRole('button',{name:'Close filters'}).click();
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
  await expect(page.locator('[data-admin-empty=roster]')).toBeVisible();
});

for(const width of [320,390,951])test('Combined Students filters fit at '+width+'px',async({page})=>{
  await page.setViewportSize({width,height:850});
  await page.emulateMedia({colorScheme:'dark'});
  await mockAdmin(page);
  await page.goto('/admin/?view=students');
  const from=page.getByLabel('From',{exact:true});
  await expect(from).toHaveValue('2026-12-01');
  const group=page.getByRole('group',{name:'Student filters'});
  await expect(group.getByRole('searchbox',{name:'Search students'})).toBeVisible();
  await expect(group.getByRole('combobox',{name:'Status'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Hours filters'})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/student-filters-'+width+'.png'});
});

test('Students distinguishes an empty roster from an empty search or status filter',async({page})=>{
  await mockAdmin(page);
  let records:unknown[]=[];
  await page.route('**/api/v1/admin/students/search',route=>rosterPage(route,records));
  await page.goto('/admin/?view=students');
  await expect(page.locator('[data-admin-empty=roster]')).toBeVisible();
  records=[{id:'sample',externalId:'0000001',firstName:'Sample',lastName:'Student',preferredName:null,
    graduationYear:2028,active:true,updatedAt:'2026-12-20T18:00:00Z'}];
  await page.reload();
  await expect(page.getByText('Sample Student',{exact:true})).toBeVisible();
  await page.getByRole('searchbox',{name:'Search students'}).fill('Nobody');
  await expect(page.locator('[data-admin-empty=search]')).toBeVisible();
  await page.getByRole('searchbox',{name:'Search students'}).clear();
  await page.getByRole('combobox',{name:'Status',exact:true}).click();
  await page.getByRole('option',{name:'Inactive',exact:true}).click();
  await expect(page.locator('[data-admin-empty=inactive]')).toBeVisible();
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/students-empty-filter.png'});
});

test('logout removes saved student searches but preserves non-sensitive preferences',async({page})=>{
  await mockAdmin(page);
  await page.route('**/api/v1/auth/logout',route=>route.fulfill({status:204}));
  await page.goto('/admin/?view=students');
  const search=page.getByRole('searchbox',{name:'Search students'});
  await search.fill('Synthetic name');
  await page.getByRole('combobox',{name:'Status'}).click();
  await page.getByRole('option',{name:'Inactive',exact:true}).click();
  await page.evaluate(key=>{
    localStorage.setItem(key+'hours.range',JSON.stringify({from:'2026-11-01',to:'2026-11-30'}));
    sessionStorage.setItem(key+'hours.search',JSON.stringify('Synthetic name'));
    localStorage.setItem(key+'hours.sort',JSON.stringify('total-asc'));
  },prefix);
  await page.getByRole('button',{name:'Sign out',exact:true}).click();
  await expect(page.getByRole('button',{name:'Sign in with Google'})).toBeVisible();
  expect(await page.evaluate(key=>sessionStorage.getItem(key+'students.search'),prefix)).toBeNull();
  expect(await page.evaluate(key=>sessionStorage.getItem(key+'hours.search'),prefix)).toBeNull();
  expect(await page.evaluate(key=>localStorage.getItem(key+'hours.sort'),prefix)).toBe('"total-asc"');
  expect(await page.evaluate(key=>localStorage.getItem(key+'students.status'),prefix)).toBe('"inactive"');
  expect(await page.evaluate(key=>JSON.parse(localStorage.getItem(key+'hours.range')!),prefix)).toEqual({from:'2026-11-01',to:'2026-11-30'});
});
