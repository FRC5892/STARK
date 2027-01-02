import {expect,test} from '@playwright/test';
import {rosterPage} from './roster-fixture';

test('desktop sort headers order the entire report, reset paging and persist on mobile',async({page})=>{
  await page.setViewportSize({width:1280,height:850});
  const user={id:'sort-admin',displayName:'Sort Admin',email:'sort@example.test',role:'MENTOR'};
  const records=Array.from({length:30},(_,i)=>({id:'demo'+i,studentName:'Demo Student '+String(i+1).padStart(2,'0'),completedMs:i*3600000,approvedMs:0,pendingCount:0,totalMs:i*3600000,meetingCount:i,sessionCount:i,lastAttendedDay:'2027-01-01'}));
  await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user}}));
  await page.route('**/api/v1/admin/attendance/reviews/count',r=>r.fulfill({json:{count:0}}));
  await page.route('**/api/v1/admin/attendance/reports?*',r=>{
    const params=new URL(r.request().url()).searchParams;
    const page=Number(params.get('page'));
    const sorted=params.get('sort')==='total-desc'?[...records].reverse():records;
    return r.fulfill({json:{students:sorted.slice((page-1)*25,page*25),hasMore:page===1,maxTotalMs:records.at(-1)!.totalMs}});
  });
  await page.goto('/admin/?view=reports');
  const table=page.getByRole('table',{name:'Attendance totals by student'});
  await expect(table.getByRole('rowheader').first()).toHaveText('Demo Student 01');
  await page.getByRole('button',{name:'Next'}).click();
  await expect(table.getByRole('rowheader').first()).toHaveText('Demo Student 26');
  const sortRequest=page.waitForRequest(r=>{const p=new URL(r.url()).searchParams;return p.get('sort')==='total-desc'&&p.get('page')==='1';});
  await table.getByRole('button',{name:'Sort by Total descending',exact:true}).press('Enter');
  await sortRequest;
  await expect(table.getByRole('rowheader').first()).toHaveText('Demo Student 30');
  const next=table.getByRole('button',{name:'Sort by Total ascending',exact:true});
  await expect(next).toBeFocused();
  await expect(table.getByRole('columnheader',{name:/Sort by Total ascending/})).toHaveAttribute('aria-sort','descending');
  await next.press('Enter');
  await expect(table.getByRole('rowheader').first()).toHaveText('Demo Student 01');
  await expect(table.getByRole('columnheader',{name:/Sort by Total descending/})).toHaveAttribute('aria-sort','ascending');
  await page.setViewportSize({width:390,height:850});
  await page.getByRole('button',{name:'Hours filters'}).click();
  await expect(page.getByRole('combobox',{name:'Sort by'})).toHaveText('Total hours: low to high');
});

test('roster headers toggle globally sorted results without duplicating desktop controls',async({page})=>{
  await page.setViewportSize({width:1280,height:850});
  await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user:{id:'roster-sort',displayName:'Sample Mentor',email:'mentor@example.test',role:'MENTOR'}}}));
  await page.route('**/api/v1/admin/attendance/reviews/count',r=>r.fulfill({json:{count:0}}));
  await page.route('**/api/v1/admin/enrollment/sessions/open',r=>r.fulfill({json:{sessions:[],pendingReviewCount:0}}));
  const records=Array.from({length:30},(_,i)=>({id:'student'+i,externalId:String(9900001+i),firstName:'Demo',lastName:'Student '+String(i+1).padStart(2,'0'),preferredName:null,graduationYear:2028,active:true}));
  await page.route('**/api/v1/admin/students/search',r=>rosterPage(r,records));
  await page.goto('/admin/?view=students');
  const table=page.getByRole('table',{name:'Students'});
  await expect(table.getByRole('rowheader').first()).toHaveText('Demo Student 01');
  await expect(page.getByRole('combobox',{name:'Sort by'})).toHaveCount(0);
  await page.getByRole('button',{name:'Next'}).click();
  await expect(table.getByRole('rowheader').first()).toHaveText('Demo Student 26');
  await table.getByRole('button',{name:'Sort by Student descending',exact:true}).click();
  await expect(table.getByRole('rowheader').first()).toHaveText('Demo Student 30');
  await expect(table.getByRole('columnheader',{name:'Sort by Student ascending',exact:true})).toHaveAttribute('aria-sort','descending');
  await page.reload();
  await expect(table.getByRole('rowheader').first()).toHaveText('Demo Student 30');
  await page.setViewportSize({width:390,height:850});
  await expect(page.getByRole('combobox',{name:'Sort by'})).toHaveText('Last name: Z to A');
});
