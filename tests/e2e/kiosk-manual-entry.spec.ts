import { test,expect,type Page } from '@playwright/test';

test.use({hasTouch:true,isMobile:true});

const badgeId='00000000001234';
const deviceId='98c0a0bc-3bb3-4a4b-b7f8-af9c596ff060';
const testId='72010de8-9229-4a82-9ab2-ee90c14a5f40';
const requestId='4ba7fe64-0f49-4613-94e2-218fee7bf0b3';
const previewDir=process.env.STARK_PREVIEW_DIR;
async function setup(page:Page){
  await page.setViewportSize({width:390,height:844});
  const expiresAt=new Date(Date.now()+30*60_000).toISOString();
  await page.route('**/api/v1/kiosk/status',r=>r.fulfill({json:{
    status:'standby',device:{id:deviceId,label:'Classroom demo',activation:null,test:{id:testId,expiresAt}},
  }}));
  const previewBodies:unknown[]=[], confirmations:unknown[]=[], scans:unknown[]=[];
  await page.route('**/api/v1/kiosk/attendance/manual/preview',async r=>{
    previewBodies.push(r.request().postDataJSON());
    return r.fulfill({json:{requestId,studentName:r.request().postDataJSON().externalId===badgeId?'Casey Sample':null,confirmation:'fixture-confirmation',
      expiresAt:new Date(await page.evaluate(()=>Date.now())+15_000).toISOString()}});
  });
  await page.route('**/api/v1/kiosk/attendance/manual/confirm',r=>{
    confirmations.push(r.request().postDataJSON());
    return r.fulfill({json:{outcome:'checked_in'}});
  });
  await page.route('**/api/v1/kiosk/attendance/test',r=>{
    scans.push(r.request().postDataJSON());
    return r.fulfill({json:{outcome:'checked_out'}});
  });
  await page.goto('/kiosk/');
  await expect(page.getByRole('button',{name:'Scan or use keypad'})).toBeEnabled();
  await expect(page.getByText('Preparing scanner…',{exact:true})).toHaveCount(0);
  await expect(page.getByRole('textbox')).toHaveCount(0);
  return {previewBodies,confirmations,scans};
}

for(const width of [390,900]){
test(`attendance receipts enter and exit at opposite edges at ${width}px`,async({page})=>{
  await setup(page);
  await page.setViewportSize({width,height:844});
  const viewport=page.viewportSize()!;
  for(const [outcome,label,edge,color] of [
    ['checked_in','Checked In','top','rgb(149, 229, 177)'],
    ['checked_out','Checked Out','bottom','rgb(180, 35, 55)'],
  ] as const){
    await page.unroute('**/api/v1/kiosk/attendance/test');
    await page.route('**/api/v1/kiosk/attendance/test',r=>r.fulfill({json:{outcome}}));
    await page.keyboard.type('STARK:'+badgeId);
    await page.keyboard.press('Enter');
    const toast=page.locator('.kiosk-attendance-toast').filter({hasText:label});
    await expect(toast).toHaveAttribute('data-outcome',outcome);
    await expect(toast.getByText('Casey Sample',{exact:true})).toBeVisible();
    await expect(toast).toHaveCSS('background-color',color);
    await expect(toast).toHaveCSS('padding-top',edge==='top'?'36px':'48px');
    await expect(toast).toHaveCSS('padding-bottom',edge==='bottom'?'36px':'48px');
    await expect(toast).toHaveCSS('padding-left',width===390?'8px':'28px');
    await expect(toast).toHaveCSS('padding-right',width===390?'8px':'28px');
    await expect(toast.locator('svg')).toHaveCSS('order',edge==='bottom'?'1':'0');
    const positions=await toast.evaluate(element=>{
      const animation=element.getAnimations()[0];
      animation.pause();
      const bounds=()=>{
        const box=element.getBoundingClientRect();
        return {top:box.top,bottom:box.bottom,left:box.left,width:box.width};
      };
      animation.currentTime=0;
      const start=bounds();
      animation.currentTime=300;
      const shown=bounds();
      // Sample the companion exit animation without a real five-second delay.
      element.setAttribute('data-leaving','true');
      const exit=element.getAnimations()[0];
      exit.pause();
      exit.currentTime=400;
      const end=bounds();
      element.removeAttribute('data-leaving');
      element.getAnimations()[0].currentTime=300;
      return [start,shown,end];
    });
    if(width===390){
      expect(positions[1].width).toBe(viewport.width);
      await expect(toast).toHaveCSS('border-top-left-radius','0px');
      await expect(toast).toHaveCSS('border-bottom-left-radius','0px');
    }else{
      expect(positions[1].width).toBeLessThan(viewport.width);
      expect(positions[1].left+positions[1].width/2).toBeCloseTo(viewport.width/2);
      await expect(toast).toHaveCSS('border-top-left-radius',edge==='bottom'?'24px':'0px');
      await expect(toast).toHaveCSS('border-bottom-left-radius',edge==='top'?'24px':'0px');
    }
    if(edge==='top'){
      expect(positions[1].top).toBeCloseTo(0);
      for(const i of [0,2])expect(positions[i].bottom).toBeLessThanOrEqual(0);
    }else{
      expect(positions[1].bottom).toBeCloseTo(viewport.height);
      for(const i of [0,2])expect(positions[i].top).toBeGreaterThanOrEqual(viewport.height);
    }
    const [arrow,copy,frame]=await Promise.all([toast.locator('svg').boundingBox(),toast.locator('.kiosk-attendance-toast-copy').boundingBox(),toast.boundingBox()]);
    expect(arrow!.x+arrow!.width/2).toBeCloseTo(copy!.x+copy!.width/2,0);
    const gap=edge==='top'?copy!.y-arrow!.y-arrow!.height:arrow!.y-copy!.y-copy!.height;
    const edgeGap=edge==='top'?arrow!.y-frame!.y:frame!.y+frame!.height-arrow!.y-arrow!.height;
    expect(gap).toBeCloseTo(36,0);
    expect(gap).toBeCloseTo(edgeGap,0);
    if(previewDir)await page.screenshot({path:previewDir+'/stark-kiosk-'+outcome+'-'+width+'.png'});
    await toast.click();
    await expect(toast).toHaveCount(0);
  }
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.keyboard.type('STARK:'+badgeId);
  await page.keyboard.press('Enter');
  const toast=page.locator('.kiosk-attendance-toast').filter({hasText:'Checked Out'});
  await expect(toast).toHaveCSS('animation-name','none');
  await expect(toast).toBeInViewport();
});
}

test('rapid scans keep showing confirmed students and drain the buffer in order',async({page})=>{
  await setup(page);
  const sent:string[]=[];
  let release!:()=>void;
  const delayed=new Promise<void>(resolve=>{release=resolve;});
  await page.unroute('**/api/v1/kiosk/attendance/test');
  await page.route('**/api/v1/kiosk/attendance/test',async r=>{
    sent.push(r.request().postDataJSON().externalId);
    if(sent.length===2)await delayed;
    await r.fulfill({json:{outcome:'checked_in'}});
  });
  async function scan(id:string){
    await page.keyboard.type(id);
    await page.keyboard.press('Enter');
  }
  const toast=page.locator('.kiosk-attendance-toast');
  await scan(badgeId);
  await expect(toast).toContainText('Casey Sample');
  const ids=Array.from({length:16},(_,i)=>'00987654'+String(320+i));
  try{
    for(const id of ids)await scan(id);
    await expect.poll(()=>sent).toEqual([badgeId,ids[0]]);
    await expect(toast).toContainText('Casey Sample');
    await expect(page.getByText(/wait for saved requests/i)).toHaveCount(0);
  }finally{
    release();
  }
  await expect.poll(()=>sent).toEqual([badgeId,...ids]);
  await expect(toast).toContainText('ID ••••4335');
  await expect(toast).not.toContainText(ids.at(-1)!);
});

test('active kiosk receipts prefer the roster name to the masked ID',async({page})=>{
  const id='00987654321';
  await page.route('**/api/v1/kiosk/status',r=>r.fulfill({json:{
    status:'active',attendanceAvailable:true,device:{id:deviceId,label:'Classroom demo',activation:{id:testId}},
  }}));
  await page.route('**/api/v1/kiosk/attendance/barcode',r=>r.fulfill({json:{
    outcome:'checked_in',detailsPending:false,studentName:'Casey Sample',
  }}));
  await page.goto('/kiosk/');
  await expect(page.locator('[data-scan-ready="true"]')).toBeVisible();
  await page.keyboard.type(id);
  await page.keyboard.press('Enter');
  const toast=page.locator('.kiosk-attendance-toast');
  await expect(toast.getByText('Casey Sample',{exact:true})).toBeVisible();
  await expect(toast).not.toContainText(/4321/);
});

test('header Refresh preserves entry and Reset reloads without losing pairing',async({page})=>{
  await setup(page);
  await page.setViewportSize({width:320,height:844});
  const header=page.locator('header.stark-heading');
  const refresh=header.getByRole('button',{name:'Refresh kiosk status and roster'});
  const reset=header.getByRole('button',{name:'Reset screen'});
  await expect(refresh).toBeVisible();
  await expect(reset).toBeVisible();
  const boxes=await Promise.all([refresh.boundingBox(),reset.boundingBox()]);
  expect(boxes[0]!.x+boxes[0]!.width).toBeLessThanOrEqual(boxes[1]!.x);
  expect(boxes[1]!.x+boxes[1]!.width).toBeLessThanOrEqual(320);
  const badge=await header.getByLabel('Kiosk activation status').boundingBox();
  const name=await header.getByText('Classroom demo',{exact:true}).boundingBox();
  expect(name!.x+name!.width).toBeLessThanOrEqual(badge!.x);
  expect(Math.abs(name!.y+name!.height/2-badge!.y-badge!.height/2)).toBeLessThanOrEqual(1);
  if(previewDir)await page.screenshot({path:previewDir+'/stark-kiosk-header-phone.png'});
  for(const width of [580,900]){
    await page.setViewportSize({width,height:680});
    const [logo,meta,actions]=await Promise.all([
      header.locator('.kiosk-title-row').boundingBox(),
      header.locator('.kiosk-header-meta').boundingBox(),
      header.locator('.kiosk-header-actions').boundingBox(),
    ]);
    expect(meta!.x).toBeCloseTo(logo!.x,0);
    expect(meta!.y).toBeGreaterThanOrEqual(logo!.y+logo!.height);
    expect(actions!.x).toBeGreaterThanOrEqual(logo!.x+logo!.width);
  }
  if(previewDir)await page.screenshot({path:previewDir+'/stark-kiosk-header-wide.png'});
  await page.setViewportSize({width:320,height:844});
  await page.keyboard.press('Numpad1');
  const entry=page.getByRole('textbox',{name:'Student ID'});
  await expect(entry).toHaveValue('1');
  const status=page.waitForResponse('**/api/v1/kiosk/status');
  await refresh.click();
  await status;
  await expect(entry).toHaveValue('1');
  const confirmed=page.waitForEvent('dialog').then(async dialog=>{
    expect(dialog.message()).toContain('discard unsaved changes');
    await dialog.accept();
  });
  await Promise.all([confirmed,page.waitForEvent('framenavigated'),reset.click()]);
  await expect(page.getByText('Classroom demo',{exact:true})).toBeVisible();
  await expect(entry).toHaveCount(0);
});

test('number pad shows digits, corrects a typo, and reviews before recording',async({page})=>{
  const {previewBodies,confirmations}=await setup(page);
  const manualButton=page.getByRole('button',{name:'Scan or use keypad'});
  await expect(manualButton).toBeVisible();
  await expect(page.getByRole('heading',{name:'Scan a badge'})).toHaveCount(0);
  await expect(page.getByText('Scan a badge or type your student ID',{exact:true})).not.toBeVisible();
  expect(await manualButton.evaluate(button=>{
    const panel=button.closest('.barcode-pilot')!;
    return Math.abs(button.getBoundingClientRect().width-panel.getBoundingClientRect().width);
  })).toBeLessThanOrEqual(1);
  if(previewDir)await page.screenshot({path:previewDir+'/stark-scanner-touch.png'});
  await page.keyboard.press('NumpadEnter');
  expect(previewBodies).toEqual([]);
  for(const digit of badgeId.slice(0,-1)+'9')await page.keyboard.press('Numpad'+digit);
  const input=page.getByRole('textbox',{name:'Student ID'});
  await expect(input).toHaveValue(badgeId.slice(0,-1)+'9');
  await expect(input).toHaveAttribute('inputmode','numeric');
  const legend=page.locator('#barcode-pilot-hint');
  const header=page.locator('.kiosk-shell > header');
  const [hintBox,inputBox,headerBox,actionsBox]=await Promise.all([
    legend.boundingBox(),input.boundingBox(),header.boundingBox(),page.locator('.barcode-manual-actions').boundingBox(),
  ]);
  const label=page.locator('label[for="barcode-pilot-input"]');
  await expect(label).toBeVisible();
  const labelBox=await label.boundingBox();
  const headerGap=labelBox!.y-headerBox!.y-headerBox!.height;
  expect(headerGap).toBeGreaterThanOrEqual(0);
  expect(headerGap).toBeLessThanOrEqual(24);
  expect(inputBox!.y).toBeGreaterThanOrEqual(labelBox!.y+labelBox!.height);
  expect(hintBox!.y-inputBox!.y-inputBox!.height).toBeGreaterThanOrEqual(8);
  expect(hintBox!.y+hintBox!.height).toBeLessThanOrEqual(actionsBox!.y);
  await expect(legend.locator('.barcode-manual-legend > span > span')).toHaveText(['Backspace','Cancel','Review']);
  await expect(legend.getByRole('img',{name:'Minus'})).toBeVisible();
  await expect(legend.getByRole('img',{name:'Multiply'})).toBeVisible();
  await expect(legend.locator('strong')).toHaveText('Enter');
  for(const width of [320,390,669]){
    await page.setViewportSize({width,height:844});
    const pairs=await legend.locator('.barcode-manual-legend > span').evaluateAll(elements=>elements.map(pair=>{
      const [key,label]=Array.from(pair.children).map(child=>child.getBoundingClientRect());
      return {offset:Math.abs(key.y+key.height/2-label.y-label.height/2),left:key.left,right:label.right};
    }));
    for(const {offset,left,right} of pairs){
      expect(offset).toBeLessThanOrEqual(1);
      expect(left).toBeGreaterThanOrEqual(0);
      expect(right).toBeLessThanOrEqual(width);
    }
  }
  await page.setViewportSize({width:390,height:844});
  await expect(page.getByText(/\d+ of \d+ digits/)).toHaveCount(0);
  await page.keyboard.press('NumpadSubtract');
  await expect(input).toHaveValue(badgeId.slice(0,-1));
  expect(previewBodies).toEqual([]);
  await page.keyboard.press('Numpad4');
  if(previewDir)await page.screenshot({path:previewDir+'/stark-manual-entry.png'});
  await page.keyboard.press('NumpadEnter');
  await expect(page.getByText('Confirm student',{exact:true})).toBeVisible();
  await expect(page.getByText('Casey Sample',{exact:true})).toBeVisible();
  await expect(legend.locator('.barcode-manual-legend > span > span').last()).toHaveText('Confirm');
  expect(previewBodies).toEqual([{testId,externalId:badgeId}]);
  expect(confirmations).toEqual([]);
  await input.dispatchEvent('keydown',{key:'Enter',code:'NumpadEnter',location:3,repeat:true});
  expect(confirmations).toEqual([]);
  if(previewDir)await page.screenshot({path:previewDir+'/stark-manual-confirm.png'});
  await page.keyboard.press('NumpadEnter');
  await expect(page.getByText('Checked In',{exact:true})).toBeVisible();
  expect(confirmations).toEqual([{requestId,testId,externalId:badgeId,
    confirmation:'fixture-confirmation',capturedAt:expect.any(String)}]);
  await expect(page.getByRole('textbox',{name:'Student ID'})).toHaveCount(0);
});

test('cancel and expiry write nothing; a prefixed scan still submits in one step',async({page})=>{
  await page.clock.install();
  const {confirmations,scans}=await setup(page);
  const begin=async()=>{
    await page.getByRole('button',{name:'Scan or use keypad'}).click();
    const emptyInput=page.getByRole('textbox',{name:'Student ID'});
    await expect(emptyInput).toBeFocused();
    await expect(emptyInput).toHaveAttribute('placeholder','Student ID');
    await expect(page.getByRole('heading',{name:'Student ID'})).toHaveCount(0);
    if(previewDir)await page.screenshot({path:previewDir+'/STARK manual entry without heading.png',animations:'disabled'});
    await page.getByRole('textbox',{name:'Student ID'}).fill(badgeId);
    await page.getByRole('button',{name:'Review ID'}).click();
    await expect(page.getByText('Confirm student',{exact:true})).toBeVisible();
  };
  await begin();
  await page.getByRole('textbox',{name:'Student ID'}).press('NumpadMultiply');
  await expect(page.getByRole('textbox',{name:'Student ID'})).toHaveCount(0);
  expect(confirmations).toEqual([]);
  await begin();
  await page.clock.fastForward(16_000);
  await expect(page.getByText('Confirmation expired · Enter the ID again',{exact:true})).toBeVisible();
  expect(confirmations).toEqual([]);
  await begin();
  const input=page.getByRole('textbox',{name:'Student ID'});
  await input.focus();
  await page.keyboard.type('STARK:'+badgeId);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Checked Out',{exact:true})).toBeVisible();
  expect(confirmations).toEqual([]);
  expect(scans).toHaveLength(1);
});

test('a lost manual receipt retries the same saved request after reload',async({page})=>{
  await setup(page);
  await page.setViewportSize({width:1024,height:680});
  let reloaded=false;
  const sent:unknown[]=[];
  await page.route('**/api/v1/kiosk/status',r=>r.fulfill({json:{
    status:'standby',device:{id:deviceId,label:'Classroom demo',activation:null},
  }}));
  await page.route('**/api/v1/kiosk/attendance/manual/confirm',r=>{
    sent.push(r.request().postDataJSON());
    return reloaded?r.fulfill({json:{outcome:'checked_in'}}):r.abort();
  });
  const input=page.getByRole('textbox',{name:'Student ID'});
  await page.getByRole('button',{name:'Scan or use keypad'}).click();
  await input.fill(badgeId);
  await input.press('Enter');
  await expect(page.getByText('Confirm student',{exact:true})).toBeVisible();
  await input.press('Enter');
  await expect(page.getByText('Request not confirmed · Retry when connected',{exact:true})).toBeVisible();
  expect(sent.length).toBeGreaterThanOrEqual(1);
  // Standby after reload still reconciles the persisted body with the original UUID and proof.
  reloaded=true;
  await page.reload();
  await expect.poll(()=>sent.length).toBeGreaterThanOrEqual(2);
  for(const body of sent)expect(body).toEqual(sent[0]);
  await expect(page.getByText('Saved scans are waiting for the original kiosk connection',{exact:true})).toHaveCount(0);
});

test('full keyboard Backspace erases a digit and invalidates the review',async({page})=>{
  const {previewBodies,confirmations}=await setup(page);
  await page.getByRole('button',{name:'Scan or use keypad'}).click();
  const input=page.getByRole('textbox',{name:'Student ID'});
  await input.fill(badgeId);
  await input.press('Enter');
  await expect(page.getByText('Confirm student',{exact:true})).toBeVisible();
  await input.press('End');
  await input.press('Backspace');
  await expect(input).toHaveValue(badgeId.slice(0,-1));
  await expect(page.getByText(/\d+ of \d+ digits/)).toHaveCount(0);
  await expect(page.getByText('Confirm student',{exact:true})).toHaveCount(0);
  expect(previewBodies).toEqual([{testId,externalId:badgeId}]);
  expect(confirmations).toEqual([]);
  await input.fill(badgeId+'9');
  await expect(input).toHaveValue(badgeId+'9');
  await expect(page.getByText(/too many digits|enter the full id/i)).toHaveCount(0);
  await input.press('Enter');
  await expect(page.getByText('ID ••••2349',{exact:true})).toBeVisible();
  expect(previewBodies).toEqual([{testId,externalId:badgeId},{testId,externalId:badgeId+'9'}]);
  expect(confirmations).toEqual([]);
  if(previewDir)await page.screenshot({path:previewDir+'/STARK real badge manual review.png'});
});

test('top refresh keeps the focused draft, reset asks before discarding it',async({page})=>{
  await setup(page);
  const navigations:string[]=[];
  page.on('framenavigated',frame=>{if(frame===page.mainFrame())navigations.push(frame.url());});
  const reset=page.getByRole('button',{name:'Reset screen'});
  await reset.focus();
  await page.keyboard.press('Numpad1');
  const input=page.getByRole('textbox',{name:'Student ID'});
  await expect(input).toBeFocused();
  await reset.focus();
  await page.keyboard.press('Numpad2');
  await expect(input).toBeFocused();
  await page.keyboard.press('NumpadSubtract');
  await expect(input).toHaveValue('1');
  await Promise.all([
    page.waitForResponse(r=>r.url().endsWith('/api/v1/kiosk/status')),
    page.getByRole('button',{name:'Refresh kiosk status and roster'}).click()
  ]);
  await expect(input).toHaveValue('1');
  await expect(input).toBeFocused();
  expect(navigations).toEqual([]);
  let warned=false;
  page.once('dialog',async dialog=>{warned=dialog.message().includes('discard unsaved changes');await dialog.dismiss();});
  await page.getByRole('button',{name:'Reset screen'}).click();
  expect(warned).toBe(true);
  await expect(input).toHaveValue('1');
  expect(navigations).toEqual([]);
});

test.describe('non-touch keypad kiosk',()=>{
  test.use({hasTouch:false,isMobile:false});
  test('shows a typing hint and needs no click or focus change',async({page})=>{
    const {previewBodies,confirmations}=await setup(page);
    const hint=page.getByText('Scan a badge or type your student ID',{exact:true});
    await expect(hint).toBeVisible();
    const manualButton=page.getByRole('button',{name:'Scan or use keypad'});
    await expect(manualButton).toHaveCSS('position','absolute');
    if(previewDir)await page.screenshot({path:previewDir+'/stark-scanner-keypad.png'});
    await page.getByRole('button',{name:'Reset screen'}).focus();
    for(const digit of badgeId)await page.keyboard.press('Numpad'+digit);
    await expect(page.getByRole('textbox',{name:'Student ID'})).toHaveValue(badgeId);
    await page.keyboard.press('NumpadEnter');
    await expect(page.getByText('Confirm student',{exact:true})).toBeVisible();
    expect(previewBodies).toHaveLength(1);
    expect(confirmations).toHaveLength(0);
    await page.keyboard.press('NumpadEnter');
    await expect(page.getByText('Checked In',{exact:true})).toBeVisible();
    expect(confirmations).toHaveLength(1);
    await manualButton.focus();
    await expect(manualButton).toHaveCSS('position','static');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('textbox',{name:'Student ID'})).toBeFocused();
  });
});

test('an unprefixed student barcode is captured in Test mode without a focused field',async({page})=>{
  const {scans,previewBodies}=await setup(page);
  const externalId='00987654321';
  await page.getByRole('button',{name:'Reset screen'}).focus();
  await page.keyboard.type(externalId);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Checked Out',{exact:true})).toBeVisible();
  await expect(page.locator('.kiosk-attendance-toast')).toContainText('ID ••••4321');
  await expect(page.locator('.kiosk-attendance-toast')).not.toContainText(externalId);
  expect(scans).toEqual([{testId,externalId,requestId:expect.any(String),capturedAt:expect.any(String)}]);
  expect(previewBodies).toEqual([]);
  await expect(page.getByRole('textbox')).toHaveCount(0);
});

test('official and Test keypad review the same identity and confirm without choosing an action',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const scopeId=testId;
  let mode:'test'|'live'='test';
  const previews:unknown[]=[], confirms:unknown[]=[];
  await page.route('**/api/v1/kiosk/status',r=>r.fulfill({json:mode==='test'?{
    status:'standby',device:{id:deviceId,label:'Classroom demo',activation:null,test:{id:scopeId,expiresAt:new Date(Date.now()+30*60_000).toISOString()}},
  }:{status:'active',attendanceAvailable:true,device:{id:deviceId,label:'Classroom demo',activation:{id:scopeId}}}}));
  await page.route('**/api/v1/kiosk/attendance/manual/preview',r=>{
    const input=r.request().postDataJSON();previews.push(input);
    return r.fulfill({json:{requestId,studentName:input.externalId===badgeId?'Casey Sample':null,
      confirmation:'fixture-proof',expiresAt:new Date(Date.now()+15_000).toISOString()}});
  });
  await page.route('**/api/v1/kiosk/attendance/manual/confirm',r=>{
    confirms.push(r.request().postDataJSON());
    return r.fulfill({json:mode==='test'?{outcome:'checked_in'}:{outcome:'checked_out',detailsPending:false,studentName:'Casey Sample'}});
  });
  for(const nextMode of ['test','live'] as const){
    mode=nextMode;
    await page.goto('/kiosk/');
    const scanButton=page.getByRole('button',{name:'Scan or use keypad'});
    await expect(scanButton).toBeEnabled();
    await scanButton.click();
    const input=page.getByRole('textbox',{name:'Student ID'});
    await input.fill(badgeId);
    await input.press('Enter');
    await expect(page.getByText('Confirm student',{exact:true})).toBeVisible();
    await expect(page.locator('.barcode-manual-review').getByText('Casey Sample',{exact:true})).toBeVisible();
    await expect(page.getByRole('button',{name:'Confirm',exact:true})).toBeVisible();
    await expect(page.getByText(/^Confirm check-/)).toHaveCount(0);
    await expect(page.getByRole('button',{name:/Check in|Check out/})).toHaveCount(0);
    expect(confirms).toHaveLength(nextMode==='test'?0:1);
    if(previewDir)await page.screenshot({path:previewDir+'/stark-manual-review-'+nextMode+'.png',animations:'disabled'});
    await input.press('Enter');
    await expect(page.getByText(nextMode==='test'?'Checked In':'Checked Out',{exact:true})).toBeVisible();
    await expect(input).toHaveCount(0);
    // An unknown ID uses the same masked identity and never records on cancel.
    await scanButton.click();
    await input.fill('00987654321');
    await input.press('Enter');
    await expect(page.locator('.barcode-manual-review').getByText('ID ••••4321',{exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Cancel',exact:true}).click();
    await expect(input).toHaveCount(0);
  }
  expect(previews).toEqual([{testId:scopeId,externalId:badgeId},{testId:scopeId,externalId:'00987654321'},
    {activationId:scopeId,externalId:badgeId},{activationId:scopeId,externalId:'00987654321'}]);
  expect(confirms).toEqual([{testId:scopeId,requestId,externalId:badgeId,confirmation:'fixture-proof',capturedAt:expect.any(String)},
    {activationId:scopeId,requestId,externalId:badgeId,confirmation:'fixture-proof',capturedAt:expect.any(String)}]);
});
