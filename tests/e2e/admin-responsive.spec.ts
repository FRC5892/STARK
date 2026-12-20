import { test, expect, type Page } from '@playwright/test';

const email = 'synthetic-'+'x'.repeat(55)+'@gmail.com';
const admin = {id:'admin',email,displayName:'Synthetic Administrator',role:'SYSTEM_ADMIN',active:true,bound:true};
const mentor = {id:'mentor',email:'synthetic-mentor@gmail.com',displayName:null,role:'MENTOR',active:true,bound:true};
const pending = {id:'pending',email:'mentor-pending@example.com',displayName:null,role:'MENTOR',active:true,bound:false};
const audit = {id:'audit',actorId:admin.id,targetUserId:mentor.id,action:'USER_ROLE_MENTOR_TO_SYSTEM_ADMIN',occurredAt:'2026-12-17T06:00:00Z'};

async function assertReadable(page:Page) {
  const contrast = await page.locator('.admin-shell').evaluate(main => {
    function channels(value:string) {
      return (value.match(/[\d.]+/g)||[]).map(Number);
    }
    function luminance(values:number[]) {
      const rgb=values.slice(0,3).map(n=>{const v=n/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;});
      return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;
    }
    const checks = [...main.querySelectorAll('h1,h2,h3,p,small,strong,label,input:not([type=checkbox]),select,button,dt,dd,a,.stark-brand,.admin-identity-name,.admin-role-badge')].filter(el=>
      (el as HTMLElement).offsetWidth>0 && (el as HTMLElement).offsetHeight>0 && !el.matches(':disabled'));
    return checks.map(el=>{
      const color=channels(getComputedStyle(el).color);
      let background:number[]=[];
      for(let node:Element|null=el;node;node=node.parentElement){
        const bg=channels(getComputedStyle(node).backgroundColor);
        if(bg.length===3 || bg[3]===1){background=bg;break;}
      }
      const l1=luminance(color),l2=luminance(background);
      return {tag:el.tagName,text:el.textContent?.slice(0,40),ratio:(Math.max(l1,l2)+.05)/(Math.min(l1,l2)+.05)};
    });
  });
  expect(contrast.length).toBeGreaterThan(10);
  for(const c of contrast) expect(c.ratio,c.tag+' '+c.text).toBeGreaterThanOrEqual(4.5);
}
for(const colorScheme of ['light','dark'] as const) {
  for(const width of [320,390,650,768,951,1280]) {
    test(`admin uses readable ${colorScheme} layout at ${width}px`,async ({page})=>{
      await page.setViewportSize({width,height:844});
      await page.emulateMedia({colorScheme});
      let users=[admin,mentor,pending];
      await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:admin}}));
      await page.route('**/api/v1/admin/users',route=>route.fulfill({json:{users}}));
      await page.route('**/api/v1/admin/users/mentor',async route=>{
        expect(route.request().method()).toBe('PATCH');
        expect(route.request().postDataJSON()).toEqual({role:'SYSTEM_ADMIN',active:true});
        users=[admin,{...mentor,role:'SYSTEM_ADMIN'},pending];
        await route.fulfill({json:{user:users[1]}});
      });
      await page.route('**/api/v1/admin/security-logs',route=>route.fulfill({json:{logs:[audit]}}));
      await page.goto('/admin/');
      const tabHeading=page.getByRole('heading',{name:'Users',level:2,exact:true});
      await expect(tabHeading).toHaveCSS('clip-path','inset(50%)');
      const tabActions=page.getByRole('group',{name:'User actions'});
      await expect.poll(async()=>{
        const [add,refresh,toolbar]=await Promise.all([
          tabActions.getByRole('button',{name:'Add user'}).boundingBox(),
          tabActions.getByRole('button',{name:'Refresh'}).boundingBox(),
          tabActions.boundingBox(),
        ]);
        if(!add||!refresh||!toolbar)return false;
        const center=(box:{y:number;height:number})=>box.y+box.height/2;
        return refresh.x>=add.x+add.width &&
          Math.abs(add.x-toolbar.x)<=1 &&
          Math.abs(refresh.x+refresh.width-toolbar.x-toolbar.width)<=1 &&
          Math.abs(center(add)-center(refresh))<=1;
      }).toBe(true);
      const titleBox=await page.getByRole('heading',{name:'STARK Admin',level:1}).boundingBox();
      const reloadBox=await page.getByRole('button',{name:'Reload app'}).boundingBox();
      const logoutBox=await page.getByRole('button',{name:'Sign out'}).boundingBox();
      const headerBox=await page.locator('.admin-heading').boundingBox();
      const identity=page.locator('.admin-identity');
      const name=identity.getByText(admin.displayName,{exact:true});
      const roleBadge=identity.getByText('System',{exact:true});
      await expect(name).toBeVisible();
      await expect(roleBadge).toHaveClass(/rt-Badge/);
      await expect(identity).not.toContainText('Signed in as');
      const [nameBox,badgeBox]=await Promise.all([name.boundingBox(),roleBadge.boundingBox()]);
      expect(badgeBox!.x).toBeGreaterThan(nameBox!.x+nameBox!.width);
      expect(Math.abs(badgeBox!.y+badgeBox!.height/2-nameBox!.y-nameBox!.height/2)).toBeLessThanOrEqual(1);
      const identityBox=await identity.boundingBox();
      expect(titleBox && reloadBox && logoutBox && headerBox && identityBox).toBeTruthy();
      for(const box of [reloadBox!,logoutBox!]) {
        expect(box.width).toBeGreaterThanOrEqual(24);
        expect(box.height).toBeGreaterThanOrEqual(24);
        expect(Math.abs(box.y+box.height/2-titleBox!.y-titleBox!.height/2)).toBeLessThanOrEqual(1);
      }
      expect(reloadBox!.x).toBeGreaterThanOrEqual(titleBox!.x+titleBox!.width);
      expect(logoutBox!.x).toBeGreaterThanOrEqual(reloadBox!.x+reloadBox!.width);
      expect(Math.abs(logoutBox!.x+logoutBox!.width-headerBox!.x-headerBox!.width)).toBeLessThanOrEqual(6);
      expect(identityBox!.y).toBeGreaterThanOrEqual(logoutBox!.y+logoutBox!.height);
      const compact=width<700;
      const accounts=page.getByRole(compact?'list':'table',{name:'User accounts'});
      const ownRow=accounts.locator('[data-account-record]').filter({hasText:admin.email});
      await expect(ownRow.getByText('You',{exact:true})).toHaveCount(0);
      await expect(ownRow.getByRole('radiogroup',{name:'Account status'})).toHaveCount(0);
      await expect(ownRow.getByText(admin.displayName,{exact:true})).toBeVisible();
      await expect(ownRow.getByText('System',{exact:true})).toBeVisible();
      await expect(ownRow.getByText('Active',{exact:true})).toHaveClass(/rt-Badge/);
      if(compact){
        const [identity,edit,role,status,name,email]=await Promise.all([
          ownRow.locator('.staff-identity').boundingBox(),
          ownRow.getByRole('button',{name:'Edit '+admin.email}).boundingBox(),
          ownRow.getByText('System',{exact:true}).boundingBox(),
          ownRow.getByText('Active',{exact:true}).boundingBox(),
          ownRow.getByText(admin.displayName,{exact:true}).boundingBox(),
          ownRow.getByText(admin.email,{exact:true}).boundingBox(),
        ]);
        expect(identity && edit && role && status && name && email).toBeTruthy();
        expect(Math.abs(status!.y-identity!.y)).toBeLessThanOrEqual(1);
        expect(status!.x).toBeGreaterThanOrEqual(identity!.x+identity!.width);
        expect(edit!.y).toBeGreaterThanOrEqual(status!.y+status!.height);
        expect(Math.abs(edit!.y+edit!.height-identity!.y-identity!.height)).toBeLessThanOrEqual(1);
        expect(Math.abs(edit!.x+edit!.width-status!.x-status!.width)).toBeLessThanOrEqual(1);
        expect(Math.abs((email!.y-name!.y-name!.height)-(role!.y-email!.y-email!.height))).toBeLessThanOrEqual(1);
        const lineHeight=(label:string)=>ownRow.getByText(label,{exact:true}).evaluate(el=>getComputedStyle(el).lineHeight);
        expect(await lineHeight(admin.email)).toBe(await lineHeight('System'));
        const pendingRow=accounts.locator('[data-account-record="pending"]');
        await expect(pendingRow.getByText('Pending',{exact:true})).toHaveAttribute('title','Awaiting first sign-in');
        expect(await pendingRow.evaluate(el=>el.scrollWidth)).toBeLessThanOrEqual((await pendingRow.boundingBox())!.width+1);
      }else{
        await expect(accounts.getByRole('columnheader')).toHaveText(['Account','Role','Status','Actions']);
        for(const label of [
          accounts.getByRole('columnheader',{name:'Actions'}),
          ownRow.getByRole('cell',{name:'System',exact:true}),
          ownRow.getByRole('button',{name:'Edit '+admin.email}),
        ]){
          expect(await label.evaluate(el=>{
            const text=el.querySelector('span')??el;
            const range=document.createRange();
            range.selectNodeContents(text);
            return range.getClientRects().length;
          })).toBe(1);
        }
        const centers=await Promise.all([
          ownRow.getByText('System',{exact:true}),ownRow.getByText('Active',{exact:true}),
          ownRow.getByRole('button',{name:'Edit '+admin.email}),
        ].map(async locator=>{
          const box=await locator.boundingBox();
          return box!.y+box!.height/2;
        }));
        expect(Math.max(...centers)-Math.min(...centers)).toBeLessThanOrEqual(2);
      }
      const capture=process.env.STARK_PREVIEW_DIR&&[320,390,768].includes(width)&&colorScheme==='dark';
      if(capture)await accounts.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Radix User accounts '+width+'.png'});
      await ownRow.getByRole('button',{name:'Edit '+admin.email}).click();
      const edit=page.getByRole('dialog',{name:'Edit user'});
      const access=edit.getByRole('radiogroup',{name:'Account status'});
      const active=access.getByRole('radio',{name:'Active',exact:true});
      const disabled=access.getByRole('radio',{name:'Disabled',exact:true});
      const saveAccess=edit.getByRole('button',{name:'Save'});
      await expect(active).toBeChecked();
      await expect(saveAccess).toBeDisabled();
      await active.press('ArrowLeft');
      await expect(disabled).toBeFocused();
      await expect(active).toBeChecked();
      await page.keyboard.press('Space');
      await expect(disabled).toBeChecked();
      await expect(saveAccess).toBeEnabled();
      await edit.getByRole('button',{name:'Cancel'}).click();
      await expect(edit).toHaveCount(0);
      await expect(ownRow.getByText('Active',{exact:true})).toBeVisible();
      await page.getByRole('button',{name:'Edit '+pending.email}).click();
      await expect(active).toBeChecked();
      await expect(edit.getByText('Pending',{exact:true})).toHaveCount(0);
      await expect(disabled).toBeVisible();
      const [dialogBounds,toggleBounds]=await Promise.all([edit.boundingBox(),access.boundingBox()]);
      expect(dialogBounds && toggleBounds).toBeTruthy();
      expect(dialogBounds!.x).toBeGreaterThanOrEqual(0);
      expect(dialogBounds!.x+dialogBounds!.width).toBeLessThanOrEqual(width+1);
      expect(toggleBounds!.x+toggleBounds!.width).toBeLessThanOrEqual(dialogBounds!.x+dialogBounds!.width);
      if(capture&&width===320)await edit.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Pending admin status.png',animations:'disabled'});
      await edit.getByRole('button',{name:'Cancel'}).click();
      await expect(edit).toHaveCount(0);
      await page.getByRole('button',{name:'Edit '+mentor.email}).click();
      if(capture&&width===390)await edit.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Admin edit dialog.png',animations:'disabled'});
      const role=edit.getByLabel('Role',{exact:true});
      await role.click();
      await page.getByRole('option',{name:'System',exact:true}).click();
      page.once('dialog',dialog=>dialog.accept());
      await saveAccess.click();
      await expect(edit).toHaveCount(0);
      const toast=page.getByRole('group',{name:'Access updated',exact:true});
      await expect(toast).toBeVisible();
      await toast.getByRole('button',{name:'Dismiss notification'}).click();
      await expect(toast).toHaveCount(0);
      const panel=page.locator('.rt-Card').filter({has:page.getByRole('button',{name:/security audit/i})}).first();
      const auditTrigger=panel.getByRole('button',{name:/security audit/i});
      await auditTrigger.click();
      const auditList=panel.getByRole('list',{name:'Security audit'});
      await expect(auditList).toBeVisible();
      await expect(auditList.getByRole('term').first()).toHaveText('Time');
      const toggle=panel.getByRole('button',{name:'Security audit',exact:true});
      const activity=panel.getByRole('region',{name:'Recent security activity'});
      await expect(toggle).toHaveAttribute('aria-expanded','true');
      await expect(activity).toBeVisible();
      const addAdmin=tabActions.getByRole('button',{name:'Add user',exact:true});
      await expect(addAdmin).toHaveClass(/rt-variant-solid/);
      await expect(addAdmin.locator('svg[aria-hidden="true"]')).toBeVisible();
      await expect(tabActions.getByRole('button',{name:'Refresh',exact:true}).locator('time')).toBeVisible();
      if(process.env.STARK_PREVIEW_DIR&&colorScheme==='dark'&&width===320)
        await tabActions.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Users narrow toolbar.png',animations:'disabled'});
      await assertReadable(page);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      if(process.env.STARK_PREVIEW_DIR&&colorScheme==='dark'&&(width===390||width===768)){
        await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/STARK Admin '+width+'.png',animations:'disabled'});
      }
      await expect(ownRow.getByRole('button',{name:'Edit '+admin.email})).toHaveClass(/rt-Button/);
      // Explicit surfaces follow the browser preference, independently of React Admin defaults.
      expect(await page.locator('.admin-shell').evaluate(el=>getComputedStyle(el).backgroundColor)).toBe(colorScheme==='dark'?'rgb(17, 25, 35)':'rgb(244, 246, 249)');
      await toggle.click();
      await expect(activity).toHaveCount(0);
      await expect(page.getByRole('button',{name:'Security audit',exact:true})).toHaveAttribute('aria-expanded','false');
    });
  }
}

test('mobile sign-in screen uses readable colors and fits the viewport',async ({page})=>{
  await page.setViewportSize({width:320,height:640});
  await page.emulateMedia({colorScheme:'dark'});
  await page.route('**/api/v1/auth/me',route=>route.fulfill({status:401,json:{error:'not_authenticated'}}));
  await page.goto('/admin/?auth=denied');
  await expect(page.getByRole('button',{name:'Sign in with Google'})).toBeVisible();
  const alert=page.getByRole('alert');
  await expect(alert).toBeVisible();
  await expect(alert).toHaveAttribute('data-accent-color','red');
  await expect(alert).toHaveClass(/rt-Text/);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.getByRole('button',{name:'Reload app'}).focus();
  await page.keyboard.press('Tab');
  const signIn=page.getByRole('button',{name:'Sign in with Google'});
  await expect(signIn).toBeFocused();
  await expect(signIn).toHaveCSS('outline-style','solid');
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Admin Radix alert and focus.png'});
  await page.goto('/admin/');
  await expect(page.getByRole('button',{name:'Sign in with Google'})).toBeVisible();
  const preview=process.env.STARK_PREVIEW_DIR;
  if(preview)await page.screenshot({path:preview+'/Admin sign-in.png'});
});

test('Admin uses Radix loading feedback and respects reduced motion',async({page})=>{
  await page.setViewportSize({width:390,height:690});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'no-preference'});
  let release!:()=>void;
  const pending=new Promise<void>(resolve=>{release=resolve;});
  await page.route('**/api/v1/auth/me',async route=>{
    await pending;
    await route.fulfill({status:401,json:{error:'not_authenticated'}});
  });
  try {
    await page.goto('/admin/');
    const status=page.getByRole('status').filter({hasText:'Checking sign-in'});
    await expect(status).toBeVisible();
    await expect(status.locator('.rt-Spinner')).toBeVisible();
    const heading=page.getByRole('heading',{name:'STARK Admin'});
    for(const width of [320,390]){
      await page.setViewportSize({width,height:690});
      const [title,loading]=await Promise.all([heading.boundingBox(),status.boundingBox()]);
      expect(title!.x+title!.width/2).toBeCloseTo(width/2,0);
      expect(loading!.x+loading!.width/2).toBeCloseTo(width/2,0);
      const [spinner,label]=await Promise.all([status.locator('.rt-Spinner').boundingBox(),status.getByText('Checking sign-in…').boundingBox()]);
      expect(spinner!.x+spinner!.width).toBeLessThan(label!.x);
      expect(spinner!.y+spinner!.height/2).toBeCloseTo(label!.y+label!.height/2,0);
    }
    const preview=process.env.STARK_PREVIEW_DIR;
    if(preview)await page.screenshot({path:preview+'/Admin checking sign-in.png'});
    await page.emulateMedia({reducedMotion:'reduce'});
    await expect(status.locator('.rt-Spinner')).toHaveCount(0);
    await expect(status).toBeVisible();
  } finally {
    release();
  }
  await expect(page.getByRole('button',{name:'Sign in with Google'})).toBeVisible();
});

test('admin document canvas and Home Screen metadata follow theme and viewport changes',async({page})=>{
  await page.setViewportSize({width:382,height:618});
  await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:admin}}));
  await page.route('**/api/v1/admin/users',route=>route.fulfill({json:{users:[admin,mentor]}}));
  await page.goto('/admin/');
  await expect(page.getByRole('list',{name:'User accounts'})).toBeVisible();
  await page.getByRole('button',{name:'Add user',exact:true}).click();
  await expect(page.locator('meta[name=viewport]')).toHaveAttribute('content','width=device-width, initial-scale=1, viewport-fit=cover');
  // Duo viewport changes (outer, inner, landscape and back) without reloading.
  for(const scheme of ['dark','light'] as const) {
    await page.emulateMedia({colorScheme:scheme});
    const color=scheme==='dark'?'rgb(17, 25, 35)':'rgb(244, 246, 249)';
    const hex=scheme==='dark'?'#111923':'#f4f6f9';
    for(const width of [382,669,951,385,382]) {
      await page.setViewportSize({width,height:width===951?585:867});
      await expect.poll(()=>page.evaluate(()=>{
        const shell=document.querySelector('.admin-shell')!;
        const root=document.getElementById('root')!;
        const dialog=document.querySelector<HTMLElement>('#admin-add-dialog')!;
        const bounds=dialog.getBoundingClientRect();
        return {
          backgrounds:[document.documentElement,document.body,root,shell].map(el=>getComputedStyle(el).backgroundColor),
          theme:[...document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]')].find(meta=>!meta.media||matchMedia(meta.media).matches)?.content,
          rootWidth:root.getBoundingClientRect().width,
          shellWidth:shell.getBoundingClientRect().width,
          scrollWidth:document.documentElement.scrollWidth,
          modalOpen:dialog.matches('[role=dialog][data-state=open]'),
          modalFits:bounds.left>=0&&bounds.right<=innerWidth&&bounds.top>=0&&bounds.bottom<=innerHeight
        };
      })).toEqual({backgrounds:[color,color,color,color],theme:hex,rootWidth:width,shellWidth:width,scrollWidth:width,modalOpen:true,modalFits:true});
    }
  }
});

for (const entry of ['admin','kiosk'] as const) {
  test(`${entry} advertises its own correctly sized Home Screen icon and favicon`,async({page})=>{
    await page.goto(`/${entry}/`);
    await expect(page).toHaveTitle(entry==='admin'?'STARK Admin':'STARK Kiosk');
    for(const [rel,size,path] of [['apple-touch-icon',180,`/${entry}/apple-touch-icon.png`],['icon',32,`/${entry}/favicon.png`]] as const){
      const link=page.locator('link[rel="'+rel+'"]');
      await expect(link).toHaveAttribute('href',path);
      await expect(link).toHaveAttribute('sizes',size+'x'+size);
      const response=await page.request.get(path);
      expect(response.ok()).toBe(true);
      expect(response.headers()['content-type']).toContain('image/png');
      const data=await response.body();
      expect(data.subarray(0,8).toString('hex')).toBe('89504e470d0a1a0a');
      expect(data.readUInt32BE(16)).toBe(size);
      expect(data.readUInt32BE(20)).toBe(size);
    }
  });
}

for (const colorScheme of ['light','dark'] as const) {
  test(`STARK accents remain readable in ${colorScheme} mode`,async({page})=>{
    await page.emulateMedia({colorScheme});
    await page.route('**/api/v1/auth/me',route=>route.fulfill({status:401,json:{error:'not_authenticated'}}));
    await page.goto('/admin/');
    const brand=page.locator('.stark-brand');
    const action=page.getByRole('button',{name:'Sign in with Google'});
    await expect(brand).toHaveCSS('color',colorScheme==='dark'?'rgb(255, 121, 0)':'rgb(158, 59, 0)');
    await expect(action).toHaveClass(/rt-variant-solid/);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button',{name:'Reload app'})).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(action).toBeFocused();
    expect(await action.evaluate(el=>parseFloat(getComputedStyle(el).outlineWidth))).toBeGreaterThan(0);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('checkbox',{name:'Keep me signed in'})).toBeFocused();
    await page.goto('/kiosk/');
    await expect(page.locator('.stark-brand')).toHaveCSS('color','rgb(255, 121, 0)');
    await page.goto('/enrollment/');
    await expect(page.locator('.stark-brand')).toHaveCSS('color',colorScheme==='dark'?'rgb(255, 121, 0)':'rgb(158, 59, 0)');
  });
}

for (const width of [320, 951]) {
  test(`all three interfaces keep the shared title treatment at ${width}px`, async ({page}) => {
    await page.setViewportSize({width,height:720});
    await page.emulateMedia({colorScheme:'dark'});
    await page.route('**/api/v1/auth/me', route=>route.fulfill({status:401,json:{error:'not_authenticated'}}));
    await page.route('**/api/v1/kiosk/status',route=>route.fulfill({json:{status:'unpaired'}}));
    async function titleStyle(name:string) {
      const title=page.getByRole('heading',{name,level:1,exact:true});
      await expect(title).toBeVisible();
      await expect(page.getByRole('heading',{level:1})).toHaveCount(1);
      await expect(title.locator('.stark-brand')).toHaveCSS('color','rgb(255, 121, 0)');
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      return title.evaluate(el=>{
        const style=getComputedStyle(el);
        return {
          identity:[style.fontFamily,style.fontWeight,style.letterSpacing],
          size:Number.parseFloat(style.fontSize),
          lineHeight:Number.parseFloat(style.lineHeight),
        };
      });
    }
    await page.goto('/admin/');
    const adminStyle=await titleStyle('STARK Admin');
    await page.goto('/kiosk/');
    const kioskStyle=await titleStyle('STARK Kiosk');
    if(width===320){
      // The compact kiosk title leaves room for the state badge and Reload.
      expect(kioskStyle.identity).toEqual(adminStyle.identity);
      expect(kioskStyle.size).toBeLessThan(adminStyle.size);
      expect(kioskStyle.lineHeight/kioskStyle.size).toBeCloseTo(adminStyle.lineHeight/adminStyle.size);
    }else expect(kioskStyle).toEqual(adminStyle);
    await expect(page.getByRole('heading',{name:'Attendance kiosk',level:2})).toBeVisible();
    await page.goto('/enrollment/');
    expect(await titleStyle('STARK Enrollment')).toEqual(adminStyle);
  });
}

test('admin sign-out icon retains the authenticated logout flow',async({page})=>{
  await page.setViewportSize({width:320,height:720});
  await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:{...mentor,displayName:null}}}));
  let attempts=0;
  await page.route('**/api/v1/auth/logout',route=>{
    expect(route.request().method()).toBe('POST');
    return route.fulfill({status:++attempts===1?503:204});
  });
  await page.goto('/admin/');
  const signOut=page.getByRole('button',{name:'Sign out',exact:true});
  await expect(signOut).toBeEnabled();
  await signOut.click();
  await expect(page.locator('.admin-heading').getByRole('alert')).toHaveText('Could not sign out. Please retry.');
  await signOut.click();
  await expect(page.getByRole('button',{name:'Sign in with Google'})).toBeVisible();
  await expect(signOut).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Reload app'})).toBeVisible();
  expect(attempts).toBe(2);
});

test('tab actions align above the summaries on narrow and wide screens',async ({page})=>{
  await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:admin}}));
  await page.route('**/api/v1/admin/users',route=>route.fulfill({json:{users:[admin]}}));
  await page.route('**/api/v1/admin/kiosks',route=>route.fulfill({json:{devices:[],activeActivationId:null}}));
  await page.route('**/api/v1/admin/students',route=>route.fulfill({json:{students:[]}}));
  for(const width of [305,320,951]){
    await page.setViewportSize({width,height:720});
    await page.goto('/admin/');
    for(const tab of [
      {name:'Users',summary:/Mentors manage team operations/,actions:'User actions'},
      {name:'Kiosks',summary:/Only one device can be active/,actions:'Kiosk actions'},
    ]){
      const link=page.getByRole('navigation',{name:'Settings navigation'}).getByRole('link',{name:tab.name,exact:true});
      await expect(link).toBeVisible();
      const target=await link.boundingBox();
      expect(target?.height ?? 0).toBeGreaterThanOrEqual(40);
      expect(target?.width ?? 0).toBeGreaterThanOrEqual(40);
      await link.click();
      const summary=page.getByText(tab.summary);
      const actions=page.getByRole('group',{name:tab.actions});
      await expect(summary).toBeVisible();
      await expect(actions).toBeVisible();
      await expect(actions.getByRole('button',{name:'Refresh'}).locator('time')).toBeVisible();
      await expect.poll(async()=>{
        const [add,refresh]=await Promise.all([actions.getByRole('button',{name:/^Add/}).boundingBox(),actions.getByRole('button',{name:'Refresh'}).boundingBox()]);
        return !!add&&!!refresh&&Math.abs(add.y+add.height/2-refresh.y-refresh.height/2)<=1;
      }).toBe(true);
      await expect.poll(async()=>{
        const [copy,toolbar]=await Promise.all([summary.boundingBox(),actions.boundingBox()]);
        return copy&&toolbar?Math.round(copy.y-toolbar.y-toolbar.height):null;
      }).toBe(16);
    }
    await page.getByRole('link',{name:'Students',exact:true}).click();
    await expect(page.getByRole('group',{name:'Student actions'})).toBeVisible();
    await expect(page.locator('.admin-tab-intro')).toHaveCount(0);
  }
});

test('Refresh stays at the right edge immediately below the active navigation',async({page})=>{
  await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:admin}}));
  for (const [path,json] of [
    ['users',{users:[admin]}],['kiosks',{devices:[],activeActivationId:null}],['students',{students:[]}],
    ['attendance/reports?*',{students:[],hasMore:false}],['attendance/reviews?*',{reviews:[],hasMore:false}],
    ['attendance/reviews/count',{count:0}],
  ] as const) await page.route('**/api/v1/admin/'+path,route=>route.fulfill({json}));
  for(const width of [390,951]){
    await page.setViewportSize({width,height:844});
    await page.emulateMedia({colorScheme:'dark'});
    await page.goto('/admin/');
    const top=page.getByRole('navigation',{name:'Admin navigation'});
    const nested=page.getByRole('navigation',{name:'Settings navigation'});
    const snapshot:Record<string,{right:number;gap:number}>={};
    for(const [tab,group] of [
      ['Hours','Hours actions'],['Pending','Pending actions'],['Students','Student actions'],
      ['Users','User actions'],['Kiosks','Kiosk actions'],
    ]){
      const system=tab==='Users'||tab==='Kiosks';
      if(system)await top.getByRole('link',{name:'Settings',exact:true}).click();
      const nav=system?nested:top;
      await nav.getByRole('link',{name:tab,exact:tab!=='Pending'}).click();
      const actions=page.getByRole('group',{name:group});
      const refresh=actions.getByRole('button',{name:'Refresh',exact:true});
      await expect(refresh.locator('time')).toBeVisible();
      const [button,bar,navBox]=await Promise.all([refresh.boundingBox(),actions.boundingBox(),nav.boundingBox()]);
      expect(Math.abs(button!.x+button!.width-bar!.x-bar!.width)).toBeLessThanOrEqual(1);
      snapshot[tab]={right:button!.x+button!.width,gap:bar!.y-navBox!.y-navBox!.height};
      if(process.env.STARK_PREVIEW_DIR&&width===390&&['Hours','Kiosks'].includes(tab)) {
        await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/STARK '+tab+' refresh.png'});
      }
    }
    for(const tab of ['Pending','Students','Users','Kiosks']){
      expect(Math.abs(snapshot[tab].right-snapshot.Hours.right)).toBeLessThanOrEqual(1);
      // Wide Hours aligns Refresh to its input row rather than the top of the labels.
      const baseline=width>=900?snapshot.Pending:snapshot.Hours;
      expect(Math.abs(snapshot[tab].gap-baseline.gap)).toBeLessThanOrEqual(1);
    }
  }
});

test('the narrow tab refresh row keeps the clock together after midnight',async ({page})=>{
  await page.setViewportSize({width:320,height:720});
  await page.clock.setFixedTime(new Date(2026,11,17,9,39));
  let unavailable=false;
  await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:admin}}));
  await page.route('**/api/v1/admin/kiosks',route=>unavailable
    ?route.fulfill({status:503,json:{error:'temporarily_unavailable'}})
    :route.fulfill({json:{devices:[],activeActivationId:null}}));
  await page.goto('/admin/?view=kiosks');
  const actions=page.getByRole('group',{name:'Kiosk actions'});
  const timestamp=actions.locator('time');
  const clock=timestamp.locator('span');
  await expect(clock).toBeVisible();
  const initialTime=await clock.textContent();
  const initialTimestamp=await timestamp.getAttribute('datetime');
  await expect(timestamp).toHaveText(initialTime!);

  // A failed refresh after midnight must keep the successful time and show its date.
  unavailable=true;
  await page.clock.setFixedTime(new Date(2026,11,18,9,39));
  await actions.getByRole('button',{name:'Refresh'}).click();
  await expect(timestamp).not.toHaveText(initialTime!);
  await expect(timestamp).toHaveAttribute('datetime',initialTimestamp!);
  await expect(clock).toHaveText(initialTime!);
  expect(await clock.evaluate(el=>el.getClientRects().length)).toBe(1);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('Admin header shows both role badges and uses email if the name is missing',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({colorScheme:'dark'});
  const preview=process.env.STARK_PREVIEW_DIR;
  let actor:{id:string;email:string;displayName:string|null;role:string;active:boolean;bound:boolean}={...admin,displayName:'Casey Sample'};
  await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:actor}}));
  await page.route('**/api/v1/admin/users',route=>route.fulfill({json:{users:[]}}));
  await page.route('**/api/v1/admin/students**',route=>route.fulfill({json:{students:[]}}));
  await page.goto('/admin/?view=admins');
  const header=page.locator('.admin-heading');
  await expect(header.getByText('Casey Sample',{exact:true})).toBeVisible();
  await expect(header.locator('.admin-role-badge')).toHaveText('System');
  if(preview)await header.screenshot({path:preview+'/STARK Admin name and role.png'});
  actor={...actor,displayName:null,role:'MENTOR'};
  await page.setViewportSize({width:320,height:844});
  await page.emulateMedia({colorScheme:'light'});
  await page.reload();
  await expect(header.getByText(email,{exact:true})).toBeVisible();
  await expect(header.locator('.admin-role-badge')).toHaveText('Mentor');
  const [name,role,heading]=await Promise.all([
    header.locator('.admin-identity-name').boundingBox(),header.locator('.admin-role-badge').boundingBox(),header.boundingBox(),
  ]);
  expect(role!.x).toBeGreaterThanOrEqual(name!.x+name!.width);
  expect(role!.x+role!.width).toBeLessThanOrEqual(heading!.x+heading!.width+1);
});
