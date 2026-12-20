import { expect,test } from '@playwright/test';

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
  const phone=page.getByRole('group',{name:'Test controls for iPhone'});
  const main=page.getByRole('listitem').filter({hasText:'Main check-in kiosk'});
  const retired=page.getByRole('listitem').filter({hasText:'Retired kiosk'});
  await expect(retired.getByText('Retired kiosk',{exact:true})).toBeVisible();
  await expect(retired.getByText('Revoked',{exact:true})).toBeVisible();
  await expect(retired.getByRole('textbox')).toHaveCount(0);
  await expect(main.getByText('Main check-in kiosk',{exact:true})).toBeVisible();
  await expect(main.getByRole('textbox')).toHaveCount(0);
  await expect(main.getByText('Active',{exact:true})).toBeVisible();
  const phoneTest=phone.getByRole('switch',{name:'Test mode'});
  const mainTest=main.getByRole('switch',{name:'Test mode'});
  const showBarcodes=phone.getByRole('button',{name:'Show test barcodes'});
  await expect(phoneTest).not.toBeChecked();
  await expect(retired.getByRole('switch')).toHaveCount(0);
  if(preview)await phone.locator('..').screenshot({path:preview+'/STARK kiosk test switch off.png',animations:'disabled'});
  const activeConfirmation=page.waitForEvent('dialog');
  const cancelActive=mainTest.press('Space');
  const dialog=await activeConfirmation;
  await dialog.dismiss();
  await cancelActive;
  expect(dialog.message()).toContain('scans on this kiosk won’t count toward attendance');
  await expect(mainTest).not.toBeChecked();
  await expect(page.getByRole('button',{name:'Show test barcodes'})).toHaveCount(0);
  await page.evaluate(()=>{
    document.addEventListener('animationend',event=>{
      if(event.animationName==='stark-toast-slide-in' &&
        event.target instanceof HTMLElement && event.target.matches('.MuiSnackbar-root [role="status"]')){
        document.documentElement.dataset.toastSlide='done';
      }
    });
    document.addEventListener('transitionend',event=>{
      if(event.propertyName==='opacity' && event.target instanceof HTMLElement &&
        event.target.closest('.MuiSnackbar-root') && event.target.querySelector('[role="status"]')){
        document.documentElement.dataset.toastFade='done';
      }
    });
  });
  await phoneTest.press('Space');
  await expect(phoneTest).toBeChecked();
  await expect(phone.getByText(/^Ends at /)).toBeVisible();
  await expect(main.getByText('Active',{exact:true})).toBeVisible();
  await expect(showBarcodes).toBeVisible();
  await expect(main.getByRole('button',{name:'Show test barcodes'})).toHaveCount(0);
  const started=page.getByRole('status').filter({hasText:'Test mode started'});
  await expect(started).toContainText('Refresh iPhone from the kiosk screen to begin testing');
  await expect(started).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-toast-slide','done');
  await expect(page.locator('html')).toHaveAttribute('data-toast-fade','done');
  await expect(started.locator('..')).toHaveCSS('transform','none');
  await expect(started).toHaveCSS('background-color','rgb(255, 255, 255)');
  await expect(started).toHaveCSS('color','rgb(0, 0, 0)');
  await expect(started).toHaveCSS('border-top-width','0px');
  await expect(started).toHaveCSS('box-shadow',/rgba\(0, 0, 0, 0\.78\) 0px 0px 8px 2px, rgba\(0, 0, 0, 0\.62\) 0px 0px 28px 8px/);
  await expect(started.getByText('Test mode started',{exact:true})).toHaveCSS('color','rgb(23, 79, 130)');
  await expect(started.locator('.MuiAlert-icon')).toHaveCSS('color','rgb(23, 79, 130)');
  for(const width of [320,390,900]){
    await page.setViewportSize({width,height:780});
    const toast=await started.boundingBox();
    expect(toast!.x).toBeGreaterThanOrEqual(0);
    expect(toast!.x+toast!.width).toBeLessThanOrEqual(width+1);
    expect(Math.abs(toast!.x+toast!.width/2-width/2)).toBeLessThanOrEqual(1);
    expect(toast!.y+toast!.height).toBeLessThanOrEqual(780);
    if(preview&&width===390)await page.screenshot({path:preview+'/STARK test mode started.png',animations:'disabled'});
  }
  await page.emulateMedia({colorScheme:'light'});
  await expect(started).toHaveCSS('background-color','rgb(255, 255, 255)');
  await expect(started).toHaveCSS('color','rgb(0, 0, 0)');
  await expect(started.locator('.MuiAlert-icon')).toHaveCSS('color','rgb(23, 79, 130)');
  await page.emulateMedia({colorScheme:'dark'});
  await page.setViewportSize({width:390,height:780});
  await page.mouse.click(4,4);
  await expect(started).toBeVisible();
  await started.getByText('Test mode started',{exact:true}).click();
  await expect(started).toHaveCount(0);
  if(preview){
    await page.mouse.move(4,4);
    await phone.locator('..').screenshot({path:preview+'/STARK kiosk test switch on.png',animations:'disabled'});
  }

  for(const width of [320,390]){
    await page.setViewportSize({width,height:844});
    await expect(mainTest).not.toBeChecked();
    await expect(main.getByText('Active',{exact:true})).toHaveCSS('background-color','rgb(149, 229, 177)');
    await expect(page.getByText('Standby',{exact:true})).toHaveCSS('background-color','rgb(255, 208, 134)');
    for(const label of ['Registered','Activated','Last seen']){
      const timestamp=main.locator('.kiosk-card-times small').filter({has:page.getByText(label,{exact:true})});
      await expect(timestamp.locator('time')).toHaveAttribute('datetime',now);
      const lines=await timestamp.evaluate(element=>{
        const range=document.createRange();
        range.selectNodeContents(element);
        return new Set(Array.from(range.getClientRects(),rect=>rect.top)).size;
      });
      expect(lines).toBe(1);
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const buttonTops=await main.locator('.kiosk-card-operations button').evaluateAll(buttons=>buttons.map(button=>button.getBoundingClientRect().top));
    expect(new Set(buttonTops).size).toBe(1);
    const [row,switchLabel,revoke,edit]=await Promise.all([
      main.locator('.kiosk-card-operations').boundingBox(),
      main.locator('.kiosk-card-operations > label').boundingBox(),
      main.getByRole('button',{name:'Revoke'}).boundingBox(),
      main.getByRole('button',{name:'Edit Main check-in kiosk'}).boundingBox(),
    ]);
    expect(switchLabel!.x).toBeCloseTo(row!.x,0);
    expect(switchLabel!.y).toBeCloseTo(revoke!.y,0);
    expect(revoke!.x).toBeGreaterThan(switchLabel!.x+switchLabel!.width);
    expect(edit!.x-revoke!.x-revoke!.width).toBeGreaterThan(0);
    expect(edit!.x-revoke!.x-revoke!.width).toBeLessThanOrEqual(8);
    expect(edit!.x+edit!.width).toBeCloseTo(row!.x+row!.width,0);
    if(preview)await main.screenshot({path:preview+'/stark-admin-kiosk-card-'+width+'.png'});
  }
  if(preview)await page.screenshot({path:preview+'/Kiosk cards - phone.png',animations:'disabled',fullPage:true});
  await page.setViewportSize({width:1200,height:844});
  const cardActions=main.locator('.kiosk-card-operations');
  await expect(cardActions.getByRole('button')).toHaveText(['Revoke','Edit']);
  await expect(main.getByText('Scanner test',{exact:true})).toHaveCount(0);
  const datePositions=await main.locator('.kiosk-card-times small').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().y));
  expect(new Set(datePositions).size).toBe(1);
  if(preview)await page.screenshot({path:preview+'/Kiosk cards - wide.png',animations:'disabled',fullPage:true});
  await page.setViewportSize({width:390,height:844});
  await showBarcodes.click();
  const barcodes=page.getByRole('dialog',{name:'Test barcodes'});
  await expect(barcodes).toBeVisible();
  await expect(barcodes).toHaveCSS('background-color','rgb(255, 255, 255)');
  await expect(barcodes.getByRole('button',{name:'Close'})).toHaveCSS('color','rgb(24, 37, 54)');
  await expect(barcodes.getByText('Test scans don’t count toward attendance',{exact:true})).toBeVisible();
  await expect(barcodes).not.toContainText('iPhone');
  for(const badge of ['A','B']){
    const barcode=barcodes.getByRole('img',{name:'Test badge '+badge+' barcode'});
    await expect(barcode).toBeVisible();
    if(preview)await barcode.screenshot({path:preview+'/badge-'+badge+'.png',scale:'device'});
  }
  const badges=await barcodes.getByRole('figure').all();
  const first=await badges[0].boundingBox();
  const second=await badges[1].boundingBox();
  expect(second!.y-first!.y-first!.height).toBeGreaterThanOrEqual(40);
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
  await expect(page.getByText('Preparing scanner…',{exact:true})).toHaveCount(0);
  await page.keyboard.type('STARK:00000000001234');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Checked in',{exact:true})).toBeVisible();
  await expect(page.getByText('Details pending',{exact:true})).toHaveCount(0);
  await expect(page.getByText('00000000001234',{exact:false})).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  if(preview)await page.screenshot({path:preview+'/stark-test-mode-iphone.png'});

  await page.goto('/admin/?view=kiosks');
  await page.emulateMedia({reducedMotion:'reduce'});
  await phoneTest.click();
  await expect(phoneTest).not.toBeChecked();
  const ended=page.getByRole('status').filter({hasText:'Test mode ended'});
  await expect(ended).toContainText('Refresh iPhone from the kiosk screen to see the change');
  await expect(ended).toBeVisible();
  await expect(ended).toHaveCSS('animation-name','none');
  await expect(ended.locator('..')).toHaveCSS('transition-duration','0s');
  if(preview)await page.screenshot({path:preview+'/STARK test mode ended.png',animations:'disabled'});
  await ended.getByRole('button',{name:'Dismiss notification'}).click();
  await expect(ended).toHaveCount(0);
  await expect(showBarcodes).toHaveCount(0);
  await expect(main.getByText('Active',{exact:true})).toBeVisible();
  await page.goto('/kiosk/');
  await expect(page.getByRole('status',{name:'Kiosk activation status'})).toHaveText('Standby');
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
  await expect(page.getByText('Preparing scanner…',{exact:true})).toHaveCount(0);
  testOpen=false;
  await page.clock.fastForward(11000);
  await expect(page.getByRole('status',{name:'Kiosk activation status'})).toHaveText('Standby');
  await expect(page.locator('.barcode-scanner-ready')).toHaveCount(0);
});

test('Admin hides the barcode button and open dialog when the kiosk test expires',async({page})=>{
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
  await trigger.click();
  const dialog=page.getByRole('dialog',{name:'Test barcodes'});
  await expect(dialog).toBeVisible();
  await page.clock.fastForward(61000);
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toHaveCount(0);
  await expect(page.getByRole('switch',{name:'Test mode'})).not.toBeChecked();
});
