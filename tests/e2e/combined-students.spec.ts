import {expectTimestampGroups,expectSectionTitleAligned} from './shared-form-checks';
import {expect,test,type Page} from '@playwright/test';
import {rosterPage} from './roster-fixture';

const students=[
  {id:'provisional',externalId:'9900063',firstName:null,lastName:null,preferredName:null,graduationYear:null,active:true,completedMs:0,approvedMs:0,totalMs:0,pendingCount:1,meetingCount:1,sessionCount:1,lastAttendedDay:'2026-12-20'},
  {id:'avery',externalId:'0007401',firstName:'Avery',lastName:'Example',preferredName:null,graduationYear:2028,active:true,completedMs:20_400_000,approvedMs:7_200_000,totalMs:27_600_000,pendingCount:1,meetingCount:3,sessionCount:4,lastAttendedDay:'2026-12-19'},
  {id:'casey',externalId:'0007402',firstName:'Casey',lastName:'Example',preferredName:'C',graduationYear:2027,active:true,completedMs:12_600_000,approvedMs:0,totalMs:12_600_000,pendingCount:0,meetingCount:2,sessionCount:2,lastAttendedDay:'2026-12-18'},
  {id:'sage',externalId:'0007403',firstName:'Sage',lastName:'Example',preferredName:null,graduationYear:2029,active:true,completedMs:0,approvedMs:0,totalMs:0,pendingCount:0,meetingCount:0,sessionCount:0,lastAttendedDay:null},
  {id:'robin',externalId:'0007404',firstName:'Robin',lastName:'Example',preferredName:null,graduationYear:2026,active:false,completedMs:3_600_000,approvedMs:0,totalMs:3_600_000,pendingCount:0,meetingCount:1,sessionCount:1,lastAttendedDay:'2026-12-17'},
];
async function setup(page:Page){
  await page.clock.setFixedTime(new Date('2026-12-21T18:00:00Z'));
  await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user:{id:'combined-students',email:'mentor@example.test',role:'MENTOR',displayName:'Sample Mentor'}}}));
  await page.route('**/api/v1/admin/attendance/reviews/count',r=>r.fulfill({json:{count:2}}));
  await page.route('**/api/v1/admin/enrollment/sessions/open',r=>r.fulfill({json:{sessions:[],pendingReviewCount:1}}));
  await page.route('**/api/v1/admin/students/search',r=>rosterPage(r,students));
  await page.route('**/api/v1/admin/students/provisional',r=>r.fulfill({json:{student:{...students[0],updatedAt:'2026-12-21T18:00:00.000Z'}}}));
  await page.route('**/api/v1/admin/students/avery',r=>r.fulfill({json:{student:{...students[1],updatedAt:'2026-12-21T18:00:00.000Z'}}}));
  await page.route('**/api/v1/admin/attendance/reports/students/avery/history?*',r=>{
    const dates=new URL(r.request().url()).searchParams;
    expect(dates.get('from')).toBe('2026-12-01');expect(dates.get('to')).toBe('2026-12-21');
    return r.fulfill({json:{logs:[{id:'session',meetingDay:'2026-12-19',checkInAt:'2026-12-19T21:00:00Z',checkOutAt:'2026-12-19T22:30:00Z',totalMs:5400000,status:'completed'}],hasMore:false}});
  });
}
for(const width of [320,390,820,900,951,1280])test('combined student roster and hours at '+width+'px',async({page})=>{
  await page.setViewportSize({width,height:900});
  await page.emulateMedia({colorScheme:width<=900?'dark':'light',reducedMotion:'reduce'});
  await setup(page);
  await page.goto('/admin/?view=students');
  const roster=page.getByRole('region',{name:'Student roster'});
  await expect(roster.getByText('Avery Example',{exact:true})).toBeVisible();
  await expect(roster.getByText('7.67',{exact:true})).toBeVisible();
  await expect(roster.getByText('Sage Example',{exact:true})).toBeVisible();
  const incomplete=width<900?roster.getByRole('listitem',{name:'Student details missing'}):roster.getByRole('row').filter({hasText:'Details missing'});
  if(width<900)await expectSectionTitleAligned(roster.getByRole('region',{name:'Student results'}),incomplete);
  const badge=incomplete.getByText('Details missing',{exact:true});
  await expect(badge).toBeVisible();
  await expect(badge).toHaveAttribute('data-accent-color','amber');
  await expect(incomplete.getByText('ID: ••••0063',{exact:true})).toBeVisible();
  await expect(incomplete.getByText('Active',{exact:true})).toBeVisible();
  for(const group of ['1 meeting ·','1 session']){
    const unit=incomplete.getByText(group,{exact:true});
    await expect(unit).toBeVisible();
    const lineTops=await unit.evaluate(el=>{const range=document.createRange();range.selectNodeContents(el);return [...range.getClientRects()].map(rect=>rect.top);});
    expect(lineTops.length).toBeGreaterThan(0);
    expect(Math.max(...lineTops)-Math.min(...lineTops)).toBeLessThanOrEqual(1);
  }
  await expect(incomplete.getByText('9900063',{exact:true})).toHaveCount(0);
  await expect(incomplete.getByRole('button',{name:'Edit Student details missing (••••0063)',exact:true})).toBeVisible();
  await expect(roster.getByText('Robin Example',{exact:true})).toHaveCount(0);
  await expect(roster.getByLabel('From',{exact:true})).toHaveValue('2026-12-01');
  await expect(roster.getByLabel('To',{exact:true})).toHaveValue('2026-12-21');
  const history=roster.getByRole('button',{name:'Attendance history for Avery Example'});
  await expect(history).toBeVisible();
  await expect(history).toHaveAttribute('aria-haspopup','dialog');
  await expect(history).toHaveAttribute('aria-expanded','false');
  await expect(history).toHaveText('');
  await expect(roster.getByRole('button',{name:/Edit Avery Example/})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  const fields=await Promise.all([roster.getByLabel('From',{exact:true}),roster.getByLabel('To',{exact:true}),roster.getByRole('searchbox',{name:'Search students'}),roster.getByRole('combobox',{name:'Status'}),roster.getByRole('button',{name:'Hours filters'})].map(field=>field.boundingBox()));
  if(width>=820){
    expect(Math.max(...fields.map(box=>box!.y))-Math.min(...fields.map(box=>box!.y))).toBeLessThanOrEqual(1);
    for(let i=1;i<fields.length;i++)expect(fields[i]!.x).toBeGreaterThanOrEqual(fields[i-1]!.x+fields[i-1]!.width-1);
  }else{
    expect(fields[4]!.y).toBeGreaterThan(fields[3]!.y);
  }
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/combined-students-'+width+'.png',fullPage:true,animations:'disabled'});
  if(width===320||width===951){
    await history.click();
    await expect(page.getByRole('dialog',{name:'Avery Example'}).getByText('Dec 19, 2026',{exact:true})).toBeVisible();
    await expect(page.getByRole('dialog',{name:'Avery Example'}).getByText('3:00 PM',{exact:true})).toBeVisible();
    await expectTimestampGroups(page.getByRole('dialog',{name:'Avery Example'}));
    if(width===951&&process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/combined-students-history.png',animations:'disabled'});
    await page.getByRole('dialog',{name:'Avery Example'}).getByRole('button',{name:'Close'}).click();
    await expect(history).toBeFocused();
    await expect(history).toHaveAttribute('aria-expanded','false');
    await roster.getByRole('button',{name:/Edit Avery Example/}).click();
    const editor=page.getByRole('dialog',{name:'Edit student'});
    await expect(editor.getByLabel('Student ID')).toHaveValue('0007401');
    await editor.getByRole('button',{name:'Cancel',exact:true}).click();
    await incomplete.getByRole('button',{name:'Edit Student details missing (••••0063)',exact:true}).click();
    await expect(editor.getByLabel('Student ID')).toHaveValue('9900063');
    await expect(editor.getByLabel('Student ID')).toBeDisabled();
    await expect(editor.getByLabel('First name',{exact:true})).toHaveValue('');
  }
});

test('combined search, dates, status, hours bounds and sorting apply before pagination and persist per account',async({page})=>{
  await page.setViewportSize({width:1280,height:900});
  await page.clock.setFixedTime(new Date('2027-01-01T03:30:00Z')); // Still December in Central time.
  let user={id:'unified-mentor',email:'mentor@example.test',role:'MENTOR',displayName:'Sample Mentor'};
  await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user}}));
  await page.route('**/api/v1/admin/attendance/reviews/count',r=>r.fulfill({json:{count:0}}));
  const records=Array.from({length:31},(_,i)=>({...students[1],id:'s'+i,externalId:String(8800001+i),firstName:'Demo',lastName:'Student '+String(i+1).padStart(2,'0'),active:i<30,totalMs:i*3600000,completedMs:i*3600000,approvedMs:0,meetingCount:i,sessionCount:i,lastAttendedDay:i?'2026-12-19':null}));
  const requests:unknown[]=[];
  await page.route('**/api/v1/admin/students/search',r=>{requests.push(r.request().postDataJSON());return rosterPage(r,records);});
  await page.goto('/admin/?view=students');
  const roster=page.getByRole('region',{name:'Student roster'});
  const table=roster.getByRole('table',{name:'Students'});
  await expect(roster.getByLabel('From',{exact:true})).toHaveValue('2026-12-01');
  await expect(roster.getByLabel('To',{exact:true})).toHaveValue('2026-12-31');
  await expect(table.getByRole('rowheader').first()).toContainText('Demo Student 01');
  await roster.getByRole('button',{name:'Next'}).click();
  await expect(table.getByRole('rowheader').first()).toContainText('Demo Student 26');
  const hoursSort=table.getByRole('button',{name:'Sort by Hours descending'});
  await hoursSort.focus();await hoursSort.press('Enter');
  await expect(table.getByRole('rowheader').first()).toContainText('Demo Student 30');
  await expect(table.getByRole('button',{name:'Sort by Hours ascending'})).toBeFocused();
  await expect(table.getByRole('columnheader',{name:'Sort by Hours ascending'})).toHaveAttribute('aria-sort','descending');
  await expect(table.getByRole('columnheader',{name:'Scale: 0–29.00 h'})).toBeVisible();
  await roster.getByRole('button',{name:'Next'}).click();
  await expect(table.getByRole('columnheader',{name:'Scale: 0–29.00 h'})).toBeVisible();
  await roster.getByRole('searchbox',{name:'Search students'}).fill('Demo Student 30');
  await expect(table.getByRole('rowheader')).toHaveCount(1);
  await expect(table.getByRole('rowheader')).toContainText('Demo Student 30');
  await roster.getByRole('searchbox',{name:'Search students'}).clear();
  await roster.getByRole('combobox',{name:'Status'}).click();
  await page.getByRole('option',{name:'All students'}).click();
  await expect(table.getByRole('rowheader').first()).toContainText('Demo Student 31');
  await page.setViewportSize({width:390,height:850});
  await roster.getByRole('button',{name:'Hours filters'}).click();
  const dialog=page.getByRole('dialog',{name:'Filters and sorting'});
  await expect(dialog.getByRole('combobox',{name:'Sort by'})).toHaveText('Total hours: high to low');
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/combined-students-filter-menu.png',animations:'disabled'});
  await dialog.getByLabel('min',{exact:true}).fill('29');
  await dialog.getByLabel('max',{exact:true}).fill('28');
  await dialog.getByRole('button',{name:'Apply filters'}).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByLabel('max',{exact:true}).fill('30');
  await dialog.getByRole('button',{name:'Apply filters'}).click();
  await expect(dialog).toHaveCount(0);
  await expect(roster.getByRole('listitem')).toHaveCount(2);
  await expect(roster.getByRole('listitem',{name:'Demo Student 31'})).toBeVisible();
  await roster.getByLabel('From',{exact:true}).fill('2026-12-18');
  await roster.getByLabel('To',{exact:true}).fill('2026-12-17');
  await expect(roster.getByRole('alert')).toBeVisible();
  const requested=page.waitForRequest(r=>r.url().endsWith('/admin/students/search')&&r.postDataJSON()?.attendance?.to==='2026-12-19');
  await roster.getByLabel('To',{exact:true}).fill('2026-12-19');
  await requested;
  await expect(roster.getByRole('alert')).toHaveCount(0);
  await expect(roster.getByRole('button',{name:'Apply',exact:true})).toHaveCount(0);
  expect(requests.at(-1)).toMatchObject({status:'all',sort:'total-desc',page:1,attendance:{from:'2026-12-18',to:'2026-12-19',minHours:'29',maxHours:'30'}});
  await roster.getByRole('searchbox',{name:'Search students'}).fill('Demo Student 30');
  await expect(roster.getByRole('listitem')).toHaveCount(1);
  await page.reload();
  await expect(roster.getByLabel('From',{exact:true})).toHaveValue('2026-12-18');
  await expect(roster.getByRole('searchbox',{name:'Search students'})).toHaveValue('Demo Student 30');
  await expect(roster.getByRole('group',{name:'Applied Hours filters'})).toContainText('29–30 h');
  user={...user,id:'new-mentor'};
  await page.reload();
  await expect(roster.getByRole('searchbox',{name:'Search students'})).toHaveValue('');
  expect(await page.evaluate(()=>sessionStorage.getItem('stark:admin-filters:v1:unified-mentor:students.search'))).toBeNull();
});
