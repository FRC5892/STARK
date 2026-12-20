import { test, expect, type Page } from '@playwright/test';

const email = 'synthetic-'+'x'.repeat(55)+'@gmail.com';
const admin = {id:'admin',email,displayName:'Synthetic Administrator',role:'SYSTEM_ADMIN',active:true,bound:true};
const mentor = {id:'mentor',email:'synthetic-mentor@gmail.com',displayName:null,role:'MENTOR',active:true,bound:true};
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
      let users=[admin,mentor];
      await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:admin}}));
      await page.route('**/api/v1/admin/users',route=>route.fulfill({json:{users}}));
      await page.route('**/api/v1/admin/users/mentor',async route=>{
        expect(route.request().method()).toBe('PATCH');
        expect(route.request().postDataJSON()).toEqual({role:'SYSTEM_ADMIN',active:true});
        users=[admin,{...mentor,role:'SYSTEM_ADMIN'}];
        await route.fulfill({json:{user:users[1]}});
      });
      await page.route('**/api/v1/admin/security-logs',route=>route.fulfill({json:{logs:[audit]}}));
      await page.goto('/admin/');
      const tabHeading=page.getByRole('heading',{name:'Admins',level:2,exact:true});
      await expect(tabHeading).toHaveCSS('clip-path','inset(50%)');
      const tabActions=page.getByRole('group',{name:'Admin actions'});
      await expect.poll(async()=>{
        const [add,refresh,toolbar]=await Promise.all([
          tabActions.getByRole('button',{name:'Add admin'}).boundingBox(),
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
      const roleBadge=identity.getByText('System Admin',{exact:true});
      await expect(name).toBeVisible();
      await expect(roleBadge).toHaveCSS('border-radius','999px');
      await expect(identity).not.toContainText('Signed in as');
      const [nameBox,badgeBox]=await Promise.all([name.boundingBox(),roleBadge.boundingBox()]);
      expect(badgeBox!.x).toBeGreaterThan(nameBox!.x+nameBox!.width);
      expect(Math.abs(badgeBox!.y+badgeBox!.height/2-nameBox!.y-nameBox!.height/2)).toBeLessThanOrEqual(1);
      const identityBox=await identity.boundingBox();
      expect(titleBox && reloadBox && logoutBox && headerBox && identityBox).toBeTruthy();
      for(const box of [reloadBox!,logoutBox!]) {
        expect(box.width).toBe(44);
        expect(box.height).toBe(44);
        expect(Math.abs(box.y+box.height/2-titleBox!.y-titleBox!.height/2)).toBeLessThanOrEqual(1);
      }
      expect(reloadBox!.x).toBeGreaterThanOrEqual(titleBox!.x+titleBox!.width);
      expect(logoutBox!.x).toBeGreaterThanOrEqual(reloadBox!.x+reloadBox!.width);
      expect(logoutBox!.x+logoutBox!.width).toBeCloseTo(headerBox!.x+headerBox!.width,0);
      expect(identityBox!.y).toBeGreaterThanOrEqual(logoutBox!.y+logoutBox!.height);
      const accounts=page.getByRole('table',{name:'Admin accounts'});
      const stacked=width<500;
      await expect(accounts.getByRole('columnheader')).toHaveText(stacked?['Account','Actions']:['Account','Role','Status','Actions']);
      const ownRow=accounts.getByRole('row').filter({hasText:admin.email});
      await expect(ownRow.getByText('You',{exact:true})).toHaveCount(0);
      await expect(ownRow.getByRole('switch')).toHaveCount(0);
      const capture=process.env.STARK_PREVIEW_DIR&&[320,390,650].includes(width)&&colorScheme==='dark';
      const cells=ownRow.getByRole('cell');
      await expect(cells).toHaveCount(stacked?2:4);
      const account=cells.first();
      await expect(account.getByText(admin.displayName,{exact:true})).toBeVisible();
      if(stacked){
        await expect(account.getByText('Role',{exact:true})).toBeVisible();
        await expect(account.getByText('System Admin',{exact:true})).toBeVisible();
        await expect(account.getByText('Status',{exact:true})).toBeVisible();
        await expect(account.getByText('Active',{exact:true})).toHaveCSS('border-radius','999px');
      }else{
        await expect(cells.nth(1)).toHaveText('System Admin');
        await expect(cells.nth(2).getByText('Active',{exact:true})).toHaveCSS('border-radius','999px');
      }
      await expect(cells.last().getByRole('button',{name:'Edit '+admin.email})).toBeVisible();
      const positions=await cells.evaluateAll(nodes=>nodes.map(node=>{
        const {left,right,top}=node.getBoundingClientRect();
        return {left,right,top};
      }));
      for(let i=1;i<positions.length;i++){
        expect(positions[i].left).toBeGreaterThanOrEqual(positions[i-1].right-1);
        expect(positions[i].top).toBeCloseTo(positions[0].top,0);
      }
      if(capture)await accounts.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Admin accounts - '+(width===320?'320px':width===390?'phone':'wide')+'.png'});
      await ownRow.getByRole('button',{name:'Edit '+admin.email}).click();
      const edit=page.getByRole('dialog',{name:'Edit admin'});
      const access=edit.getByRole('switch',{name:'Account access'});
      const saveAccess=edit.getByRole('button',{name:'Save'});
      await expect(access).toBeChecked();
      await expect(saveAccess).toBeDisabled();
      await access.focus();
      await page.keyboard.press('Space');
      await expect(access).not.toBeChecked();
      await expect(edit.getByText('Disabled',{exact:true})).toBeVisible();
      await expect(saveAccess).toBeEnabled();
      if(capture&&width===390)await edit.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Admin edit dialog.png'});
      await edit.getByRole('button',{name:'Cancel'}).click();
      await expect(edit).toHaveCount(0);
      await expect(ownRow.getByRole('cell').nth(stacked?0:2).getByText('Active',{exact:true})).toBeVisible();
      await page.getByRole('button',{name:'Edit '+mentor.email}).click();
      const role=edit.getByLabel('Role',{exact:true});
      await expect(role.locator('option[value="SYSTEM_ADMIN"]')).toHaveText('System Admin');
      await role.selectOption('SYSTEM_ADMIN');
      page.once('dialog',dialog=>dialog.accept());
      await saveAccess.click();
      await expect(edit).toHaveCount(0);
      const toast=page.getByRole('status').filter({hasText:'Access updated'});
      await expect(toast).toBeVisible();
      await toast.getByRole('button',{name:'Dismiss notification'}).click();
      await expect(toast).toHaveCount(0);
      const panel=page.locator('.staff-audit').filter({has:page.getByRole('button',{name:/security audit/i})});
      async function assertChevronAlignment() {
        const label=await panel.locator('.staff-audit-label').boundingBox();
        const icon=await panel.locator('.staff-audit-chevron').boundingBox();
        expect(label && icon).toBeTruthy();
        expect(Math.abs(label!.y+label!.height/2-icon!.y-icon!.height/2)).toBeLessThanOrEqual(1);
        expect(icon!.x).toBeGreaterThan(label!.x+label!.width);
      }
      await assertChevronAlignment();
      await page.getByRole('button',{name:'View security audit'}).click();
      const auditList=page.getByRole('list',{name:'Security audit'});
      await expect(auditList).toBeVisible();
      await assertChevronAlignment();
      const toggle=page.getByRole('button',{name:'Hide security audit'});
      const heading=page.getByRole('heading',{name:'Recent security activity'});
      // The full-width header and revealed content belong to the same visible panel.
      await expect(panel.getByRole('button',{name:'Hide security audit'})).toBeVisible();
      await expect(panel.getByRole('region',{name:'Recent security activity'})).toBeVisible();
      expect(await panel.evaluate(el=>getComputedStyle(el).borderTopWidth)).toBe('1px');
      const panelBounds=await panel.boundingBox();
      const headerBounds=await toggle.boundingBox();
      expect(panelBounds && headerBounds).toBeTruthy();
      expect(Math.abs(panelBounds!.width-headerBounds!.width-2)).toBeLessThanOrEqual(1);
      expect(headerBounds!.y-panelBounds!.y).toBeCloseTo(1,0);
      const description=page.getByText('Latest 100 entries, displayed in your local time');
      const bounds=await Promise.all([toggle.boundingBox(),heading.boundingBox(),description.boundingBox(),auditList.boundingBox()]);
      const [trigger,title,copy,list]=bounds;
      expect(trigger && title && copy && list).toBeTruthy();
      expect(title!.y-trigger!.y-trigger!.height).toBeGreaterThanOrEqual(24);
      expect(copy!.y-title!.y-title!.height).toBeGreaterThanOrEqual(8);
      expect(list!.y-copy!.y-copy!.height).toBeGreaterThanOrEqual(16);
      // Hover must keep the same orange/foreground pairing in both themes.
      await tabActions.getByRole('button',{name:'Add admin'}).hover();
      await expect(tabActions.getByRole('button',{name:'Add admin'})).toHaveCSS('background-color','rgb(183, 72, 0)');
      await expect(tabActions.getByRole('button',{name:'Add admin'})).toHaveCSS('color','rgb(255, 255, 255)');
      await assertReadable(page);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      const labeledButtons=await page.locator('.admin-shell .admin-mui-button:visible').evaluateAll(buttons=>buttons.map(button=>{
        const style=getComputedStyle(button);
        return [style.paddingBlockStart,style.paddingBlockEnd,style.paddingInlineStart,style.paddingInlineEnd];
      }));
      expect(labeledButtons.length).toBeGreaterThan(4);
      expect(new Set(labeledButtons.map(padding=>padding.join(' ')))).toEqual(new Set(['6px 6px 10px 10px']));
      if(process.env.STARK_PREVIEW_DIR&&colorScheme==='dark'&&(width===390||width===768)){
        await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/STARK Admin '+width+'.png',animations:'disabled'});
      }
      const buttons=await page.locator('.admin-shell .admin-mui-button:visible').evaluateAll(els=>els.map(el=>el.getBoundingClientRect().height));
      expect(buttons.every(height=>height>=40)).toBe(true);
      expect(buttons).toContain(40);
      const otherControls=await page.locator('.admin-shell .stark-icon-button:visible, .admin-shell input:not([type=checkbox]):visible, .admin-shell select:visible').evaluateAll(els=>els.map(el=>el.getBoundingClientRect().height));
      expect(otherControls.every(height=>height>=44)).toBe(true);
      // Explicit surfaces follow the browser preference, independently of React Admin defaults.
      expect(await page.locator('.admin-shell').evaluate(el=>getComputedStyle(el).backgroundColor)).toBe(colorScheme==='dark'?'rgb(17, 25, 35)':'rgb(244, 246, 249)');
      await toggle.click();
      await expect(heading).toHaveCount(0);
      await expect(page.getByRole('button',{name:'View security audit'})).toHaveAttribute('aria-expanded','false');
      await assertChevronAlignment();
    });
  }
}

test('mobile sign-in screen uses readable colors and fits the viewport',async ({page})=>{
  await page.setViewportSize({width:320,height:640});
  await page.emulateMedia({colorScheme:'dark'});
  await page.route('**/api/v1/auth/me',route=>route.fulfill({status:401,json:{error:'not_authenticated'}}));
  await page.goto('/admin/?auth=denied');
  await expect(page.getByRole('button',{name:'Sign in with Google'})).toBeVisible();
  await expect(page.getByRole('alert')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('admin document canvas and Home Screen metadata follow theme and viewport changes',async({page})=>{
  await page.setViewportSize({width:382,height:618});
  await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:admin}}));
  await page.route('**/api/v1/admin/users',route=>route.fulfill({json:{users:[admin,mentor]}}));
  await page.goto('/admin/');
  await expect(page.getByRole('table',{name:'Admin accounts'})).toBeVisible();
  await page.getByRole('button',{name:'Add admin',exact:true}).click();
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
        const dialog=document.querySelector<HTMLDialogElement>('#admin-add-dialog')!;
        const bounds=dialog.getBoundingClientRect();
        return {
          backgrounds:[document.documentElement,document.body,root,shell].map(el=>getComputedStyle(el).backgroundColor),
          theme:[...document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]')].find(meta=>!meta.media||matchMedia(meta.media).matches)?.content,
          rootWidth:root.getBoundingClientRect().width,
          shellWidth:shell.getBoundingClientRect().width,
          scrollWidth:document.documentElement.scrollWidth,
          columns:getComputedStyle(document.querySelector('.staff-workspace')!).gridTemplateColumns.split(' ').length,
          modalOpen:dialog.matches(':modal'),
          modalFits:bounds.left>=0&&bounds.right<=innerWidth&&bounds.top>=0&&bounds.bottom<=innerHeight
        };
      })).toEqual({backgrounds:[color,color,color,color],theme:hex,rootWidth:width,shellWidth:width,scrollWidth:width,columns:1,modalOpen:true,modalFits:true});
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
    await expect(action).toHaveCSS('background-color','rgb(183, 72, 0)');
    await expect(action).toHaveCSS('color','rgb(255, 255, 255)');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button',{name:'Reload app'})).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(action).toBeFocused();
    await expect(action).toHaveCSS('outline-color',colorScheme==='dark'?'rgb(255, 121, 0)':'rgb(158, 59, 0)');
    await expect(action).toHaveCSS('outline-width','3px');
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

test('tab summaries use the same spacing above actions on narrow and wide screens',async ({page})=>{
  await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:admin}}));
  await page.route('**/api/v1/admin/users',route=>route.fulfill({json:{users:[admin]}}));
  await page.route('**/api/v1/admin/kiosks',route=>route.fulfill({json:{devices:[],activeActivationId:null}}));
  await page.route('**/api/v1/admin/students',route=>route.fulfill({json:{students:[]}}));
  for(const width of [320,951]){
    await page.setViewportSize({width,height:720});
    await page.goto('/admin/');
    for(const tab of [
      {name:'Admins',summary:/Mentors manage team operations/,actions:'Admin actions'},
      {name:'Kiosks',summary:/Only one device can be active/,actions:'Kiosk actions'},
    ]){
      await page.getByRole('button',{name:tab.name,exact:true}).click();
      const summary=page.getByText(tab.summary);
      const actions=page.getByRole('group',{name:tab.actions});
      await expect(summary).toBeVisible();
      await expect(actions).toBeVisible();
      await expect.poll(async()=>{
        const [copy,toolbar]=await Promise.all([summary.boundingBox(),actions.boundingBox()]);
        return copy&&toolbar?Math.round(toolbar.y-copy.y-copy.height):null;
      }).toBe(16);
    }
    await page.getByRole('button',{name:'Students',exact:true}).click();
    await expect(page.getByRole('group',{name:'Student actions'})).toBeVisible();
    await expect(page.locator('.admin-tab-intro')).toHaveCount(0);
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
  const clock=timestamp.locator('.admin-list-clock');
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
  await expect(clock).toHaveCSS('white-space','nowrap');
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
