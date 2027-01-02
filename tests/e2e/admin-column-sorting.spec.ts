import {expect,test} from '@playwright/test';
import {rosterPage} from './roster-fixture';

test('roster headers toggle globally sorted results without duplicating desktop controls',async({page})=>{
  await page.setViewportSize({width:1280,height:850});
  await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user:{id:'roster-sort',displayName:'Sample Mentor',email:'mentor@example.test',role:'MENTOR'}}}));
  await page.route('**/api/v1/admin/attendance/reviews/count',r=>r.fulfill({json:{count:0}}));
  await page.route('**/api/v1/admin/enrollment/sessions/open',r=>r.fulfill({json:{sessions:[],pendingReviewCount:0}}));
  const records=Array.from({length:30},(_,i)=>({id:'student'+i,externalId:String(9900001+i),firstName:'Demo',lastName:'Student '+String(i+1).padStart(2,'0'),preferredName:null,graduationYear:2028,active:true}));
  await page.route('**/api/v1/admin/students/search',r=>rosterPage(r,records));
  await page.goto('/admin/?view=students');
  const table=page.getByRole('table',{name:'Students'});
  await expect(table.getByRole('rowheader').first()).toContainText('Demo Student 01');
  await expect(page.getByRole('combobox',{name:'Sort by'})).toHaveCount(0);
  await page.getByRole('button',{name:'Next'}).click();
  await expect(table.getByRole('rowheader').first()).toContainText('Demo Student 26');
  await table.getByRole('button',{name:'Sort by Student descending',exact:true}).click();
  await expect(table.getByRole('rowheader').first()).toContainText('Demo Student 30');
  await expect(table.getByRole('columnheader',{name:'Sort by Student ascending',exact:true})).toHaveAttribute('aria-sort','descending');
  await page.reload();
  await expect(table.getByRole('rowheader').first()).toContainText('Demo Student 30');
  await page.setViewportSize({width:390,height:850});
  await page.getByRole('button',{name:'Hours filters'}).click();
  await expect(page.getByRole('combobox',{name:'Sort by'})).toHaveText('Last name: Z to A');
});
