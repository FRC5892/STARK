import {expectSectionTitleAligned,expectLargeActions,expectCenteredTableRows} from './shared-form-checks';
import { expect,test } from './kiosk-clock-fixture';

const activeId='87cf00a6-f73f-4599-b484-598565ccadb1';
const phoneId='98c0a0bc-3bb3-4a4b-b7f8-af9c596ff060';
const activeActivation='984a50e2-d13f-47d8-a2e2-94de8197bc31';
const testId='72010de8-9229-4a82-9ab2-ee90c14a5f40';
const preview=process.env.STARK_PREVIEW_DIR;

test('Admin starts and ends a standby phone test while the main kiosk remains active',async({page})=>{
  await page.setViewportSize({width:390,height:780});
  await page.emulateMedia({colorScheme:'dark'});
  let running:{id:string;expiresAt:string}|null=null;
  const now=new Date().toISOString();
  const actor={id:'synthetic-admin',displayName:'Synthetic Admin',email:'admin@example.test',role:'SYSTEM_ADMIN',active:true,bound:true};
  const devices=()=>[
    {id:activeId,label:'Main check-in kiosk',status:'active',registeredAt:now,lastSeenAt:now,revokedAt:null,activation:{id:activeActivation,openedAt:now},test:null},
    {id:phoneId,label:'iPhone',status:'standby',registeredAt:now,lastSeenAt:now,revokedAt:null,activation:null,test:running},
    {id:'37a7986b-2a17-4c7e-a982-71c4176a62ba',label:'Retired kiosk',status:'revoked',registeredAt:now,lastSeenAt:now,revokedAt:now,activation:null,test:null},
  ];
  await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user:actor}}));
  await page.route('**/api/v1/admin/kiosks',r=>r.fulfill({json:{devices:devices(),activeActivationId:activeActivation}}));
  await page.route('**/api/v1/admin/kiosks/'+phoneId+'/test',async r=>{
    const body=r.request().postDataJSON();
    expect(body).toEqual({enabled:!running,expectedTestId:running?.id??null});
    running=running?null:{id:testId,expiresAt:new Date(Date.now()+1800000).toISOString()};
    await r.fulfill({json:{test:running}});
  });
  await page.route('**/api/v1/kiosk/status',r=>r.fulfill({json:{status:'standby',device:devices()[1]}}));
  let testPosts=0;
  await page.route('**/api/v1/kiosk/attendance/test',async r=>{
    expect(r.request().postDataJSON()).toMatchObject({testId,externalId:'00000000001234'});
    expect(r.request().postDataJSON()).not.toHaveProperty('activationId');
    testPosts++;
    await r.fulfill({json:{outcome:testPosts===1?'checked_in':'checked_out'}});
  });

  await page.goto('/admin/?view=kiosks');
  const table=page.getByRole('table',{name:'Registered kiosks'});
  const list=page.getByRole('list',{name:'Registered kiosks'});
  const phone=page.locator('[data-kiosk-record]').filter({hasText:'iPhone'});
  const main=page.locator('[data-kiosk-record]').filter({hasText:'Main check-in kiosk'});
  const retired=page.locator('[data-kiosk-record]').filter({hasText:'Retired kiosk'});
  await expect(retired.getByText('Retired kiosk',{exact:true})).toBeVisible();
  await expect(retired.getByText('Revoked',{exact:true}).filter({visible:true})).toBeVisible();
  await expect(retired.getByRole('textbox')).toHaveCount(0);
  await expect(main.getByText('Main check-in kiosk',{exact:true})).toBeVisible();
  await expect(main.getByRole('textbox')).toHaveCount(0);
  await expect(main.getByText('Active',{exact:true}).filter({visible:true})).toBeVisible();
  const phoneControl=phone.getByRole('switch',{name:'Test mode'});
  const mainSwitch=main.getByRole('switch',{name:'Test mode'});
  const showBarcodes=phone.getByRole('button',{name:'Show test barcodes'});
  await expect(phoneControl).not.toBeChecked();
  await expect(phone.locator('.rt-Badge')).toHaveText('Disabled');
  await expect(retired.getByRole('switch',{name:'Test mode'})).toHaveCount(0);
  if(preview)await phone.screenshot({path:preview+'/STARK kiosk test switch off.png',animations:'disabled'});
  await mainSwitch.press('Space');
  const activeConfirmation=page.getByRole('dialog',{name:'Start test mode?'});
  await expect(activeConfirmation).toContainText('scans on this kiosk won’t count toward attendance');
  await activeConfirmation.getByRole('button',{name:'Cancel'}).click();
  await expect(mainSwitch).toBeFocused();
  await expect(mainSwitch).not.toBeChecked();
  await expect(page.getByRole('button',{name:'Show test barcodes'})).toHaveCount(0);
  await page.evaluate(()=>{
    document.addEventListener('animationend',event=>{
      if(event.animationName==='admin-notification-in' && event.target instanceof HTMLElement &&
        event.target.matches('.admin-notification'))document.documentElement.dataset.toastSlide='done';
    });
  });
  await phoneControl.press('Space');
  await expect(phoneControl).toBeChecked();
  await expect(phone.locator('.rt-Badge')).toHaveText('Disabled');
  await expect(phone.getByText(/^Ends at /)).toHaveCount(0);
  await expect(main.getByText('Active',{exact:true}).filter({visible:true})).toBeVisible();
  await expect(showBarcodes).toBeVisible();
  await expect(main.getByRole('button',{name:'Show test barcodes'})).toHaveCount(0);
  const started=page.getByRole('group',{name:'Test mode started',exact:true});
  await expect(started).toContainText('Refresh iPhone from the kiosk screen to begin testing');
  await expect(started).toBeVisible();
  await expect(started).toHaveClass(/rt-Card.*rt-variant-classic/);
  expect(await started.evaluate(card=>getComputedStyle(card,'::before').backgroundColor)).toBe('rgb(255, 255, 255)');
  expect(await started.evaluate(card=>getComputedStyle(card).boxShadow)).not.toBe('none');
  await expect(page.locator('html')).toHaveAttribute('data-toast-slide','done');
  for(const width of [320,390,900]){
    await page.setViewportSize({width,height:780});
    const toast=await started.boundingBox();
    expect(toast!.x).toBeGreaterThanOrEqual(0);
    expect(toast!.x+toast!.width).toBeLessThanOrEqual(width+1);
    expect(Math.abs(toast!.x+toast!.width/2-width/2)).toBeLessThanOrEqual(1);
    expect(toast!.y).toBeGreaterThanOrEqual(0);
    expect(toast!.y+toast!.height).toBeCloseTo(764,0);
    if(preview&&width===390)await page.screenshot({path:preview+'/STARK test mode started.png',animations:'disabled'});
  }
  await page.emulateMedia({colorScheme:'light'});
  await page.emulateMedia({colorScheme:'dark'});
  await page.setViewportSize({width:390,height:780});
  await page.mouse.click(4,4);
  await expect(started).toBeVisible();
  await started.getByText('Test mode started',{exact:true}).click();
  await expect(started).toHaveCount(0);
  if(preview){
    await page.mouse.move(4,4);
    await phone.screenshot({path:preview+'/STARK kiosk test switch on.png',animations:'disabled'});
  }

  for(const width of [320,390,744,1200]){
    await page.setViewportSize({width,height:844});
    const compact=width<700;
    if(compact){
      await expect(list.getByRole('listitem')).toHaveCount(3);
      await expectSectionTitleAligned(page.getByRole('region',{name:'Registered kiosk devices'}),list.getByRole('listitem').first());
      await expect(table).toHaveCount(0);
    }else{
      await expect(table.getByRole('row').nth(1).getByRole('columnheader')).toHaveText(['Kiosk','Status','Activity','Test mode','']);
      await expect(table.getByRole('columnheader',{name:'Actions',exact:true})).toBeVisible();
      await expectCenteredTableRows(table);
    }
    await expect(mainSwitch).not.toBeChecked();
    await expect(phone.locator('.rt-Badge')).toHaveText('Disabled');
    await expect(phoneControl).toHaveAttribute('data-accent-color','amber');
    const actions=main.locator('.kiosk-table-actions');
    const active=main.getByText('Active',{exact:true});
    await expect(active).toHaveClass(/rt-Badge/);
    const add=page.getByRole('button',{name:'Add kiosk',exact:true});
    await expect(add.locator('svg[aria-hidden="true"]')).toBeVisible();
    const [buttonHeight,badgeHeight]=await Promise.all([add,active].map(locator=>locator.evaluate(el=>el.getBoundingClientRect().height)));
    expect(buttonHeight).toBeGreaterThan(badgeHeight);
    const identity=main.locator('.kiosk-device-name');
    await expect(identity.getByText('Main check-in kiosk',{exact:true})).toBeVisible();
    const lastSeen=identity.getByText('Last seen:',{exact:false});
    await expect(lastSeen).toBeVisible();
    await expect(lastSeen.getByRole('time')).toHaveAttribute('datetime',now);
    await expect(main.locator('.kiosk-activity')).not.toContainText('Last seen');
    const [nameBounds,lastSeenBounds]=await Promise.all([identity.getByText('Main check-in kiosk',{exact:true}).boundingBox(),lastSeen.boundingBox()]);
    expect(lastSeenBounds!.y).toBeGreaterThanOrEqual(nameBounds!.y+nameBounds!.height);
    const dates=main.getByRole('time');
    await expect(dates).toHaveCount(3);
    for(const timestamp of await dates.all()){
      await expect(timestamp).toHaveAttribute('datetime',now);
      await expect(timestamp).not.toContainText(new Date(now).getFullYear().toString());
      const tops=await timestamp.evaluate(el=>Array.from(el.getClientRects(),rect=>rect.top));
      expect(tops.length).toBeGreaterThan(0);
      expect(Math.max(...tops)-Math.min(...tops)).toBeLessThanOrEqual(1);
    }
    await expect(actions.getByRole('button')).toHaveText(['Edit']);
    // Check that activity entries remain separately readable at every density,
    // without assuming Radix spacing tokens resolve to a fixed pixel value.
    const activity=main.locator('.kiosk-activity');
    const registered=activity.getByRole('term').filter({hasText:'Registered'});
    const activated=activity.getByRole('term').filter({hasText:'Activated'});
    await expect(registered).toBeVisible();
    await expect(activated).toBeVisible();
    const [registrationBounds,activationBounds]=await Promise.all([registered.boundingBox(),activated.boundingBox()]);
    expect(activationBounds!.y).toBeGreaterThanOrEqual(registrationBounds!.y+registrationBounds!.height-1);
    const [actionRow,editButton]=await Promise.all([actions.boundingBox(),actions.getByRole('button',{name:'Edit Main check-in kiosk'}).boundingBox()]);
    expect(Math.abs(actionRow!.x+actionRow!.width-editButton!.x-editButton!.width)).toBeLessThanOrEqual(1);
    await expect(phone.locator('.kiosk-table-actions').getByRole('button')).toHaveText(['Edit']);
    await expect(phone.locator('.kiosk-test-tools').getByRole('button',{name:'Show test barcodes'})).toBeVisible();
    await expect(showBarcodes.locator('svg')).toBeVisible();
    const [testControl, barcodeControl]=await Promise.all([
      phoneControl.boundingBox(),showBarcodes.boundingBox(),
    ]);
    expect(barcodeControl!.x).toBeGreaterThanOrEqual(testControl!.x+testControl!.width);
    expect(Math.abs(barcodeControl!.y+barcodeControl!.height/2-testControl!.y-testControl!.height/2)).toBeLessThanOrEqual(1);
    expect(barcodeControl!.height).toBeGreaterThanOrEqual(24);
    const bounds=await (compact?main:main.getByRole('cell').last()).boundingBox();
    for(const button of await actions.getByRole('button').all()){
      const box=await button.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(bounds!.x-1);
      expect(box!.x+box!.width).toBeLessThanOrEqual(bounds!.x+bounds!.width+1);
      expect(box!.height).toBeGreaterThanOrEqual(24);
      await expect(button).toHaveClass(/rt-Button/);
    }
    if(compact){
      const group=phone.locator('.kiosk-table-actions');
      const [toggleBox,groupBox]=await Promise.all([phoneControl.boundingBox(),group.boundingBox()]);
      expect(groupBox!.y).toBeGreaterThanOrEqual(toggleBox!.y+toggleBox!.height);
      const edit=await group.getByRole('button',{name:'Edit iPhone'}).boundingBox();
      expect(edit!.x+edit!.width).toBeCloseTo(groupBox!.x+groupBox!.width,0);
      if(preview&&width===390)await main.screenshot({path:preview+'/Kiosk phone actions.png',animations:'disabled'});
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await expect(phone.getByRole('term').filter({hasText:'Registered'})).toBeVisible();
    if(preview&&(width===390||width===744)){
      await page.locator('.admin-shell').screenshot({path:preview+'/STARK Radix Kiosks '+(compact?'phone':'wide')+'.png',animations:'disabled'});
    }
  }
  await page.setViewportSize({width:390,height:844});
  await showBarcodes.click();
  const barcodes=page.getByRole('dialog',{name:'Test barcodes'});
  await expect(barcodes).toBeVisible();
  await expect(barcodes).toHaveCSS('background-color','rgb(255, 255, 255)');
  await expect(barcodes.getByRole('button',{name:'Close'})).toHaveClass(/rt-Button/);
  await expect(barcodes.getByText('Test scans don’t count toward attendance',{exact:true})).toBeVisible();
  await expect(barcodes).not.toContainText('iPhone');
  for(const badge of ['A','B']){
    const barcode=barcodes.getByRole('img',{name:'Test badge '+badge+' barcode'});
    await expect(barcode).toBeVisible();
    if(preview)await barcode.screenshot({path:preview+'/badge-'+badge+'.png',scale:'device'});
  }
  await expectLargeActions(barcodes);
  const badges=barcodes.getByRole('figure');
  // Measure settled layout; the opening animation temporarily scales the gap.
  await expect.poll(async()=>{
    const [first,second]=await Promise.all([badges.nth(0).boundingBox(),badges.nth(1).boundingBox()]);
    return first&&second?Math.round(second.y-first.y-first.height):0;
  }).toBeGreaterThanOrEqual(40);
  const bounds=await barcodes.boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x+bounds!.width).toBeLessThanOrEqual(390);
  if(preview)await page.screenshot({path:preview+'/stark-test-barcodes-admin-dark.png'});
  await page.emulateMedia({colorScheme:'light'});
  await expect(barcodes).toHaveCSS('background-color','rgb(255, 255, 255)');
  if(preview)await page.screenshot({path:preview+'/stark-test-barcodes-admin-light.png'});
  await page.emulateMedia({colorScheme:'dark'});
  await page.keyboard.press('Escape');
  await expect(barcodes).toHaveCount(0);
  await expect(showBarcodes).toBeFocused();

  await page.setViewportSize({width:390,height:844});
  await page.goto('/kiosk/');
  await expect(page.getByRole('status',{name:'Kiosk activation status'})).toHaveText('Test mode');
  await expect(page.locator('.barcode-scanner-ready')).toBeVisible();
  await expect(page.locator('.barcode-pilot')).toHaveAttribute('data-scan-ready','true');
  const scanTime=new Date();
  await page.clock.install({time:scanTime});
  await page.clock.pauseAt(new Date(scanTime.getTime()+100));
  await page.keyboard.type('STARK:00000000001234');
  await page.keyboard.press('Enter');
  await page.clock.resume();
  await expect(page.locator('.kiosk-attendance-toast[data-outcome=checked_in]')).toBeVisible();
  await expect(page.getByText('Student details missing',{exact:true})).toHaveCount(0);
  await expect(page.getByText('00000000001234',{exact:false})).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  if(preview)await page.screenshot({path:preview+'/stark-test-mode-iphone.png'});

  await page.goto('/admin/?view=kiosks');
  await page.emulateMedia({reducedMotion:'reduce'});
  await phoneControl.click();
  await expect(phoneControl).not.toBeChecked();
  await expect(phone.locator('.rt-Badge')).toHaveText('Disabled');
  const ended=page.getByRole('group',{name:'Test mode ended',exact:true});
  await expect(ended).toContainText('Refresh iPhone from the kiosk screen to see the change');
  await expect(ended).toBeVisible();
  await expect(page.locator('.admin-notification')).toHaveCSS('animation-name','none');
  if(preview)await page.screenshot({path:preview+'/STARK test mode ended.png',animations:'disabled'});
  await ended.getByRole('button',{name:'Dismiss notification'}).click();
  await expect(ended).toHaveCount(0);
  await expect(showBarcodes).toHaveCount(0);
  await expect(main.getByText('Active',{exact:true}).filter({visible:true})).toBeVisible();
  await page.goto('/kiosk/');
  await expect(page.getByRole('status',{name:'Kiosk activation status'})).toHaveText('Disabled');
  await expect(page.locator('.barcode-scanner-ready')).toHaveCount(0);
  expect(testPosts).toBe(1);
});

test('the kiosk closes its test screen when the session expires',async({page})=>{
  await page.clock.install();
  const at=await page.evaluate(()=>Date.now());
  let testOpen=true;
  await page.route('**/api/v1/kiosk/status',r=>{
    return r.fulfill({json:{status:'standby',device:{id:phoneId,label:'iPhone',activation:null,
      test:testOpen?{id:testId,expiresAt:new Date(at+10000).toISOString()}:null}}});
  });
  await page.goto('/kiosk/');
  await expect(page.locator('.barcode-scanner-ready')).toBeVisible();
  await expect(page.locator('.barcode-pilot')).toHaveAttribute('data-scan-ready','true');
  testOpen=false;
  await page.clock.fastForward(11000);
  await expect(page.getByRole('status',{name:'Kiosk activation status'})).toHaveText('Disabled');
  await expect(page.locator('.barcode-scanner-ready')).toHaveCount(0);
});

test('Admin keeps the Disabled badge and closes test barcodes when the kiosk test expires',async({page})=>{
  await page.clock.install();
  const now=await page.evaluate(()=>Date.now());
  const actor={id:'synthetic-admin',displayName:'Synthetic Admin',email:'admin@example.test',role:'SYSTEM_ADMIN',active:true,bound:true};
  await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user:actor}}));
  await page.route('**/api/v1/admin/kiosks',r=>r.fulfill({json:{activeActivationId:null,devices:[
    {id:phoneId,label:'iPhone',status:'standby',registeredAt:new Date(now).toISOString(),lastSeenAt:null,
      revokedAt:null,activation:null,test:{id:testId,expiresAt:new Date(now+60000).toISOString()}},
  ]}}));
  await page.goto('/admin/?view=kiosks');
  const trigger=page.getByRole('button',{name:'Show test barcodes'});
  const badge=page.locator('[data-kiosk-record]').locator('.rt-Badge');
  await expect(badge).toHaveText('Disabled');
  await expect(page.getByText('Last seen: Not connected yet',{exact:true})).toBeVisible();
  await expect(page.getByRole('switch',{name:'Test mode'})).toBeChecked();
  await trigger.click();
  const dialog=page.getByRole('dialog',{name:'Test barcodes'});
  await expect(dialog).toBeVisible();
  await page.clock.fastForward(61000);
  await expect(badge).toHaveText('Disabled');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toHaveCount(0);
  await expect(page.getByRole('switch',{name:'Test mode'})).not.toBeChecked();
});

test('Admin toast pauses on hover, times out, and can be swiped away',async({page})=>{
  await page.setViewportSize({width:390,height:780});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.clock.install();
  let running:{id:string;expiresAt:string}|null=null;
  const now=new Date().toISOString();
  const user={id:'synthetic-admin',displayName:'Synthetic Admin',email:'admin@example.test',role:'SYSTEM_ADMIN',active:true,bound:true};
  await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user}}));
  await page.route('**/api/v1/admin/kiosks',r=>r.fulfill({json:{devices:[
    {id:phoneId,label:'Demo kiosk',status:'standby',registeredAt:now,lastSeenAt:now,revokedAt:null,activation:null,test:running}
  ],activeActivationId:null}}));
  await page.route('**/api/v1/admin/kiosks/'+phoneId+'/test',r=>{
    running=running?null:{id:testId,expiresAt:new Date(Date.now()+1800000).toISOString()};
    return r.fulfill({json:{test:running}});
  });
  await page.goto('/admin/?view=kiosks');
  const testMode=page.getByRole('switch',{name:'Test mode'});
  const started=page.getByRole('group',{name:'Test mode started',exact:true});
  await testMode.click();
  await started.hover();
  await page.clock.fastForward(9000);
  await expect(started).toBeVisible();
  await page.mouse.move(4,4);
  await page.clock.fastForward(8500);
  await expect(started).toHaveCount(0);

  const ended=page.getByRole('group',{name:'Test mode ended',exact:true});
  await testMode.click();
  await expect(ended).toBeVisible();
  const bounds=await ended.boundingBox();
  expect(bounds).not.toBeNull();
  const x=bounds!.x+bounds!.width/2;
  const y=bounds!.y+12;
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(x,y+65,{steps:8});
  await page.mouse.up();
  await expect(ended).toHaveCount(0);
});
