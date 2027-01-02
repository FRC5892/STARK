import {expectStandardFields,expectLargeActions,expectAddDialogRhythm,expectEvenControlRows,expectHistoryHeader,expectCenteredTableRows} from './shared-form-checks';
import { test,expect } from './kiosk-clock-fixture';
import { type Page } from '@playwright/test';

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
      return {tag:el.tagName,text:el.textContent?.slice(0,40),wordmark:el.matches('.stark-brand'),ratio:(Math.max(l1,l2)+.05)/(Math.min(l1,l2)+.05)};
    });
  });
  expect(contrast.length).toBeGreaterThan(10);
  // The logo wordmark uses the brand color; ordinary text and control
  // labels still require readable contrast.
  for(const c of contrast.filter(c=>!c.wordmark))expect(c.ratio,c.tag+' '+c.text).toBeGreaterThanOrEqual(4.5);
}
for(const colorScheme of ['light','dark'] as const) {
  for(const width of process.env.STARK_PREVIEW_DIR?[320,390,650,768,951,1280]:[320,650,951]) {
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
      await page.route('**/api/v1/admin/security-logs?*',route=>route.fulfill({json:{logs:[audit]}}));
      await page.goto('/admin/');
      const tabHeading=page.getByRole('heading',{name:'Users',level:2,exact:true});
      await expect(tabHeading).toBeAttached();
      const tabActions=page.getByRole('group',{name:'User actions'});
      await expect.poll(async()=>{
        const [menu,toolbar]=await Promise.all([
          tabActions.getByRole('button',{name:'User actions menu'}).boundingBox(),tabActions.boundingBox(),
        ]);
        return !!menu&&!!toolbar&&Math.abs(menu.x+menu.width-toolbar.x-toolbar.width)<=1;
      }).toBe(true);
      const title=page.getByRole('heading',{name:'STARK Admin',level:1});
      const titleBox=await title.boundingBox();
      if(width===320) expect(await title.evaluate(el=>el.getBoundingClientRect().height
        <= parseFloat(getComputedStyle(el).lineHeight)+1)).toBe(true);
      const reloadBox=await page.getByRole('button',{name:'Reload app'}).boundingBox();
      const logout=page.getByRole('button',{name:'Sign out',exact:true});
      const logoutBox=await logout.boundingBox();
      await expect(logout).toHaveClass(/rt-variant-soft/);
      await expect(page.getByRole('button',{name:'Reload app'})).toHaveClass(/rt-variant-soft/);
      expect(logoutBox!.height).toBeCloseTo(reloadBox!.height,0);
      expect(reloadBox!.width).toBeCloseTo(reloadBox!.height,0);
      const headerBox=await page.locator('.admin-heading').boundingBox();
      const identity=page.locator('.admin-identity');
      const name=identity.getByText(admin.displayName,{exact:true});
      const roleBadge=identity.getByText('System Admin',{exact:true});
      await expect(name).toBeVisible();
      await expect(roleBadge).toHaveClass(/rt-Badge/);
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
      if(width>=1024){
        expect(identityBox!.x).toBeGreaterThanOrEqual(titleBox!.x+titleBox!.width);
        expect(identityBox!.x+identityBox!.width).toBeLessThanOrEqual(reloadBox!.x);
        expect(identityBox!.y).toBeLessThan(logoutBox!.y+logoutBox!.height);
      }else expect(identityBox!.y).toBeGreaterThanOrEqual(logoutBox!.y+logoutBox!.height);
      const compact=width<700;
      const accounts=page.getByRole(compact?'list':'table',{name:'User accounts'});
      if(!compact)await expectCenteredTableRows(accounts);
      const ownRow=accounts.locator('[data-account-record]').filter({hasText:admin.email});
      await expect(ownRow.getByRole('switch',{name:'Account status'})).toHaveCount(0);
      await expect(ownRow.getByText(admin.displayName,{exact:true})).toBeVisible();
      await expect(ownRow.getByText('System Admin',{exact:true})).toBeVisible();
      await expect(ownRow.getByText('Active',{exact:true})).toHaveClass(/rt-Badge/);
      if(compact){
        const [identity,edit,role,status,name,email]=await Promise.all([
          ownRow.locator('.staff-identity').boundingBox(),
          ownRow.getByRole('button',{name:'Edit '+admin.email}).boundingBox(),
          ownRow.getByText('System Admin',{exact:true}).boundingBox(),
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
        expect(await lineHeight(admin.email)).toBe(await lineHeight('System Admin'));
        const pendingRow=accounts.locator('[data-account-record="pending"]');
        await expect(pendingRow.getByText('Pending',{exact:true})).toHaveAttribute('title','Awaiting first sign-in');
        expect(await pendingRow.evaluate(el=>el.scrollWidth)).toBeLessThanOrEqual((await pendingRow.boundingBox())!.width+1);
      }else{
        await expect(accounts.getByRole('columnheader')).toHaveText(['Account','Role','Status','Actions']);
        for(const label of [
          accounts.getByRole('columnheader',{name:'Actions'}),
          ownRow.getByRole('cell',{name:'System Admin',exact:true}),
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
          ownRow.getByText('System Admin',{exact:true}),ownRow.getByText('Active',{exact:true}),
          ownRow.getByRole('button',{name:'Edit '+admin.email}),
        ].map(async locator=>{
          const box=await locator.boundingBox();
          return box!.y+box!.height/2;
        }));
        expect(Math.max(...centers)-Math.min(...centers)).toBeLessThanOrEqual(2);
      }
      const capture=process.env.STARK_PREVIEW_DIR&&[320,390,768].includes(width)&&colorScheme==='dark';
      if(capture)await accounts.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Radix User accounts '+width+'.png'});
      if((width===320&&colorScheme==='dark')||(width===951&&colorScheme==='light')){
        const addTrigger=tabActions.getByRole('button',{name:'User actions menu'});
        await addTrigger.click();
        await expect(page.getByRole('menuitem')).toHaveText(['Add user','History']);
        if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Users-menu-'+width+'.png',animations:'disabled'});
        await page.getByRole('menuitem',{name:'Add user'}).click();
        const addDialog=page.getByRole('dialog',{name:'Add user'});
        await expectStandardFields(addDialog,2);
        await expectLargeActions(addDialog);
        await expectAddDialogRhythm(addDialog);
        if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Add user '+width+'.png',animations:'disabled'});
        await addDialog.getByRole('button',{name:'Cancel',exact:true}).click();
        await expect(addTrigger).toBeFocused();
      }
      await ownRow.getByRole('button',{name:'Edit '+admin.email}).click();
      const edit=page.getByRole('dialog',{name:'Edit user'});
      await expectStandardFields(edit,1);
      await expectLargeActions(edit);
      await expectEvenControlRows(edit,2);
      const access=edit.getByRole('switch',{name:'Account status'});
      const saveAccess=edit.getByRole('button',{name:'Save'});
      await expect(access).toBeChecked();
      await expect.poll(async()=>{
        const [field,button]=await Promise.all([access.boundingBox(),saveAccess.boundingBox()]);
        return field&&button?button.y-field.y-field.height:0;
      }).toBeGreaterThanOrEqual(23);
      const fieldLabel=edit.locator('label').filter({hasText:'Account status'});
      await expect(fieldLabel).toBeVisible();
      await expect(edit.getByLabel('Account status',{exact:true})).toHaveRole('switch');
      // Measure both elements in the same frame while the dialog animates.
      await expect.poll(()=>fieldLabel.evaluate(label=>{
        const control=(label as HTMLLabelElement).control;
        if(!control)return false;
        const labelBox=label.getBoundingClientRect();
        const switchBox=control.getBoundingClientRect();
        return switchBox.top>=labelBox.bottom&&Math.abs(switchBox.x-labelBox.x)<=1;
      })).toBe(true);
      await expect(saveAccess).toBeDisabled();
      const exerciseFlow=Boolean(capture)||(width===320&&colorScheme==='light')||(width===951&&colorScheme==='dark');
      if(exerciseFlow){
        await access.press('Space');
        await expect(access).not.toBeChecked();
        await expect(edit.getByText('Disabled',{exact:true})).toBeVisible();
        await expect(saveAccess).toBeEnabled();
        await edit.getByRole('button',{name:'Cancel'}).click();
        await expect(edit).toHaveCount(0);
        await expect(ownRow.getByText('Active',{exact:true})).toBeVisible();
        await page.getByRole('button',{name:'Edit '+pending.email}).click();
        await expect(access).toBeChecked();
        await expect(edit.getByText('Pending',{exact:true})).toHaveCount(0);
        await expect(edit.getByText('Active',{exact:true})).toBeVisible();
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
        await page.getByRole('option',{name:'System Admin',exact:true}).click();
        await saveAccess.click();
        const confirmAccess=page.getByRole('dialog',{name:'Save access changes?'});
        await expect(confirmAccess).toBeVisible();
        await expectLargeActions(confirmAccess);
        await confirmAccess.getByRole('button',{name:'Cancel'}).click();
        await expect(saveAccess).toBeFocused();
        await saveAccess.click();
        await confirmAccess.getByRole('button',{name:'Save'}).click();
        await expect(edit).toHaveCount(0);
        const toast=page.getByRole('group',{name:'Access updated',exact:true});
        await expect(toast).toBeVisible();
        await toast.getByRole('button',{name:'Dismiss notification'}).click();
        await expect(toast).toHaveCount(0);
        const auditTrigger=tabActions.getByRole('button',{name:'User actions menu',exact:true});
        await auditTrigger.click();
        await page.getByRole('menuitem',{name:'History',exact:true}).click();
        const historyDialog=page.getByRole('dialog',{name:'User history'});
        const auditList=historyDialog.getByRole('list',{name:'User history'});
        await expect(auditList).toBeVisible();
        await expectHistoryHeader(historyDialog,'User history');
        await expect(auditList.getByRole('term').first()).toHaveText('Time');
        if(process.env.STARK_PREVIEW_DIR&&colorScheme==='dark')await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/User history '+page.viewportSize()?.width+'.png',animations:'disabled'});
        await historyDialog.getByRole('button',{name:'Close',exact:true}).click();
        await expect(auditTrigger).toBeFocused();
      }else{
        await edit.getByRole('button',{name:'Cancel'}).click();
        await expect(edit).toHaveCount(0);
      }
      await expect(tabActions.getByRole('button')).toHaveCount(1);
      await expect(tabActions.getByRole('button',{name:'User actions menu'})).toHaveClass(/rt-variant-soft/);
      await expect(tabActions.getByRole('button',{name:'Refresh',exact:true})).toHaveCount(0);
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
      await expect(page.getByRole('dialog',{name:'User history'})).toHaveCount(0);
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
    const status=page.getByRole('status');
    await expect(status).toBeVisible();
    await expect(status.locator('.rt-Spinner')).toBeVisible();
    const heading=page.getByRole('heading',{name:'STARK Admin'});
    for(const width of [320,390]){
      await page.setViewportSize({width,height:690});
      const [title,loading]=await Promise.all([heading.boundingBox(),status.boundingBox()]);
      expect(title!.x+title!.width/2).toBeCloseTo(width/2,0);
      expect(loading!.x+loading!.width/2).toBeCloseTo(width/2,0);
      const [spinner,label]=await Promise.all([status.locator('.rt-Spinner').boundingBox(),status.locator('span').last().boundingBox()]);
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
  await page.getByRole('button',{name:'User actions menu',exact:true}).click();
  await page.getByRole('menuitem',{name:'Add user',exact:true}).click();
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
    await expect(brand).toBeVisible();
    const brandColor=await brand.evaluate(el=>getComputedStyle(el).color);
    const contrast=(a:string,b:string)=>{
      const luminance=(color:string)=>{
        const rgb=color.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
        if(!rgb)throw new Error('Expected opaque RGB: '+color);
        const linear=rgb.slice(1).map(v=>Number(v)/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);
        return linear[0]*0.2126+linear[1]*0.7152+linear[2]*0.0722;
      };
      const values=[luminance(a),luminance(b)].sort((x,y)=>y-x);
      return (values[0]+0.05)/(values[1]+0.05);
    };
    const canvas=await page.locator('.stark-ui').evaluate(el=>getComputedStyle(el).backgroundColor);

    const colors=await action.evaluate(el=>[getComputedStyle(el).color,getComputedStyle(el).backgroundColor]);
    expect(contrast(colors[0],colors[1])).toBeGreaterThanOrEqual(4.5);
    await expect(action).toHaveClass(/rt-variant-solid/);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button',{name:'Reload app'})).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(action).toBeFocused();
    const focus=await action.evaluate(el=>({width:parseFloat(getComputedStyle(el).outlineWidth),color:getComputedStyle(el).outlineColor}));
    expect(focus.width).toBeGreaterThan(0);
    expect(contrast(focus.color,canvas)).toBeGreaterThanOrEqual(3);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('checkbox',{name:'Keep me signed in'})).toBeFocused();
    await page.goto('/kiosk/');
    await expect(page.locator('.stark-brand')).toHaveCSS('color',brandColor);
    await page.route('**/api/v1/enrollment/session',route=>route.fulfill({json:{name:'Sample enrollment',expiresAt:'2030-01-01T00:00:00Z'}}));
    await page.goto('/enrollment/#'+'A'.repeat(43));
    await expect(page.locator('.stark-brand')).toHaveCSS('color',brandColor);
    const submit=page.getByRole('button',{name:'Submit enrollment'});
    await expect(submit).toBeVisible();
    const enrollmentColors=await submit.evaluate(el=>[getComputedStyle(el).color,getComputedStyle(el).backgroundColor]);
    expect(contrast(enrollmentColors[0],enrollmentColors[1])).toBeGreaterThanOrEqual(4.5);
    if(colorScheme==='light'){
      expect(enrollmentColors).toEqual(colors);
      expect(colors[1]).toBe(brandColor);
    }
    await page.goto('/');
    await expect(page.locator('.stark-brand')).toHaveCSS('color',brandColor);
    await page.goto('/privacy/');
    await expect(page.locator('.stark-brand')).toHaveCSS('color',brandColor);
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
  await expect(page.locator('.admin-heading').getByRole('alert')).toBeVisible();
  await signOut.click();
  await expect(page.getByRole('button',{name:'Sign in with Google'})).toBeVisible();
  await expect(signOut).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Reload app'})).toBeVisible();
  expect(attempts).toBe(2);
});

test('Settings summaries flow beside and below the right-aligned menu on narrow and wide screens',async ({page})=>{
  await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:admin}}));
  await page.route('**/api/v1/admin/users',route=>route.fulfill({json:{users:[admin]}}));
  await page.route('**/api/v1/admin/kiosks',route=>route.fulfill({json:{devices:[],activeActivationId:null}}));
  await page.route('**/api/v1/admin/students/search',route=>route.fulfill({json:{students:[],total:0,matched:0,hasMore:false}}));
  for(const width of [305,320,951]){
    await page.setViewportSize({width,height:720});
    await page.goto('/admin/');
    for(const tab of [
      {name:'Users',actions:'User actions'},
      {name:'Kiosks',actions:'Kiosk actions'},
    ]){
      const link=page.getByRole('navigation',{name:'Settings navigation'}).getByRole('radio',{name:tab.name,exact:true});
      await expect(link).toBeVisible();
      const target=await link.boundingBox();
      expect(target?.height ?? 0).toBeGreaterThanOrEqual(40);
      expect(target?.width ?? 0).toBeGreaterThanOrEqual(40);
      await link.click();
      const actions=page.getByRole('group',{name:tab.actions});
      const summary=actions.locator('.admin-page-copy');
      await expect(summary).toBeVisible();
      await expect(actions).toBeVisible();
      await expect.poll(async()=>{
        const [copy,menu,toolbar]=await Promise.all([summary.boundingBox(),actions.getByRole('button').boundingBox(),actions.boundingBox()]);
        return !!copy&&!!menu&&!!toolbar&&Math.abs(menu.y-copy.y)<=1&&Math.abs(menu.x+menu.width-toolbar.x-toolbar.width)<=1;
      }).toBe(true);
      await expect(summary).toHaveCSS('padding-left','16px');
      await expect(summary).toHaveCSS('padding-right','16px');
      await expect(summary).toHaveCSS('padding-top',width<360?'4px':'8px');
      const lines=await summary.evaluate(el=>{
        const r=document.createRange();
        r.selectNodeContents(el);
        return [...r.getClientRects()].filter(rect=>rect.width>0).map(rect=>({top:rect.top,bottom:rect.bottom,left:rect.left,right:rect.right}));
      });
      const menu=(await actions.getByRole('button').boundingBox())!;
      expect(lines.some(line=>line.top<menu.y+menu.height)).toBe(true);
      const first=lines[0];
      expect(Math.abs((first.top+first.bottom)/2-(menu.y+menu.height/2))).toBeLessThanOrEqual(2);
      const toolbar=(await actions.boundingBox())!;
      for(const line of lines){
        expect(line.left).toBeGreaterThanOrEqual(toolbar.x+15);
        expect(line.right).toBeLessThanOrEqual(toolbar.x+toolbar.width-15);
      }
      for(const line of lines.filter(line=>line.top<menu.y+menu.height&&line.bottom>menu.y)){
        expect(line.right).toBeLessThanOrEqual(menu.x-15);
      }
      // Copy length may change. If it wraps, all lines must avoid the menu.
      if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/'+tab.name+'-flow-'+width+'.png',animations:'disabled'});
    }
    await page.getByRole('link',{name:'Students',exact:true}).click();
    await expect(page.getByRole('group',{name:'Student actions'})).toBeVisible();
    await expect(page.locator('.admin-tab-intro')).toHaveCount(0);
  }
});

test('Admin header shows both role badges and uses email if the name is missing',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({colorScheme:'dark'});
  const preview=process.env.STARK_PREVIEW_DIR;
  let actor:{id:string;email:string;displayName:string|null;role:string;active:boolean;bound:boolean}={...admin,displayName:'Casey Sample'};
  await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:actor}}));
  await page.route('**/api/v1/admin/users',route=>route.fulfill({json:{users:[]}}));
  await page.route('**/api/v1/admin/students**',route=>route.fulfill({json:{students:[],total:0,matched:0,hasMore:false}}));
  await page.goto('/admin/?view=admins');
  const header=page.locator('.admin-heading');
  await expect(header.getByText('Casey Sample',{exact:true})).toBeVisible();
  await expect(header.locator('.admin-role-badge')).toHaveText('System Admin');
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
