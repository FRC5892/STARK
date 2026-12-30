import {expect,test,type Locator} from '@playwright/test';
import {expectStandardFields,expectLargeActions,expectEvenControlRows,expectHistoryHeader} from './shared-form-checks';

async function expectConnectionActionLayout(dialog:Locator,wide:boolean){
  const field=dialog.getByLabel('Spreadsheet link').locator('..');
  const season=dialog.getByLabel('Season name').locator('..');
  const action=dialog.getByRole('button',{name:'Test connection',exact:true});
  await expect.poll(async()=>{
    const [input,button,seasonField]=await Promise.all([field.boundingBox(),action.boundingBox(),season.boundingBox()]);
    if(!input||!button||!seasonField||Math.abs(input.height-button.height)>1)return false;
    if(wide)return input.width>=80&&Math.abs(input.y-button.y)<=1&&button.x>=input.x+input.width;
    return Math.abs(input.width-seasonField.width)<=1&&Math.abs(input.x+input.width-button.x-button.width)<=1&&
      Math.abs(button.y-input.y-input.height-8)<=1&&Math.abs(seasonField.y-button.y-button.height-48)<=1;
  }).toBe(true);
}

test('System Admin Sync saves a disabled draft and keeps bulk transfer UI out of mentor view',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await page.clock.setFixedTime(new Date('2026-12-27T18:00:00Z'));
  const owner={id:'sync-owner',email:'owner@example.test',displayName:'Synthetic Admin',role:'SYSTEM_ADMIN'};
  let role='SYSTEM_ADMIN',reads=0,writes=0,checks=0,sampleRuns=0;
  let finishFirstCheck!:()=>void;
  const firstCheckGate=new Promise<void>(resolve=>{finishFirstCheck=resolve;});
  type Draft={workbookUrl:string;seasonLabel:string;from:string;to:string;revision:number};
  let saved:Draft|null=null;
  let sample:{rosterTitle:string;dailyTitle:string;state:string;lastSuccessfulAt:string|null;error:string|null}={
    rosterTitle:'Read only - Sample roster',dailyTitle:'Read only - Sample daily hours',state:'idle',lastSuccessfulAt:null,error:null};
  let serviceAccountEmail:string|null='stark-sync@fixture.iam.gserviceaccount.com';
  await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user:{...owner,role}}}));
  await page.route('**/api/v1/admin/students/search',r=>r.fulfill({json:{students:[],total:0,matched:0,hasMore:false}}));
  await page.route('**/api/v1/admin/attendance/reviews/count',r=>r.fulfill({json:{count:0}}));
  await page.route('**/api/v1/admin/attendance/reports?*',r=>r.fulfill({json:{students:[],hasMore:false}}));
  await page.route('**/api/v1/admin/sync/configuration',r=>{
    if(r.request().method()==='PUT'){
      writes++;
      const body=r.request().postDataJSON();
      expect(body).toEqual({workbookUrl:'https://docs.google.com/spreadsheets/d/synthetic_test_workbook/edit?usp=test',seasonLabel:'2027',from:'2027-01-01',to:'2027-06-30',expectedRevision:null});
      saved={workbookUrl:'https://docs.google.com/spreadsheets/d/synthetic_test_workbook/edit',seasonLabel:body.seasonLabel,from:body.from,to:body.to,revision:1};
    }else reads++;
    return r.fulfill({json:{draft:saved,publicationAvailable:false,serviceAccountEmail,sample:saved?sample:null}});
  });
  await page.route('**/api/v1/admin/sync/test-connection',async r=>{
    expect(r.request().method()).toBe('POST');
    expect(r.request().postDataJSON()).toEqual({workbookUrl:'https://docs.google.com/spreadsheets/d/synthetic_test_workbook/edit?usp=test',expectedRevision:null,testWrite:true});
    expect(saved).toBeNull();
    expect(writes).toBe(0);
    const first=++checks===1;
    if(first)await firstCheckGate;
    return r.fulfill({json:{result:first?'write_access_denied':'write_access_verified',revision:null}});
  });
  await page.route('**/api/v1/admin/sync/sample-sync',r=>{
    expect(r.request().method()).toBe('POST');expect(r.request().postDataJSON()).toEqual({expectedRevision:1,confirmSample:true,checkOnly:sampleRuns===1});
    sampleRuns++;
    sample={...sample,state:sampleRuns===1?'unconfirmed':'succeeded',lastSuccessfulAt:sampleRuns===1?null:'2026-12-27T18:00:00Z',error:sampleRuns===1?'write_unconfirmed_editors':null};
    return r.fulfill({json:{result:sampleRuns===1?'write_unconfirmed_editors':'published',revision:1,sample}});
  });
  await page.route('**/api/v1/admin/sync/history?*',r=>r.fulfill({json:{logs:saved?[{id:'entry',actor:'Synthetic Admin',action:'SHEETS_DRAFT_SAVED',rowCount:null,from:saved.from,to:saved.to,occurredAt:'2026-12-27T18:00:00Z'}]:[],hasMore:false}}));
  await page.goto('/admin/?view=sync');
  await expect(page.getByRole('radio',{name:'Sync',exact:true})).toBeChecked();
  await expect(page.getByText('Not connected',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Test connection',exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Sync',exact:true})).toBeDisabled();
  await expect(page.getByRole('region',{name:'Student roster CSV'}).getByRole('button',{name:'Import CSV'})).toBeVisible();
  const configure=page.getByRole('button',{name:'Edit',exact:true});
  await expect(configure).toBeEnabled();
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Sync empty phone.png',fullPage:true,animations:'disabled'});
  await configure.click();
  const dialog=page.getByRole('dialog',{name:'Google Sheets setup'});
  const testConnection=dialog.getByRole('button',{name:'Test connection',exact:true});
  await expect(testConnection).toBeDisabled();
  await expect(dialog.getByText('stark-sync@fixture.iam.gserviceaccount.com',{exact:true})).toBeVisible();
  await expect(dialog.getByText(/add STARK as Editor/)).toBeVisible();
  await expect(dialog.getByText(/school-approved Google Sheet/)).toBeVisible();
  await page.context().grantPermissions(['clipboard-read','clipboard-write']);
  await dialog.getByRole('button',{name:'Copy email'}).click();
  await expect(dialog.getByRole('status')).toHaveText('Email copied');
  expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe('stark-sync@fixture.iam.gserviceaccount.com');
  await expectStandardFields(dialog,4);
  await expectLargeActions(dialog);
  await expectConnectionActionLayout(dialog,false);
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Sync setup instructions phone.png',animations:'disabled'});
  await dialog.getByLabel('Spreadsheet link').fill('https://example.test/not-a-spreadsheet');
  await expect(testConnection).toBeDisabled();
  const entered='https://docs.google.com/spreadsheets/d/synthetic_test_workbook/edit?usp=test';
  await dialog.getByLabel('Spreadsheet link').fill(entered);
  await expect(testConnection).toBeEnabled();
  await testConnection.click();
  const confirm=page.getByRole('dialog',{name:'Test Google Sheets connection'});
  await expect(confirm.getByText(/temporary hidden tab/)).toBeVisible();
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Sync write confirmation.png',animations:'disabled'});
  await confirm.getByRole('button',{name:'Cancel',exact:true}).click();
  expect(checks).toBe(0);
  await expect(testConnection).toBeFocused();
  await testConnection.click();
  await confirm.getByRole('button',{name:'Test connection',exact:true}).click();
  try{
    await expect(dialog.getByRole('button',{name:'Testing…',exact:true})).toBeDisabled();
    await expect(dialog.getByLabel('Spreadsheet link')).toBeDisabled();
    await expect(dialog.getByRole('button',{name:'Cancel',exact:true})).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
  }finally{finishFirstCheck();}
  await expect(dialog.getByRole('status').filter({hasText:'as Editor'})).toBeVisible();
  await testConnection.click();
  await confirm.getByRole('button',{name:'Test connection',exact:true}).click();
  const verified=dialog.getByRole('status').filter({hasText:'Read and write access confirmed'});
  await expect(verified).toBeVisible();
  expect(writes).toBe(0);
  expect(saved).toBeNull();
  await dialog.getByLabel('Spreadsheet link').fill('https://docs.google.com/spreadsheets/d/different_workbook/edit');
  await expect(verified).toHaveCount(0);
  await dialog.getByLabel('Spreadsheet link').fill(entered);
  await expect(verified).toBeVisible();
  await dialog.getByLabel('Season name').fill('2027');
  await dialog.getByLabel('Season start').fill('2027-01-01');
  await dialog.getByLabel('Season end').fill('2026-12-31');
  await dialog.getByRole('button',{name:'Save',exact:true}).click();
  await expect(dialog.getByRole('alert')).toHaveText('Enter a valid season date range');
  expect(writes).toBe(0);
  await dialog.getByLabel('Season end').fill('2027-06-30');
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  if(process.env.STARK_PREVIEW_DIR){
    await page.setViewportSize({width:390,height:1024});
    await verified.scrollIntoViewIfNeeded();
    await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Sync connection result phone.png',animations:'disabled'});
    await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Sync configuration phone.png',animations:'disabled'});
    await page.setViewportSize({width:390,height:844});
  }
  await dialog.getByRole('button',{name:'Save',exact:true}).click();
  await expect(dialog).toHaveCount(0);
  await expect(configure).toBeFocused();
  await expect(page.getByText('2027',{exact:true})).toBeVisible();
  expect(writes).toBe(1);
  await expect(page.getByRole('button',{name:'Test connection',exact:true})).toHaveCount(0);
  await expect(page.getByText('Read and write access verified',{exact:true})).toBeVisible();
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Sync access verified phone.png',fullPage:true,animations:'disabled'});
  const sync=page.getByRole('button',{name:'Sync',exact:true});
  await expect(sync).toBeEnabled();
  await expect(page.getByText('Sample data only. Real student sync is off.')).toBeVisible();
  await sync.click();
  const publish=page.getByRole('dialog',{name:'Sync sample data'});
  await expect(publish.getByText(/Sample sync is manual/)).toContainText('Daily sync requires activation');
  await expect(publish.getByRole('list').getByRole('listitem')).toHaveText(['Read only - Sample roster','Read only - Sample daily hours','Read only - Sample seasons','Sample Hours report']);
  await expect(publish.getByText(/No real student data/)).toBeVisible();
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Sync sample confirmation phone.png',animations:'disabled'});
  await publish.getByRole('button',{name:'Cancel'}).click();expect(sampleRuns).toBe(0);
  await sync.click();await publish.getByRole('button',{name:'Sync',exact:true}).click();
  await expect(page.getByRole('status').filter({hasText:'Unexpected people can edit the sample tabs'})).toBeVisible();
  await expect(configure).toBeDisabled();
  await sync.click();
  const recheck=page.getByRole('dialog',{name:'Check sample sync'});
  await expect(recheck.getByText(/No cells will be written/)).toBeVisible();
  await expect(recheck.getByRole('list')).toHaveCount(0);
  await recheck.getByRole('button',{name:'Sync',exact:true}).click();
  await expect(page.getByRole('status').filter({hasText:'Sample data synced'})).toBeVisible();
  expect(sampleRuns).toBe(2);
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Sync sample success phone.png',fullPage:true,animations:'disabled'});
  expect(checks).toBe(2);
  await page.reload();
  await expect(page.getByRole('radio',{name:'Sync',exact:true})).toBeChecked();
  await expect(page.getByText('2027',{exact:true})).toBeVisible();
  await expect(sync).toBeEnabled();
  await expect(page.getByText('Sample data synced')).toBeVisible();
  for(const width of [320,951]){
    await page.setViewportSize({width,height:844});
    if(width===951)await page.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
    await expect(page.getByRole('button',{name:'Edit',exact:true})).toBeVisible();
    await expect(sync).toBeEnabled();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Sync configured '+width+'.png',fullPage:true,animations:'disabled'});
    await page.getByRole('button',{name:'Edit',exact:true}).click();
    await expect(dialog.getByRole('region',{name:'Spreadsheet setup instructions'})).toBeVisible();
    expect(await dialog.evaluate(el=>el.scrollWidth)).toBeLessThanOrEqual(await dialog.evaluate(el=>el.clientWidth));
    await expect(testConnection).toBeEnabled();
    await expectConnectionActionLayout(dialog,width>=768);
    if(width>=768)await expectEvenControlRows(dialog,4);
    if(process.env.STARK_PREVIEW_DIR){
      if(width===320)await page.setViewportSize({width,height:1024});
      await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Sync setup instructions '+width+'.png',animations:'disabled'});
      if(width===320)await page.setViewportSize({width,height:844});
    }
    await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  }
  await page.getByRole('button',{name:'Sync actions menu'}).click();
  await page.getByRole('menuitem',{name:'History'}).click();
  const history=page.getByRole('dialog',{name:'Transfer history'});
  await expect(history.getByText('Google Sheets settings saved')).toBeVisible();
  await expectHistoryHeader(history,'Transfer history');
  await history.getByRole('button',{name:'Close',exact:true}).click();
  await expect(page.getByRole('button',{name:'Sync actions menu'})).toBeFocused();
  serviceAccountEmail=null;
  await page.reload();
  await expect(sync).toBeDisabled();
  await page.getByRole('button',{name:'Edit',exact:true}).click();
  await expect(dialog.getByText(/Google connection is not set up/)).toBeVisible();
  await expect(dialog.getByRole('link',{name:'setup guide'})).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Copy email'})).toHaveCount(0);
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  const previousReads=reads;
  role='MENTOR';
  await page.reload();
  await expect(page.getByRole('link',{name:'Settings',exact:true})).toHaveCount(0);
  await expect(page.getByRole('region',{name:'Sync management'})).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Students',exact:true})).toBeVisible();
  expect(reads).toBe(previousReads);
  await page.getByRole('button',{name:'Student roster operations'}).click();
  await expect(page.getByRole('menuitem')).toHaveText(['Add student']);
  await page.keyboard.press('Escape');
  await page.getByRole('link',{name:'Attendance',exact:true}).click();
  await expect(page.getByRole('region',{name:'Attendance hours'})).toBeVisible();
  await expect(page.getByRole('button',{name:/Export CSV/})).toHaveCount(0);
});

test('school-approved live sync reviews exact audience before activation, and keeps sample setup independent',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await page.clock.setFixedTime(new Date('2027-01-03T08:15:00Z'));
  const owner={id:'sync-owner',email:'owner@example.test',displayName:'Synthetic Admin',role:'SYSTEM_ADMIN'};
  const serviceAccountEmail='stark-sync@fixture.iam.gserviceaccount.com';
  const approval={workbookId:'school_fixture',ownerEmail:'school.owner@example.test',members:[{email:'school.mentor@example.test',role:'reader'},{email:'school.admin@example.test',role:'writer'}]};
  const first={seasonId:'266cd78b-12de-4cbb-9b84-6ca04052e494',workbookUrl:'https://docs.google.com/spreadsheets/d/school_fixture/edit',seasonLabel:'2027',from:'2027-01-01',to:'2027-06-30',revision:1};
  type Live=typeof first&{enabled:boolean;state:string;lastSuccessfulAt:string|null;error:string|null};
  let draft:typeof first|null=first,live:Live|null=null,activation=0,manual=0,deny=true;
  await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user:owner}}));
  await page.route('**/api/v1/admin/students/search',r=>r.fulfill({json:{students:[],total:0,matched:0,hasMore:false}}));
  await page.route('**/api/v1/admin/attendance/reviews/count',r=>r.fulfill({json:{count:0}}));
  await page.route('**/api/v1/admin/attendance/reports?*',r=>r.fulfill({json:{students:[],hasMore:false}}));
  await page.route('**/api/v1/admin/sync/configuration',r=>r.fulfill({json:{draft,live,publicationAvailable:true,serviceAccountEmail,sample:draft?{rosterTitle:'Read only - Sample roster',dailyTitle:'Read only - Sample daily hours',state:'succeeded',lastSuccessfulAt:'2026-12-27T18:00:00Z',error:null}:null}}));
  await page.route('**/api/v1/admin/sync/live/audience',r=>{
    const picked=r.request().postDataJSON();const selected=picked.kind==='draft'?draft:live;
    expect(picked).toEqual({kind:picked.kind,seasonId:selected!.seasonId,expectedRevision:selected!.revision});
    return deny?r.fulfill({status:409,json:{error:'audience_mismatch'}}):r.fulfill({json:{approval}});
  });
  await page.route('**/api/v1/admin/sync/live/activate',r=>{
    expect(r.request().postDataJSON()).toEqual({seasonId:first.seasonId,expectedRevision:1,approval,confirmSchoolApproval:true,confirmFinal:false});activation++;
    live={...first,revision:2,enabled:true,state:'idle',lastSuccessfulAt:null,error:null};draft=null;return r.fulfill({json:{live}});
  });
  await page.route('**/api/v1/admin/sync/live/sync',r=>{
    expect(r.request().postDataJSON()).toEqual({expectedRevision:live!.revision});manual++;
    live={...live!,state:manual===1?'unconfirmed':'succeeded',error:manual===1?'write_unconfirmed':null,lastSuccessfulAt:manual===1?null:'2027-01-03T08:00:00Z'};
    return r.fulfill({json:{result:manual===1?'write_unconfirmed':'published',live}});
  });
  await page.route('**/api/v1/admin/sync/live/pause',r=>{
    expect(r.request().postDataJSON()).toEqual({expectedRevision:live!.revision});live={...live!,enabled:false,revision:live!.revision+1,state:'idle'};return r.fulfill({json:{live}});
  });
  await page.route('**/api/v1/admin/sync/live/resume',r=>{
    expect(r.request().postDataJSON()).toEqual({expectedRevision:live!.revision,approval,confirmSchoolApproval:true});live={...live!,enabled:true,revision:live!.revision+1};return r.fulfill({json:{live}});
  });
  await page.goto('/admin/?view=sync');
  const setup=page.getByRole('region',{name:'Google Sheets setup'});
  await expect(setup.getByText('Sample data only. Real student sync is off.')).toBeVisible();
  for(const width of [320,390,951]){
    await page.setViewportSize({width,height:844});
    await expect(setup.getByRole('button')).toHaveText(['Edit','Activate sync','Sync']);
    await expect(setup.getByRole('button',{name:'Sync',exact:true})).toBeEnabled();
    const card=await setup.boundingBox(),syncButton=await setup.getByRole('button',{name:'Sync',exact:true}).boundingBox();
    expect(card&&syncButton).toBeTruthy();
    expect(syncButton!.x+syncButton!.width).toBeLessThanOrEqual(card!.x+card!.width);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Sync ready to activate '+width+'.png',fullPage:true,animations:'disabled'});
  }
  await page.setViewportSize({width:390,height:844});
  await setup.getByRole('button',{name:'Activate sync'}).click();
  const dialog=page.getByRole('dialog',{name:'Activate Google Sheets sync'});
  const records=dialog.getByRole('region',{name:'Activate Google Sheets sync records'});
  await expect(dialog.getByRole('alert')).toContainText('unsupported sharing');
  expect(await records.evaluate(el=>el.scrollTop)).toBe(0);
  await expect(dialog.getByRole('heading',{name:'What activation does'})).toBeVisible();
  await expect(dialog.getByText(/Activation does not send data immediately/)).toContainText('each day after 1:15 AM Central');
  await expect(dialog.getByText(/Shares student IDs/)).toContainText('No individual check-in or checkout times');
  await expect(dialog.getByText(/STARK updates the read-only roster/)).toContainText('Edits in Sheets never change STARK records');
  await expect(dialog.getByText(/Pause stops updates/)).toContainText('keeps existing spreadsheet data');
  await expect(dialog.getByText(/Use only a school-approved spreadsheet/)).toContainText('current and archived student records');
  expect(activation).toBe(0);expect(manual).toBe(0);
  deny=false;await dialog.getByRole('button',{name:'Check access again'}).click();
  await expect(dialog.getByText(approval.ownerEmail,{exact:true})).toBeVisible();
  await expect(dialog.getByText(approval.members[0]!.email,{exact:true})).toBeVisible();
  await expect(dialog.getByText(serviceAccountEmail,{exact:true})).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Activate sync'})).toBeDisabled();
  for(const width of [320,951]){
    await page.setViewportSize({width,height:844});
    await expect(dialog).toBeVisible();
    await records.evaluate(el=>{el.scrollTop=0;});
    await expect.poll(()=>records.evaluate(el=>el.scrollTop)).toBe(0);
    expect(await dialog.evaluate(el=>el.scrollWidth)).toBeLessThanOrEqual(await dialog.evaluate(el=>el.clientWidth));
    if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Live sync approval '+width+'.png',animations:'disabled'});
    if(width===320){
      const header=dialog.getByRole('button',{name:'Close'});const before=await header.boundingBox();
      await dialog.getByRole('button',{name:'Activate sync'}).scrollIntoViewIfNeeded();
      await expect(header).toBeInViewport();
      expect((await header.boundingBox())!.y).toBe(before!.y);
      if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Live sync approval controls 320.png',animations:'disabled'});
    }
  }
  await page.setViewportSize({width:390,height:844});
  await dialog.getByRole('checkbox',{name:/school has approved/}).check();
  await expect(dialog.getByRole('button',{name:'Activate sync'})).toBeEnabled();
  await dialog.getByRole('button',{name:'Activate sync'}).click();
  const real=page.getByRole('region',{name:'Live Google Sheets sync'});
  await expect(real.getByText('Active',{exact:true})).toBeVisible();
  expect(activation).toBe(1);expect(manual).toBe(0);
  await expect(page.getByRole('region',{name:'Next season setup'})).toBeVisible();
  const sync=real.getByRole('button',{name:'Sync',exact:true});
  await sync.click();
  const publish=page.getByRole('dialog',{name:'Sync student data'});
  for(const width of [320,951]){
    await page.setViewportSize({width,height:844});
    await expect(publish.getByText(/STARK syncs automatically each day after 1:15 AM Central/)).toContainText('update the read-only roster and daily hours now');
    await expect(publish.getByRole('button',{name:'Sync',exact:true})).toBeInViewport();
    expect(await publish.evaluate(el=>el.scrollWidth)).toBeLessThanOrEqual(await publish.evaluate(el=>el.clientWidth));
    if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Live manual sync '+width+'.png',animations:'disabled'});
  }
  expect(manual).toBe(0);
  await publish.getByRole('button',{name:'Cancel'}).click();
  await expect(publish).toHaveCount(0);await expect(sync).toBeFocused();expect(manual).toBe(0);
  await sync.click();await publish.getByRole('button',{name:'Sync',exact:true}).click();
  await expect(real.getByText('Check sync',{exact:true})).toBeVisible();
  await expect(real.getByRole('button',{name:'Pause'})).toBeDisabled();
  await sync.click();const check=page.getByRole('dialog',{name:'Check sync'});await expect(check).toContainText('without writing again');
  await check.getByRole('button',{name:'Sync',exact:true}).click();
  await expect(real.getByText('Student data synced')).toBeVisible();expect(manual).toBe(2);
  for(const width of [320,951]){
    await page.setViewportSize({width,height:844});
    await expect(real).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Live sync active '+width+'.png',fullPage:true,animations:'disabled'});
  }
  await real.getByRole('button',{name:'Pause'}).click();await page.getByRole('dialog',{name:'Pause Google Sheets sync'}).getByRole('button',{name:'Pause'}).click();
  await expect(real.getByText('Paused',{exact:true})).toBeVisible();await expect(sync).toBeDisabled();
  await real.getByRole('button',{name:'Resume'}).click();
  const review=page.getByRole('dialog',{name:'Review spreadsheet access'});
  await expect(review.getByText(approval.ownerEmail,{exact:true})).toBeVisible();
  await review.getByRole('checkbox',{name:/school has approved/}).check();await review.getByRole('button',{name:'Approve access'}).click();
  await expect(real.getByText('Active',{exact:true})).toBeVisible();
});
