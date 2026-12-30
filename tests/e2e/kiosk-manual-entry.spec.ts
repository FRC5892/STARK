import { test,expect } from './kiosk-clock-fixture';
import { type Page } from '@playwright/test';

test.use({hasTouch:true,isMobile:true});

const badgeId='00000000001234';
const manualId='0012344';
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
test(`attendance receipts distinguish check-in and checkout at ${width}px`,async({page})=>{
  const now=new Date();
  await page.clock.install({time:now});
  await page.clock.pauseAt(new Date(now.getTime()+1000));
  await setup(page);
  await page.setViewportSize({width,height:844});
  const viewport=page.viewportSize()!;
  for(const [outcome,label,edge,color] of [
    ['checked_in','Checked in','top','rgb(149, 229, 177)'],
    ['checked_out','Checked out','bottom','rgb(180, 35, 55)'],
  ] as const){
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.unroute('**/api/v1/kiosk/attendance/test');
    await page.route('**/api/v1/kiosk/attendance/test',r=>r.fulfill({json:{outcome,...(outcome==='checked_out'?{creditedTodayMs:8100000}:{})}}));
    await page.keyboard.type('STARK:'+badgeId);
    await page.keyboard.press('Enter');
    const toast=page.locator('.kiosk-attendance-toast[data-outcome='+outcome+']');
    await expect(toast).toContainText(label);
    await expect(toast).toHaveAttribute('data-outcome',outcome);
    const name=toast.getByText('Casey Sample',{exact:true});
    await expect(name).toBeVisible();
    const typography=await toast.evaluate(element=>{
      const style=(selector:string)=>{
        const css=getComputedStyle(element.querySelector(selector)!);
        return {size:parseFloat(css.fontSize),weight:parseInt(css.fontWeight)};
      };
      return {name:style('strong'),status:style('.kiosk-attendance-toast-status'),
        ...(element.querySelector('small b')?{amount:style('small b'),label:style('small span')}:{})};
    });
    expect(typography.name.size).toBeGreaterThan(typography.status.size);
    expect(typography.name.weight).toBeGreaterThan(typography.status.weight);
    if(outcome==='checked_out'){
      await expect(toast.locator('small b')).toHaveText('2.25');
      expect(typography.amount!.weight).toBeGreaterThan(typography.label!.weight);
      expect(typography.name.weight).toBeGreaterThan(typography.amount!.weight);
      expect(typography.name.size).toBeGreaterThan(typography.amount!.size);
    }else await expect(toast.locator('small b')).toHaveCount(0);
    await expect(toast).toHaveCSS('background-color',color);
    await expect(toast).not.toHaveCSS('animation-name','none');
    // Measure the stable, user-visible receipt instead of mutating the DOM
    // and sampling a CSS animation at a particular frame.
    await page.emulateMedia({reducedMotion:'reduce'});
    await expect(toast).toHaveCSS('animation-name','none');
    await expect(toast).toBeInViewport();
    const bounds=(await toast.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x+bounds.width).toBeLessThanOrEqual(viewport.width+1);
    expect(bounds.x+bounds.width/2).toBeCloseTo(viewport.width/2,0);
    if(width===390)expect(bounds.width).toBeCloseTo(viewport.width,0);
    else expect(bounds.width).toBeLessThan(viewport.width);
    if(edge==='top')expect(bounds.y).toBeCloseTo(0,0);
    else expect(bounds.y+bounds.height).toBeCloseTo(viewport.height,0);
    if(previewDir)await page.screenshot({path:previewDir+'/stark-kiosk-'+outcome+'-'+width+'.png'});
    // Advance to the actual exit state and verify the receipt disappears.
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.clock.runFor(2600);
    await expect(toast).toHaveAttribute('data-leaving','true');
    await expect(toast).toHaveCSS('animation-name','kiosk-attendance-exit');
    await page.clock.runFor(400);
    await expect(toast).toHaveCount(0);
  }
});
}

test('rapid scans keep showing confirmed students and drain the buffer in order',async({page})=>{
  const now=new Date();
  await page.clock.install({time:now});
  await page.clock.pauseAt(new Date(now.getTime()+1000));
  await page.emulateMedia({reducedMotion:'reduce'});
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
  const ids=Array.from({length:16},(_,i)=>'0984'+String(320+i));
  try{
    for(const id of ids)await scan(id);
    await expect.poll(()=>sent).toEqual([badgeId,ids[0]]);
    await expect(toast).toContainText('Casey Sample');
    await expect(page.getByText(/wait for saved scans/i)).toHaveCount(0);
  }finally{
    release();
  }
  await expect.poll(()=>sent).toEqual([badgeId,...ids]);
  await expect(toast).toContainText('ID ••••4335');
  await expect(toast).not.toContainText(ids.at(-1)!);
});

test('a stalled badge scan is discarded, never submitted as a shorter ID',async({page})=>{
  const now=new Date();
  await page.clock.install({time:now});
  await page.clock.pauseAt(new Date(now.getTime()+1000));
  const {scans}=await setup(page);
  await page.keyboard.type('STARK:000');
  await page.clock.runFor(1100);
  await page.keyboard.type('00000001234');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Scan interrupted · Scan the badge again')).toBeVisible();
  expect(scans).toHaveLength(0);
  await page.keyboard.type('STARK:'+badgeId);
  await page.keyboard.press('Enter');
  await expect.poll(()=>scans).toHaveLength(1);
  expect(scans[0]).toMatchObject({externalId:badgeId});
});

test('active kiosk receipts prefer the roster name to the masked ID',async({page})=>{
  const id='0984321';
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

test('header layout remains consistent and keypad Reset reloads without losing pairing',async({page})=>{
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
  await expect(page.getByRole('dialog',{name:'Student ID'})).toBeVisible();
  await expect(entry).toHaveValue('1');
  const confirmed=page.waitForEvent('dialog').then(async dialog=>{
    expect(dialog.message()).toContain('discard unsaved changes');
    await dialog.accept();
  });
  await Promise.all([confirmed,page.waitForEvent('framenavigated'),page.keyboard.press('NumpadAdd')]);
  await expect(page.getByText('Classroom demo',{exact:true})).toBeVisible();
  await expect(entry).toHaveCount(0);
});

test('number pad shows digits, corrects a typo, and reviews before recording',async({page})=>{
  const {previewBodies,confirmations}=await setup(page);
  const manualButton=page.getByRole('button',{name:'Scan or use keypad'});
  await expect(manualButton).toBeVisible();
  await expect(page.locator('.kiosk-scan-tile')).toHaveCSS('border-top-width','0px');
  await expect(page.locator('.kiosk-scan-tile')).toHaveCSS('padding-left','0px');
  await expect(manualButton).toHaveCSS('border-top-color','rgb(183, 72, 0)');
  await expect(manualButton).toHaveCSS('outline-style','none');
  await expect(page.getByRole('heading',{name:'Scan a badge'})).toHaveCount(0);
  await expect(page.getByText('Scan a badge or type your student ID',{exact:true})).not.toBeVisible();
  expect(await manualButton.evaluate(button=>{
    const panel=button.closest('.barcode-pilot')!;
    return Math.abs(button.getBoundingClientRect().width-panel.getBoundingClientRect().width);
  })).toBeLessThanOrEqual(1);
  if(previewDir)await page.screenshot({path:previewDir+'/stark-scanner-touch.png'});
  await page.keyboard.press('NumpadEnter');
  expect(previewBodies).toEqual([]);
  for(const digit of manualId.slice(0,-1)+'9')await page.keyboard.press('Numpad'+digit);
  const input=page.getByRole('textbox',{name:'Student ID'});
  await expect(input).toHaveValue(manualId.slice(0,-1)+'9');
  await expect(input).toHaveAttribute('inputmode','numeric');
  const legend=page.locator('#barcode-pilot-hint');
  const dialog=page.getByRole('dialog',{name:'Student ID'});
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate(d=>d.matches(':modal'))).toBe(true);
  await expect(dialog.getByRole('heading',{name:'Student ID',exact:true})).toBeVisible();
  const cells=dialog.locator('.stark-digit-code-box');
  await expect(cells).toHaveCount(7);
  await expect(cells).toHaveText((manualId.slice(0,-1)+'9').split(''));
  const manualControls=dialog.locator('.barcode-manual-actions button');
  for(const button of await manualControls.all())await expect(button).toHaveCSS('min-height','52px');
  const field=dialog.locator('.stark-digit-code-boxes');
  const [hintBox,inputBox,actionsBox]=await Promise.all([legend.boundingBox(),field.boundingBox(),dialog.locator('.barcode-manual-actions').boundingBox()]);
  expect(hintBox!.y-inputBox!.y-inputBox!.height).toBeGreaterThanOrEqual(8);
  expect(hintBox!.y+hintBox!.height).toBeLessThanOrEqual(actionsBox!.y);
  expect(await page.locator('button.kiosk-header-reset').evaluate(button=>{
    const box=button.getBoundingClientRect();
    return !!document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)?.closest('dialog');
  })).toBe(true);
  await expect(legend.locator('.barcode-manual-legend > span > span')).toHaveText(['Backspace','Cancel','Review']);
  await expect(legend.getByRole('img',{name:'Minus'})).toBeVisible();
  await expect(legend.getByRole('img',{name:'Multiply'})).toBeVisible();
  await expect(legend.locator('strong')).toHaveText('Enter');
  for(const width of [320,390,669]){
    await page.setViewportSize({width,height:844});
    const modal=await dialog.boundingBox();
    expect(modal!.width).toBeCloseTo(width,0);
    expect(modal!.height).toBeCloseTo(844,0);
    const boxes=await cells.evaluateAll(elements=>elements.map(cell=>{const b=cell.getBoundingClientRect();return {left:b.left,right:b.right,width:b.width,height:b.height};}));
    expect(boxes.every(box=>box.left>=0&&box.right<=width+1)).toBe(true);
    expect(Math.max(...boxes.map(b=>b.width))-Math.min(...boxes.map(b=>b.width))).toBeLessThanOrEqual(1);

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
  await expect(input).toHaveValue(manualId.slice(0,-1));
  expect(previewBodies).toEqual([]);
  await page.keyboard.press('Numpad4');
  if(previewDir)await page.screenshot({path:previewDir+'/stark-manual-entry.png'});
  await page.keyboard.press('NumpadEnter');
  await expect(page.getByText('Confirm student',{exact:true})).toBeVisible();
  await expect(page.getByText('ID ••••2344',{exact:true})).toBeVisible();
  await expect(legend.locator('.barcode-manual-legend > span > span').last()).toHaveText('Confirm');
  expect(previewBodies).toEqual([{testId,externalId:manualId}]);
  expect(confirmations).toEqual([]);
  await input.dispatchEvent('keydown',{key:'Enter',code:'NumpadEnter',location:3,repeat:true});
  expect(confirmations).toEqual([]);
  if(previewDir)await page.screenshot({path:previewDir+'/stark-manual-confirm.png'});
  await page.keyboard.press('NumpadEnter');
  await expect(page.locator('.kiosk-attendance-toast[data-outcome=checked_in]')).toBeVisible();
  expect(confirmations).toEqual([{requestId,testId,externalId:manualId,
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
    await expect(page.getByRole('heading',{name:'Student ID'})).toBeVisible();
    if(previewDir)await page.screenshot({path:previewDir+'/STARK manual entry without heading.png',animations:'disabled'});
    await page.getByRole('textbox',{name:'Student ID'}).fill(manualId);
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
  await expect(page.locator('.kiosk-attendance-toast[data-outcome=checked_out]')).toBeVisible();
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
  await input.fill(manualId);
  await input.press('Enter');
  await expect(page.getByText('Confirm student',{exact:true})).toBeVisible();
  await input.press('Enter');
  await expect(page.locator('[data-scan-warning=unconfirmed]')).toBeVisible();
  expect(sent.length).toBeGreaterThanOrEqual(1);
  // Standby after reload still reconciles the persisted body with the original UUID and proof.
  reloaded=true;
  await page.reload();
  await expect.poll(()=>sent.length).toBeGreaterThanOrEqual(2);
  for(const body of sent)expect(body).toEqual(sent[0]);
  await expect(page.locator('[data-scan-warning=offline-queued]')).toHaveCount(0);
});

test('full keyboard Backspace erases a digit and invalidates the review',async({page})=>{
  const {previewBodies,confirmations}=await setup(page);
  await page.getByRole('button',{name:'Scan or use keypad'}).click();
  const input=page.getByRole('textbox',{name:'Student ID'});
  await input.fill(manualId);
  await input.press('Enter');
  await expect(page.getByText('Confirm student',{exact:true})).toBeVisible();
  await input.press('End');
  await input.press('Backspace');
  await expect(input).toHaveValue(manualId.slice(0,-1));
  await expect(page.getByText(/\d+ of \d+ digits/)).toHaveCount(0);
  await expect(page.getByText('Confirm student',{exact:true})).toHaveCount(0);
  expect(previewBodies).toEqual([{testId,externalId:manualId}]);
  expect(confirmations).toEqual([]);
  // A wrong-length ID is rejected on the kiosk, without a server request.
  await input.fill(manualId+'9');
  await expect(input).toHaveValue(manualId+'9');
  await expect(input).toHaveAttribute('aria-invalid','true');
  await expect(page.getByText(/too many digits|enter the full id/i)).toHaveCount(0);
  await input.press('Enter');
  await expect(page.getByText('ID must be 7 digits · Try again',{exact:true})).toBeVisible();
  expect(previewBodies).toEqual([{testId,externalId:manualId}]);
  await input.fill('0012349');
  await input.press('Enter');
  await expect(page.getByText('ID ••••2349',{exact:true})).toBeVisible();
  expect(previewBodies).toEqual([{testId,externalId:manualId},{testId,externalId:'0012349'}]);
  expect(confirmations).toEqual([]);
  if(previewDir)await page.screenshot({path:previewDir+'/STARK real badge manual review.png'});
});

test('manual dialog blocks background controls and asks before discarding the draft via keypad reset',async({page})=>{
  await setup(page);
  const navigations:string[]=[];
  page.on('framenavigated',frame=>{if(frame===page.mainFrame())navigations.push(frame.url());});
  const reset=page.getByRole('button',{name:'Reset screen'});
  await reset.focus();
  await page.keyboard.press('Numpad1');
  const input=page.getByRole('textbox',{name:'Student ID'});
  await expect(input).toBeFocused();
  await page.locator('button.kiosk-header-reset').evaluate((button:HTMLElement)=>button.focus());
  await expect(input).toBeFocused();
  expect(await page.locator('button.kiosk-header-reset').evaluate(button=>{
    const box=button.getBoundingClientRect();
    return !!document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)?.closest('dialog');
  })).toBe(true);
  await page.keyboard.press('Numpad2');
  await page.keyboard.press('NumpadSubtract');
  await expect(input).toHaveValue('1');
  let warned=false;
  page.once('dialog',async dialog=>{warned=dialog.message().includes('discard unsaved changes');await dialog.dismiss();});
  await page.keyboard.press('NumpadAdd');
  expect(warned).toBe(true);
  await expect(input).toHaveValue('1');
  expect(navigations).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog',{name:'Student ID'})).toHaveCount(0);
  await expect(reset).toBeVisible();
});

test('older browser without showModal still blocks the kiosk and accepts keypad entry',async({page})=>{
  await page.addInitScript(()=>Object.defineProperty(HTMLDialogElement.prototype,'showModal',{value:undefined}));
  await setup(page);
  await page.getByRole('button',{name:'Scan or use keypad'}).click();
  const dialog=page.getByRole('dialog',{name:'Student ID'});
  const input=dialog.getByRole('textbox',{name:'Student ID'});
  await expect(dialog).toBeVisible();
  await expect(input).toBeFocused();
  await page.locator('button.kiosk-header-reset').evaluate((button:HTMLElement)=>button.focus());
  await expect(input).toBeFocused();
  expect(await page.locator('button.kiosk-header-reset').evaluate(button=>{
    const box=button.getBoundingClientRect();
    return !!document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)?.closest('dialog');
  })).toBe(true);
  await page.keyboard.type(manualId);
  await expect(input).toHaveValue(manualId);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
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
    for(const digit of manualId)await page.keyboard.press('Numpad'+digit);
    await expect(page.getByRole('textbox',{name:'Student ID'})).toHaveValue(manualId);
    await page.keyboard.press('NumpadEnter');
    await expect(page.getByText('Confirm student',{exact:true})).toBeVisible();
    expect(previewBodies).toHaveLength(1);
    expect(confirmations).toHaveLength(0);
    await page.keyboard.press('NumpadEnter');
    await expect(page.locator('.kiosk-attendance-toast[data-outcome=checked_in]')).toBeVisible();
    expect(confirmations).toHaveLength(1);
    await manualButton.focus();
    await expect(manualButton).toHaveCSS('position','static');
    await expect(manualButton).toHaveCSS('outline-style','solid');
    await expect(manualButton).toHaveCSS('outline-color','rgb(241, 245, 250)');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('textbox',{name:'Student ID'})).toBeFocused();
  });
});

test('an unprefixed student barcode is captured in Test mode without a focused field',async({page})=>{
  const {scans,previewBodies}=await setup(page);
  const externalId='0984321';
  await page.getByRole('button',{name:'Reset screen'}).focus();
  await page.keyboard.type(externalId);
  await page.keyboard.press('Enter');
  await expect(page.locator('.kiosk-attendance-toast[data-outcome=checked_out]')).toBeVisible();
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
  // Both modes use seven-digit manual IDs; long sample badges are scanner-only.
  const knownId={test:manualId,live:'0012345'};
  const previews:unknown[]=[], confirms:unknown[]=[];
  await page.route('**/api/v1/kiosk/status',r=>r.fulfill({json:mode==='test'?{
    status:'standby',device:{id:deviceId,label:'Classroom demo',activation:null,test:{id:scopeId,expiresAt:new Date(Date.now()+30*60_000).toISOString()}},
  }:{status:'active',attendanceAvailable:true,device:{id:deviceId,label:'Classroom demo',activation:{id:scopeId}}}}));
  await page.route('**/api/v1/kiosk/attendance/manual/preview',r=>{
    const input=r.request().postDataJSON();previews.push(input);
    return r.fulfill({json:{requestId,studentName:mode==='live'&&input.externalId===knownId[mode]?'Casey Sample':null,
      confirmation:'fixture-proof',expiresAt:new Date(Date.now()+15_000).toISOString()}});
  });
  await page.route('**/api/v1/kiosk/attendance/manual/confirm',r=>{
    confirms.push(r.request().postDataJSON());
    return r.fulfill({json:mode==='test'?{outcome:'checked_in'}:{outcome:'checked_out',detailsPending:false,studentName:'Casey Sample',creditedTodayMs:9000000,missedCheckoutDay:'2026-12-22'}});
  });
  for(const nextMode of ['test','live'] as const){
    mode=nextMode;
    await page.goto('/kiosk/');
    const scanButton=page.getByRole('button',{name:'Scan or use keypad'});
    await expect(scanButton).toBeEnabled();
    await scanButton.click();
    const input=page.getByRole('textbox',{name:'Student ID'});
    if(nextMode==='live'){
      // A sample badge is not a seven-digit manual ID.
      await input.fill(badgeId);
      await input.press('Enter');
      await expect(page.getByText('ID must be 7 digits · Try again',{exact:true})).toBeVisible();
    }
    await input.fill(knownId[nextMode]);
    await input.press('Enter');
    await expect(page.getByText('Confirm student',{exact:true})).toBeVisible();
    await expect(page.locator('.barcode-manual-review').getByText(nextMode==='test'?'ID ••••2344':'Casey Sample',{exact:true})).toBeVisible();
    await expect(page.getByRole('button',{name:'Confirm',exact:true})).toBeVisible();
    await expect(page.getByText(/^Confirm check-/)).toHaveCount(0);
    await expect(page.getByRole('button',{name:/Check in|Check out/})).toHaveCount(0);
    expect(confirms).toHaveLength(nextMode==='test'?0:1);
    if(previewDir)await page.screenshot({path:previewDir+'/stark-manual-review-'+nextMode+'.png',animations:'disabled'});
    await input.press('Enter');
    await expect(page.getByText(nextMode==='test'?'Checked in':'Checked out',{exact:true})).toBeVisible();
    if(nextMode==='live'){
      await expect(page.getByText('Hours today: 2.50',{exact:true})).toBeVisible();
      // An earlier day's open check-in is named at checkout only, by its Central date.
      const warning=page.getByText('Dec 22 · Checkout missed',{exact:true});
      await expect(warning).toBeVisible();
      if(previewDir)await page.screenshot({path:previewDir+'/kiosk-checkout-hours.png',animations:'disabled'});
      for(const [width,height] of [[320,568],[1024,600]]){
        await page.setViewportSize({width,height});
        const lines=await warning.evaluate(element=>{
          const range=document.createRange();range.selectNodeContents(element);
          return range.getClientRects().length;
        });
        expect(lines).toBe(1);
        if(previewDir)await page.screenshot({path:previewDir+'/kiosk-checkout-hours-'+width+'.png',animations:'disabled'});
      }
      await page.setViewportSize({width:390,height:844});
    }else await expect(page.getByText(/Hours today:/)).toHaveCount(0);
    await expect(input).toHaveCount(0);
    // An unknown ID uses the same masked identity and never records on cancel.
    await scanButton.click();
    await input.fill('0984321');
    await input.press('Enter');
    await expect(page.locator('.barcode-manual-review').getByText('ID ••••4321',{exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Cancel',exact:true}).click();
    await expect(input).toHaveCount(0);
  }
  expect(previews).toEqual([{testId:scopeId,externalId:manualId},{testId:scopeId,externalId:'0984321'},
    {activationId:scopeId,externalId:knownId.live},{activationId:scopeId,externalId:'0984321'}]);
  expect(confirms).toEqual([{testId:scopeId,requestId,externalId:manualId,confirmation:'fixture-proof',capturedAt:expect.any(String)},
    {activationId:scopeId,requestId,externalId:knownId.live,confirmation:'fixture-proof',capturedAt:expect.any(String)}]);
});
