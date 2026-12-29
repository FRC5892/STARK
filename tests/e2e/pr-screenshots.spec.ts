import { expect,test,type Page } from '@playwright/test';

// Temporary review aid for PR 203: saves each changed screen when
// STARK_SCREENSHOTS_DIR is set (CI uploads them). Synthetic fixtures only.
// Remove this file and its CI step once the screens are approved.
const dir=process.env.STARK_SCREENSHOTS_DIR;
test.skip(!dir,'Set STARK_SCREENSHOTS_DIR to save PR review screenshots');

const sizes=[['phone',390,844],['wide',1280,900]] as const;
const kioskSizes=[['phone',390,844],['pi-monitor',1024,600]] as const;
const status={status:'active',barcodePilot:true,device:{id:'3857e21b-97ba-4aca-b522-f10724aec698',label:'Main check-in kiosk',activation:{id:'6a85d6e6-fa98-4c08-ad5b-c40fb456fce6'}}};
const shot=(page:Page,name:string)=>page.screenshot({path:`${dir}/${name}.png`,animations:'disabled'});

for(const [size,width,height] of kioskSizes){
  test(`kiosk flagged scan at ${size}`,async({page})=>{
    await page.setViewportSize({width,height});
    await page.route('**/api/v1/kiosk/status',route=>route.fulfill({json:status}));
    await page.route('**/api/v1/kiosk/attendance/barcode',route=>route.fulfill({json:{outcome:'review_required'}}));
    await page.goto('/kiosk/');
    await expect(page.locator('.barcode-pilot')).toHaveAttribute('data-scan-ready','true');
    await page.keyboard.type('STARK:00000000001234');
    await page.keyboard.press('Enter');
    await expect(page.getByText('Scan not recorded · Scan again',{exact:true})).toBeVisible();
    await shot(page,`kiosk-flagged-scan-${size}`);
  });

  test(`kiosk refused scan at ${size}`,async({page})=>{
    await page.setViewportSize({width,height});
    await page.route('**/api/v1/kiosk/status',route=>route.fulfill({json:status}));
    await page.route('**/api/v1/kiosk/attendance/barcode',route=>route.abort());
    await page.goto('/kiosk/');
    await expect(page.locator('.barcode-pilot')).toHaveAttribute('data-scan-ready','true');
    await page.keyboard.type('STARK:00000000001234');
    await page.keyboard.press('Enter');
    await expect(page.getByText('Scan not confirmed · Retry saved scan when connected')).toBeVisible();
    await page.keyboard.type('STARK:00000000001235');
    await page.keyboard.press('Enter');
    await expect(page.getByText('Scan not recorded · Scan again in a moment',{exact:true})).toBeVisible();
    await shot(page,`kiosk-refused-scan-${size}`);
  });
}

const mentor={id:'shot-mentor',email:'mentor@example.test',displayName:'Sample Mentor',role:'MENTOR'};
const pending=[{id:'a',studentId:'sage',studentName:'Sage Example',meetingDay:'2026-12-18',checkInAt:'2026-12-18T23:44:00.000Z',earlier:[],decision:null}];
const scans=[
  {id:'s1',studentName:'Avery Example',kiosk:'Main check-in kiosk',reason:'scan_time',capturedAt:'2026-12-18T23:50:00.000Z',receivedAt:'2026-12-18T23:52:10.000Z',attendedThatDay:false},
  {id:'s2',studentName:'Robin Example',kiosk:'Main check-in kiosk',reason:'activation_closed',capturedAt:'2026-12-18T23:46:00.000Z',receivedAt:'2026-12-18T23:47:00.000Z',attendedThatDay:true},
  {id:'s3',studentName:'ID 00000000001299',kiosk:'Backup phone kiosk',reason:'state_changed',capturedAt:'2026-12-18T22:10:00.000Z',receivedAt:'2026-12-18T22:11:30.000Z',attendedThatDay:true},
  {id:'s4',studentName:'Jamie Example',kiosk:'Main check-in kiosk',reason:'meeting_day_changed',capturedAt:'2026-12-18T05:59:50.000Z',receivedAt:'2026-12-18T06:00:20.000Z',attendedThatDay:false},
];
for(const [size,width,height] of sizes){
  test(`Pending kiosk scans not recorded at ${size}`,async({page})=>{
    await page.setViewportSize({width,height});
    await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:mentor}}));
    await page.route('**/api/v1/admin/students/search',route=>route.fulfill({json:{students:[],total:0,matched:0,hasMore:false}}));
    await page.route('**/api/v1/admin/attendance/reviews/count',route=>route.fulfill({json:{count:1}}));
    await page.route('**/api/v1/admin/attendance/reviews?*',route=>route.fulfill({json:{reviews:pending,hasMore:false}}));
    await page.route('**/api/v1/admin/attendance/reviews/scans?*',route=>route.fulfill({json:{scans,hasMore:false,total:scans.length,windowDays:14}}));
    await page.goto('/admin/?view=reviews');
    const section=page.getByRole('region',{name:'Kiosk scans not recorded'});
    await expect(section.getByRole('heading',{name:'Kiosk scans not recorded · 4'})).toBeVisible();
    await page.screenshot({path:`${dir}/admin-pending-scans-not-recorded-${size}.png`,fullPage:true,animations:'disabled'});
  });

  test(`roster import leading-zero conflict at ${size}`,async({page})=>{
    await page.setViewportSize({width,height});
    await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:{...mentor,id:'shot-admin',email:'admin@example.test',displayName:'Sample Admin',role:'SYSTEM_ADMIN'}}}));
    await page.route('**/api/v1/admin/students/search',route=>route.fulfill({json:{students:[],total:0,matched:0,hasMore:false}}));
    await page.route('**/api/v1/admin/attendance/reviews/count',route=>route.fulfill({json:{count:0}}));
    await page.route('**/api/v1/admin/sync/configuration',route=>route.fulfill({json:{draft:null,publicationAvailable:false,serviceAccountEmail:null,sample:null}}));
    await page.route('**/api/v1/admin/sync/history?*',route=>route.fulfill({json:{logs:[],hasMore:false}}));
    await page.route('**/api/v1/admin/students/import/preview',route=>route.fulfill({json:{revision:'a'.repeat(64),rows:[
      {row:1,externalId:'1234',firstName:'Taylor',lastName:'Sample',preferredName:null,graduationYear:2028,active:true,action:'conflict',
        detail:'Matches existing student ID 001234 except for leading zeros. A spreadsheet app may have removed them. Fix the ID in the file, or add the student on the roster if this is a different student'},
      {row:2,externalId:'001240',firstName:'Casey',lastName:'Sample',preferredName:null,graduationYear:2029,active:true,action:'add',detail:'Add new student'},
      {row:3,externalId:'001235',firstName:'Avery',lastName:'Sample',preferredName:null,graduationYear:2027,active:true,action:'unchanged',detail:'Matches existing student'},
    ]}}));
    await page.goto('/admin/?view=sync');
    await page.getByRole('region',{name:'Student roster CSV'}).getByRole('button',{name:'Import CSV'}).click();
    const dialog=page.getByRole('dialog',{name:'Import student roster'});
    await dialog.locator('input[type=file]').setInputFiles({name:'roster-saved-in-excel.csv',mimeType:'text/csv',
      buffer:Buffer.from('Student ID,First name,Last name,Graduation year\r\n1234,Taylor,Sample,2028\r\n001240,Casey,Sample,2029\r\n001235,Avery,Sample,2027\r\n')});
    await expect(dialog.getByText(/Matches existing student ID 001234 except for leading zeros/)).toBeVisible();
    await shot(page,`admin-roster-import-leading-zero-conflict-${size}`);
  });
}
