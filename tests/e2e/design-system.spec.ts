import { test,expect,type Locator } from '@playwright/test';

async function controlStyle(control:Locator) {
  await expect(control).toBeVisible();
  return control.evaluate(el=>{
    const s=getComputedStyle(el);
    return [s.fontFamily,s.fontSize,s.fontWeight,s.lineHeight,s.minHeight,s.borderRadius,s.padding,s.backgroundColor,s.color,s.borderColor];
  });
}
for(const width of [320,951]) {
  test(`dark surfaces and semantic control colors agree at ${width}px`,async({page})=>{
    await page.setViewportSize({width,height:720});
    await page.emulateMedia({colorScheme:'dark'});
    await page.route('**/api/v1/auth/me',route=>route.fulfill({status:401,json:{error:'not_authenticated'}}));
    let active=false;
    await page.route('**/api/v1/kiosk/status',route=>route.fulfill({json:active?{status:'active',device:{label:'Synthetic Pi',activation:{id:'activation'}}}:{status:'unpaired'}}));
    await page.goto('/admin/');
    const adminPrimary=await controlStyle(page.getByRole('button',{name:'Sign in with Google'}));
    const adminReload=await controlStyle(page.getByRole('button',{name:'Reload app'}));
    await page.goto('/kiosk/');
    const pair=page.getByRole('button',{name:'Generate pairing code'});
    await expect(pair).toHaveCSS('background-color','rgb(183, 72, 0)');
    await expect(pair).toHaveCSS('color','rgb(255, 255, 255)');
    const kioskPrimary=await controlStyle(pair);
    expect(kioskPrimary.slice(-3)).toEqual(adminPrimary.slice(-3));
    const reload=page.getByRole('button',{name:'Reload app'});
    await expect(reload).toBeEnabled();
    expect(await controlStyle(reload)).toEqual(adminReload);
    await expect(reload).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    await expect(reload).toHaveAttribute('title','Reload app');
    const titleBox=await page.getByRole('heading',{name:'STARK Kiosk',level:1}).boundingBox();
    const reloadBox=await reload.boundingBox();
    expect(titleBox).not.toBeNull();
    expect(reloadBox).not.toBeNull();
    expect(reloadBox!.width).toBe(44);
    expect(reloadBox!.height).toBe(44);
    expect(reloadBox!.x).toBeGreaterThanOrEqual(titleBox!.x+titleBox!.width);
    const headerBox=await page.locator('.kiosk-shell header').boundingBox();
    expect(reloadBox!.y).toBeCloseTo(headerBox!.y,0);
    // Confirm the ordinary secondary control still uses the shared filled surface.
    active=true;
    await page.reload();
    const badge=page.getByRole('status',{name:'Kiosk activation status'});
    await expect(badge).toHaveText('Active');
    await expect(badge).toHaveCSS('background-color','rgb(149, 229, 177)');
    await expect(badge).toHaveCSS('color','rgb(17, 25, 35)');
    const activeTitle=await page.getByRole('heading',{name:'STARK Kiosk',level:1}).boundingBox();
    const activeBadge=await badge.boundingBox();
    expect(activeBadge && activeTitle).toBeTruthy();
    if(width>320) {
      expect(activeBadge!.x).toBeGreaterThanOrEqual(activeTitle!.x+activeTitle!.width);
      expect(Math.abs(activeBadge!.y+activeBadge!.height/2-activeTitle!.y-activeTitle!.height/2)).toBeLessThanOrEqual(1);
    }
    expect(activeBadge!.x+activeBadge!.width).toBeLessThanOrEqual(reloadBox!.x);
    const kioskSecondary=page.getByRole('button',{name:'Refresh kiosk status and roster'});
    await expect(kioskSecondary).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    await expect(page.getByRole('button',{name:'Reset screen'})).toBeVisible();
    const title=await page.getByRole('heading',{name:'STARK Kiosk',level:1}).evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
    const prompt=await page.getByRole('heading',{name:'Attendance kiosk',level:2}).evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
    expect(prompt).toBeGreaterThan(title);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.goto('/enrollment/');
    await expect(page.locator('.stark-ui')).toHaveCSS('background-color','rgb(17, 25, 35)');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}
test('kiosk remains dark under light preference while other pages follow it',async({page})=>{
  await page.emulateMedia({colorScheme:'light'});
  for(const entry of ['admin','kiosk','enrollment']){
    await page.goto('/'+entry+'/');
    const background=entry==='kiosk'?'rgb(17, 25, 35)':'rgb(244, 246, 249)';
    const brand=entry==='kiosk'?'rgb(255, 121, 0)':'rgb(158, 59, 0)';
    await expect(page.locator('.stark-ui')).toHaveCSS('background-color',background);
    await expect(page.locator('.stark-brand')).toHaveCSS('color',brand);
  }
});

test('kiosk header badge follows activation and removes green on a failed status check',async({page})=>{
  let state:'active'|'standby'|'unavailable'|'portal'|'invalid'|'network'='active';
  await page.route('**/api/v1/kiosk/status',route=>{
    if(state==='unavailable')return route.fulfill({status:503,json:{error:'unavailable'}});
    if(state==='portal')return route.fulfill({contentType:'text/html',body:'<h1>Wi-Fi sign in</h1>'});
    if(state==='invalid')return route.fulfill({json:{status:'active'}});
    if(state==='network')return route.abort('internetdisconnected');
    return route.fulfill({json:{status:state,device:{label:'Synthetic Pi',activation:state==='active'?{id:'activation'}:null}}});
  });
  await page.goto('/kiosk/');
  const badge=page.getByRole('status',{name:'Kiosk activation status'});
  await expect(badge).toHaveText('Active');
  state='standby';
  await page.getByRole('button',{name:'Refresh kiosk status and roster'}).click();
  await expect(badge).toHaveText('Standby');
  await expect(badge).toHaveCSS('background-color','rgb(255, 208, 134)');
  state='unavailable';
  await page.getByRole('button',{name:'Refresh kiosk status and roster'}).click();
  await expect(badge).toHaveText('Unavailable');
  await expect(badge).toHaveCSS('background-color','rgb(255, 180, 189)');
  for(const failure of ['portal','invalid','network'] as const) {
    state=failure;
    await page.getByRole('button',{name:'Retry connection'}).click();
    await expect(page.getByRole('button',{name:'Retry connection'})).toBeEnabled();
    await expect(badge).toHaveText('Offline');
    await expect(page.getByRole('button',{name:'Reload app'})).toBeDisabled();
  }
  state='active';
  await page.getByRole('button',{name:'Retry connection'}).click();
  await expect(badge).toHaveText('Active');
});

test('kiosk immediately goes offline and verifies STARK before becoming active on reconnect',async({page})=>{
  await page.clock.install();
  let requests=0;
  let release!:()=>void;
  const reconnect=new Promise<void>(resolve=>{release=resolve;});
  await page.route('**/api/v1/kiosk/status',async route=>{
    requests++;
    if(requests>1)await reconnect;
    await route.fulfill({json:{status:'active',device:{label:'Synthetic Pi',activation:{id:'activation'}}}});
  });
  await page.goto('/kiosk/');
  const badge=page.getByRole('status',{name:'Kiosk activation status'});
  await expect(badge).toHaveText('Active');
  await page.context().setOffline(true);
  await expect(badge).toHaveText('Offline');
  await expect(page.getByRole('button',{name:'Reload app'})).toBeDisabled();
  await page.clock.fastForward(5*60_000+1000);
  expect(requests).toBe(1);
  await page.context().setOffline(false);
  await expect(badge).toHaveText('Checking');
  await expect.poll(()=>requests).toBe(2);
  release();
  await expect(badge).toHaveText('Active');
  expect(requests).toBe(2);
});

test('Admin and Kiosk controls grow together at a larger default text size',async({page})=>{
  await page.setViewportSize({width:390,height:800});
  await page.route('**/api/v1/auth/me',route=>route.fulfill({status:401,json:{error:'not_authenticated'}}));
  await page.route('**/api/v1/kiosk/status',route=>route.fulfill({json:{status:'unpaired'}}));
  for(const entry of [
    {path:'/admin/',primary:'Sign in with Google'},
    {path:'/kiosk/',primary:'Generate pairing code'},
  ]){
    await page.goto(entry.path);
    await page.evaluate(()=>{document.documentElement.style.fontSize='125%';});
    const primary=page.getByRole('button',{name:entry.primary});
    if(entry.path==='/kiosk/')await expect(primary).toHaveCSS('min-height','55px');
    else await expect(primary).toHaveCSS('font-size','17.5px');
    const reload=page.getByRole('button',{name:'Reload app'});
    await expect(reload).toHaveCSS('height','55px');
    await expect(reload).toHaveCSS('width','55px');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  }
});

test('Kiosk keeps usable controls and layout without enhanced sizing rules',async({page})=>{
  await page.setViewportSize({width:320,height:640});
  await page.route('**/api/v1/kiosk/status',route=>route.fulfill({json:{status:'unpaired'}}));
  await page.goto('/kiosk/');
  const pair=page.getByRole('button',{name:'Generate pairing code'});
  await expect(pair).toBeVisible();
  // Exercise the authored fallback in Chromium; this is not old-device certification.
  const removed=await page.evaluate(()=>{
    let count=0;
    for(const sheet of document.styleSheets){
      for(let i=sheet.cssRules.length-1;i>=0;i--){
        const rule=sheet.cssRules[i];
        if(rule instanceof CSSSupportsRule&&/(?:clamp\(|max\(|:focus-visible)/.test(rule.conditionText)){
          sheet.deleteRule(i);count++;
        }
      }
    }
    return count;
  });
  expect(removed).toBeGreaterThan(0);
  const reload=page.getByRole('button',{name:'Reload app'});
  await expect(pair).toHaveCSS('min-height','44px');
  await expect(reload).toHaveCSS('width','44px');
  await expect(reload).toHaveCSS('height','44px');
  await expect(page.locator('.kiosk-shell')).toHaveCSS('padding-left','16px');
  await page.keyboard.press('Tab');
  await expect(reload).toBeFocused();
  await expect(reload).toHaveCSS('outline-style','solid');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('Admin and kiosk use the same header detail type and badge spacing',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({colorScheme:'dark'});
  await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user:{
    id:'synthetic-admin',displayName:'Casey Sample',email:'casey@example.test',role:'SYSTEM_ADMIN',active:true,bound:true,
  }}}));
  await page.route('**/api/v1/admin/users',r=>r.fulfill({json:{users:[]}}));
  await page.route('**/api/v1/kiosk/status',r=>r.fulfill({json:{
    status:'active',device:{label:'Classroom kiosk',activation:{id:'activation'}},
  }}));
  const props=(item:Locator,fields:string[])=>item.evaluate((el,keys)=>keys.map(k=>getComputedStyle(el).getPropertyValue(k)),fields);
  const textStyle=['font-family','font-size','font-weight','line-height','color'];
  const pillStyle=['border-radius','padding','font-size','font-weight','line-height'];
  await page.goto('/admin/?view=admins');
  const admin=page.locator('.admin-heading');
  const adminName=admin.getByText('Casey Sample',{exact:true});
  const adminRole=admin.getByText('System Admin',{exact:true});
  await expect(adminName).toHaveClass(/stark-header-subheading/);
  await expect(adminRole).toHaveClass(/stark-header-pill/);
  const distanceBelowTitle=async (header:Locator,name:Locator)=>{
    const title=await header.getByRole('heading',{level:1}).boundingBox();
    const detail=await name.boundingBox();
    return detail!.y-title!.y-title!.height;
  };
  const adminGap=await distanceBelowTitle(admin,adminName);
  const nameTokens=await props(adminName,textStyle);
  const pillTokens=await props(adminRole,pillStyle);
  const preview=process.env.STARK_PREVIEW_DIR;
  if(preview)await admin.screenshot({path:preview+'/STARK Admin header shared style.png'});
  await page.goto('/kiosk/');
  const kiosk=page.locator('.kiosk-shell > header');
  const kioskName=kiosk.getByText('Classroom kiosk',{exact:true});
  const kioskStatus=kiosk.getByRole('status',{name:'Kiosk activation status'});
  await expect(kioskName).toHaveClass(/stark-header-subheading/);
  await expect(kioskStatus).toHaveClass(/stark-header-pill/);
  expect(await props(kioskName,textStyle)).toEqual(nameTokens);
  expect(Math.abs(await distanceBelowTitle(kiosk,kioskName)-adminGap)).toBeLessThanOrEqual(3);
  expect(await props(kioskStatus,pillStyle)).toEqual(pillTokens);
  if(preview)await kiosk.screenshot({path:preview+'/STARK Kiosk header shared style.png'});
});
