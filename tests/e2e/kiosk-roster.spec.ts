import { expect,test } from './kiosk-clock-fixture';

const kioskId='98c0a0bc-3bb3-4a4b-b7f8-af9c596ff060';
const activationId='984a50e2-d13f-47d8-a2e2-94de8197bc31';
const testId='72010de8-9229-4a82-9ab2-ee90c14a5f40';
const preview=process.env.STARK_PREVIEW_DIR;
const first=['Avery','Cameron','Elena','Harper','Jordan','Riley','Sofia','Taylor'];
const last=['Adler','Bennett','Chen','Flores','Jones','Nguyen','Patel'];
const isoTime=(n:number)=>new Date(Date.UTC(2026,11,18,21,12+n%24)).toISOString();
const names=last.flatMap(family=>first.map(given=>given+' '+family));
names[0]='Alexandra Adler-Santiago';
const entries=names.map((name,n)=>({name,state:n%4===(Math.floor(n/4)+3)%4?'out':'in',changedAt:isoTime(n)}));

test('active roster fits 56 names on a monitor and uses the unfolded phone width',async({page})=>{
  await page.setViewportSize({width:1440,height:900});
  await page.route('**/api/v1/kiosk/status',r=>r.fulfill({json:{
    status:'active',rosterAvailable:true,device:{id:kioskId,label:'Main check-in kiosk',activation:{id:activationId}},
  }}));
  let reads=0;
  await page.route('**/api/v1/kiosk/attendance/roster',r=>{
    reads++;
    return r.fulfill({json:{scope:'live',scopeId:activationId,entries}});
  });
  await page.goto('/kiosk/');
  const roster=page.getByRole('complementary',{name:'Checked in now'});
  const rows=roster.locator('li[data-state]');
  await expect(rows).toHaveCount(56);
  await expect(roster).toHaveCSS('border-top-width','0px');
  await expect(roster).toHaveCSS('padding-left','0px');
  await expect(rows.first()).toHaveCSS('border-top-width','1px');
  await expect(roster.getByText('Alexandra Adler-Santiago')).toBeVisible();
  const summary=roster.locator('.kiosk-roster-summary');
  const count=summary.getByLabel('42 checked in now');
  await expect(count).toBeVisible();
  await expect(summary.getByText('56 checked in today',{exact:false})).toBeVisible();
  await expect(roster.getByText('Times in Central Time')).toHaveCount(0);
  const outRow=rows.filter({hasText:'Harper Adler'});
  const inRow=rows.filter({hasText:'Avery Bennett'});
  await expect(outRow.getByText('Out',{exact:true})).toBeVisible();
  await expect(inRow.getByText('In',{exact:true})).toBeVisible();
  await expect(outRow).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(inRow).not.toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(inRow.getByText('Avery Bennett')).toHaveCSS('font-weight','700');
  const state=page.getByRole('status',{name:'Kiosk activation status'});
  await expect(state).toHaveText('View only');
  await expect(page.getByText('Live scanner not enabled')).toHaveCount(0);
  await expect(count).toHaveClass(/\bstark-header-pill\b.*\bkiosk-status-badge\b/);
  await expect(count).toHaveAttribute('data-state','active');
  await expect(count).toHaveCSS('border-radius','999px');
  await expect(page.locator('header.stark-heading').getByRole('button',{name:'Reset screen'})).toBeVisible();
  const heading=await summary.getByRole('heading').boundingBox();
  const badge=await count.boundingBox();
  expect(badge!.x-heading!.x-heading!.width).toBeLessThanOrEqual(12);
  expect(badge!.x).toBeGreaterThan(heading!.x);
  expect(Math.abs(badge!.y+badge!.height/2-heading!.y-heading!.height/2)).toBeLessThan(2);
  await expect(roster.locator('time').first()).toHaveText('3:12 PM');
  for(const {width,height,columns,key} of [
    {width:1440,height:900,columns:5,key:'monitor'},
    {width:744,height:840,columns:2,key:'duo-inner'},
    {width:390,height:844,columns:1,key:'phone'},
    {width:320,height:690,columns:1,key:'narrow-phone'},
  ]){
    await page.setViewportSize({width,height});
    const tile=roster.getByRole('listitem').first();
    await expect(tile).toHaveClass('kiosk-scan-tile');
    const [card,firstRow]=await Promise.all([tile.boundingBox(),rows.first().boundingBox()]);
    expect(firstRow!.x).toBeCloseTo(card!.x,0);
    expect(firstRow!.width).toBeCloseTo(card!.width,0);
    expect(firstRow!.y-card!.y-card!.height).toBeGreaterThanOrEqual(12);
    if(columns>1)await expect(roster.getByRole('list')).toHaveCSS('column-count',String(columns));
    else await expect(roster.getByRole('list')).toHaveCSS('grid-template-columns',/^\d+(?:\.\d+)?px$/);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if(columns>1)await expect(roster.getByRole('list')).toHaveCSS('column-gap','16px');
    if(key==='monitor'){
      const studentTiles=await rows.evaluateAll(elements=>elements.map(el=>{
        const box=el.getBoundingClientRect();
        return {left:box.left,top:box.top,bottom:box.bottom,right:box.right};
      }));
      expect(studentTiles.every(box=>box.bottom<=height&&box.right<=width)).toBe(true);
      const nextColumn=studentTiles.find(box=>box.left>firstRow!.x+1);
      expect(nextColumn).toBeDefined();
      expect(nextColumn!.top).toBeCloseTo(card!.y,0);
    }
    for(const [row,label] of [[inRow,'In'],[outRow,'Out']] as const){
      const [time,status]=await Promise.all([row.locator('time').boundingBox(),row.getByText(label,{exact:true}).boundingBox()]);
      expect(status!.x-time!.x-time!.width).toBeGreaterThan(0);
      expect(status!.x-time!.x-time!.width).toBeLessThanOrEqual(8);
      expect(Math.abs(status!.y+status!.height/2-time!.y-time!.height/2)).toBeLessThan(1);
    }
    if(preview&&key!=='narrow-phone')await page.screenshot({path:preview+'/STARK roster '+key+'.png'});
  }
  expect(reads).toBe(1);
  await page.context().setOffline(true);
  await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
  await expect(roster).toHaveCount(0);
});

test('kiosk status stays beside the station name at each width',async({page})=>{
  const label='Backup classroom iPhone';
  await page.route('**/api/v1/kiosk/status',r=>r.fulfill({json:{
    status:'active',attendanceAvailable:true,device:{id:kioskId,label,activation:{id:activationId}},
  }}));
  await page.setViewportSize({width:390,height:844});
  await page.goto('/kiosk/');
  const title=page.getByRole('heading',{name:'STARK Kiosk'});
  const status=page.getByRole('status',{name:'Kiosk activation status'});
  const reload=page.getByRole('button',{name:/Refresh kiosk status and roster|Reload app/});
  const station=page.locator('header').getByText(label,{exact:true});
  const reset=page.getByRole('button',{name:'Reset screen'});
  await expect(status).toHaveText('Active');
  await expect(reload).toBeVisible();
  await expect(station).toBeVisible();
  await expect(page.getByText(label,{exact:true})).toHaveCount(1);
  await expect(page.getByText('Student Time and Attendance Record Keeping',{exact:true})).toHaveCount(0);
  for(const {width,height,view} of [
    {width:320,height:568,view:'narrow'},
    {width:390,height:844,view:'phone'},
    {width:744,height:840,view:'unfolded'},
  ]){
    await page.setViewportSize({width,height});
    const heading=await title.boundingBox(), badge=await status.boundingBox(), icon=await reload.boundingBox(), name=await station.boundingBox();
    expect(badge!.x).toBeGreaterThanOrEqual(name!.x+name!.width);
    expect(Math.abs(badge!.y+badge!.height/2-name!.y-name!.height/2)).toBeLessThanOrEqual(1);
    expect(badge!.height).toBeCloseTo(20,0);
    // Font line boxes can overlap by a few pixels across Chromium builds.
    expect(name!.y).toBeGreaterThanOrEqual(heading!.y+heading!.height-4);
    expect(name!.y-(heading!.y+heading!.height)).toBeLessThanOrEqual(14);
    expect(name!.x).toBe(heading!.x);
    expect((await reset.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(icon!.x).toBeGreaterThanOrEqual(heading!.x+heading!.width);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if(preview)await page.screenshot({path:preview+'/stark-kiosk-subheading-'+view+'.png'});
  }
});

test('every kiosk status fits in the header at 320 pixels',async({page})=>{
  await page.setViewportSize({width:320,height:568});
  const device={id:kioskId,label:'Backup classroom iPhone – east lab',activation:{id:activationId}};
  const testSession={id:testId,expiresAt:new Date(Date.now()+1800000).toISOString()};
  const states=[
    {label:'Active',body:{status:'active',device,attendanceAvailable:true}},
    {label:'Check-in closed',body:{status:'active',device}},
    {label:'View only',body:{status:'active',device,rosterAvailable:true}},
    {label:'Disabled',body:{status:'standby',device:{...device,activation:null}}},
    {label:'Test mode',body:{status:'active',device:{...device,test:testSession}}},
    {label:'Unavailable',code:503,body:{error:'unavailable'}},
    {label:'Needs setup',body:{status:'unpaired'}},
  ];
  let response=states[0];
  let release!:()=>void;
  const initial=new Promise<void>(resolve=>{release=resolve;});
  await page.route('**/api/v1/kiosk/status',async r=>{
    await initial;
    await r.fulfill({status:response.code??200,json:response.body});
  });
  await page.route('**/api/v1/kiosk/attendance/roster',r=>r.fulfill({json:{scope:'live',scopeId:activationId,entries:[]}}));
  await page.route('**/api/v1/kiosk/pair/start',r=>r.fulfill({json:{code:'876543',expiresAt:testSession.expiresAt}}));
  await page.route('**/api/v1/kiosk/pair/claim',r=>r.fulfill({json:{pending:true}}));
  const title=page.getByRole('heading',{name:'STARK Kiosk'});
  const badge=page.getByRole('status',{name:'Kiosk activation status'});
  const reload=page.getByRole('button',{name:/Refresh kiosk status and roster|Reload app/});
  async function expectAlongside(label:string){
    await expect(badge).toHaveText(label);
    const heading=await title.boundingBox(), status=await badge.boundingBox(), icon=await reload.boundingBox();
    expect(status!.y).toBeGreaterThanOrEqual(heading!.y+heading!.height-1);
    expect(icon!.y+icon!.height).toBeLessThanOrEqual(status!.y+1);
    expect(status!.x+status!.width).toBeLessThanOrEqual(320);
    const name=await page.locator('.kiosk-header-name').evaluateAll(elements=>elements[0]?.getBoundingClientRect().toJSON()??null);
    if(name){
      expect(status!.x).toBeGreaterThanOrEqual(name.x+name.width);
      expect(Math.abs(status!.y+status!.height/2-name.y-name.height/2)).toBeLessThanOrEqual(1);
    }else{
      expect(status!.x).toBe(heading!.x);
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  }
  await page.goto('/kiosk/');
  try{await expectAlongside('Checking');}finally{release();}
  await expectAlongside('Active');
  for(const state of states.slice(1)){
    response=state;
    await page.reload();
    await expectAlongside(state.label);
  }
  if(preview)await page.screenshot({path:preview+'/stark-kiosk-setup-320.png'});
  await page.getByRole('button',{name:'Generate pairing code'}).click();
  await expectAlongside('Pairing');
  await page.context().setOffline(true);
  await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
  await expectAlongside('Offline');
});

test('test roster reflects confirmed check-ins and checkouts and clears on standby',async({page})=>{
  let testing=true,checkedIn=false,attended=false;
  const result={id:testId,expiresAt:new Date(Date.now()+1800000).toISOString()};
  await page.route('**/api/v1/kiosk/status',r=>r.fulfill({json:{
    status:'standby',rosterAvailable:testing,device:{id:kioskId,label:'Testing kiosk',activation:null,test:testing?result:null},
  }}));
  await page.route('**/api/v1/kiosk/attendance/roster',r=>testing?
    r.fulfill({json:{scope:'test',scopeId:testId,entries:attended?[{name:'Casey Sample',state:checkedIn?'in':'out',changedAt:isoTime(checkedIn?0:1)}]:[]}}):
    r.fulfill({status:403,json:{error:'forbidden'}}));
  await page.route('**/api/v1/kiosk/attendance/test',r=>{
    attended=true;checkedIn=!checkedIn;
    return r.fulfill({json:{outcome:checkedIn?'checked_in':'checked_out'}});
  });
  const initialRoster=page.waitForResponse(r=>r.url().endsWith('/api/v1/kiosk/attendance/roster'));
  await page.goto('/kiosk/');
  await initialRoster;
  const roster=page.getByRole('complementary',{name:'Checked in now'});
  await expect(page.getByRole('status',{name:'Kiosk activation status'})).toHaveText('Test mode');
  await expect(page.getByText('Test mode',{exact:true})).toHaveCount(1);
  await expect(page.getByText(/Test ends at|No attendance recorded/)).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Scan or use keypad'})).toBeEnabled();
  await expect(page.getByText('Preparing scanner…',{exact:true})).toHaveCount(0);
  await expect(roster.getByLabel('0 checked in now')).toBeVisible();
  await page.keyboard.type('STARK:00000000001234');await page.keyboard.press('Enter');
  await expect(roster.locator('li[data-state]').getByText('Casey Sample')).toBeVisible();
  await expect(roster.getByText('00000000001234')).toHaveCount(0);
  if(preview)await page.screenshot({path:preview+'/stark-kiosk-roster-test.png'});
  await page.keyboard.type('STARK:00000000001234');await page.keyboard.press('Enter');
  await expect(roster.locator('li[data-state]').getByText('Out',{exact:true})).toBeVisible();
  await expect(roster.locator('li[data-state]')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await expect(roster.locator('li[data-state]').getByText('Casey Sample')).toBeVisible();
  await expect(page.getByLabel('0 checked in now')).toBeVisible();
  await expect(page.getByText('1 checked in today',{exact:false})).toBeVisible();
  await page.keyboard.type('STARK:00000000001234');await page.keyboard.press('Enter');
  await expect(roster.locator('li[data-state]').getByText('In',{exact:true})).toBeVisible();
  await expect(roster.locator('li[data-state]')).toHaveCount(1);
  await expect(page.getByLabel('1 checked in now')).toBeVisible();
  testing=false;
  await page.getByRole('button',{name:'Refresh kiosk status and roster'}).click();
  await expect(roster).toHaveCount(0);
});

test.describe('touch kiosk with a short roster',()=>{
  test.use({hasTouch:true,isMobile:true});
  test('scan controls and roster stay together on tall mobile screens',async({page})=>{
    await page.route('**/api/v1/kiosk/status',r=>r.fulfill({json:{
      status:'standby',rosterAvailable:true,device:{id:kioskId,label:'Classroom demo',activation:null,
        test:{id:testId,expiresAt:new Date(Date.now()+1800000).toISOString()}},
    }}));
    let entries: {name:string|null;maskedId?:string;state:'in'|'out';changedAt:string}[]=[];
    const rosterLoaded=()=>page.waitForResponse(r=>r.url().endsWith('/api/v1/kiosk/attendance/roster'));
    await page.route('**/api/v1/kiosk/attendance/roster',r=>r.fulfill({json:{
      scope:'test',scopeId:testId,entries,
    }}));
    await page.setViewportSize({width:390,height:844});
    const initial=rosterLoaded();
    await page.goto('/kiosk/');
    await initial;
    const roster=page.getByRole('complementary',{name:'Checked in now'});
    await expect(page.getByRole('button',{name:'Scan or use keypad'})).toBeVisible();
    await expect(page.getByRole('heading',{name:'Scan a badge'})).toHaveCount(0);
    await expect(page.locator('.barcode-pilot-feedback')).toBeEmpty();
    await expect(roster.getByLabel('0 checked in now')).toBeVisible();
    await expect(roster.getByRole('button',{name:'Scan or use keypad'})).toHaveCSS('background-color','rgb(183, 72, 0)');
    const header=page.locator('.kiosk-shell > header');
    const manual=page.getByRole('button',{name:'Scan or use keypad'});
    const expectHeaderAtTop=async()=>{
      const position=await header.evaluate(el=>{
        const shell=el.parentElement!;
        const heading=el.getBoundingClientRect();
        const padding=getComputedStyle(shell);
        return {
          top:heading.top, left:heading.left,
          topInset:parseFloat(padding.paddingTop),
          leftInset:parseFloat(padding.paddingLeft),
        };
      });
      expect(position.top).toBeCloseTo(position.topInset,0);
      expect(position.left).toBeCloseTo(position.leftInset,0);
      const [h,m]=await Promise.all([header.boundingBox(),manual.boundingBox()]);
      expect(m!.y-h!.y-h!.height).toBeGreaterThanOrEqual(0);
      expect(m!.y-h!.y-h!.height).toBeLessThanOrEqual(100);
      return position.top;
    };
    for(const {width,height,label} of [
      {width:390,height:844,label:'portrait'},
      {width:744,height:524,label:'wide'},
    ]){
      await page.setViewportSize({width,height});
      await expectHeaderAtTop();
      if(preview)await page.screenshot({path:preview+'/STARK kiosk before first check-in '+label+'.png',animations:'disabled'});
    }
    const emptyTop=await expectHeaderAtTop();
    entries=[{name:'Casey Sample',state:'in',changedAt:isoTime(0)},
      {name:null,maskedId:'••••4321',state:'in',changedAt:isoTime(1)}];
    const refresh=page.getByRole('button',{name:'Refresh kiosk status and roster'});
    await Promise.all([rosterLoaded(),refresh.click()]);
    await expect(roster.locator('li[data-state]').getByText('Casey Sample')).toBeVisible();
    await expect(roster.locator('li[data-state]').getByText('ID ••••4321',{exact:true})).toBeVisible();
    expect((await header.boundingBox())!.y).toBeCloseTo(emptyTop,0);
    if(preview)await page.screenshot({path:preview+'/STARK kiosk after first check-in wide.png',animations:'disabled'});
    for(const [width,height] of [[320,690],[390,844],[669,840]]){
      await page.setViewportSize({width,height});
      await expect(manual).toBeVisible();
      const tile=roster.getByRole('listitem').first();
      const summary=tile.locator('.kiosk-roster-summary');
      await expect(tile.getByLabel('2 checked in now')).toBeVisible();
      const tileButton=tile.getByRole('button',{name:'Scan or use keypad'});
      await expect(tileButton).toBeVisible();
      await expect(tileButton).toHaveCSS('background-color','rgb(183, 72, 0)');
      expect(await tile.evaluate(el=>{
        const style=getComputedStyle(el);
        const logo=document.querySelector('.stark-brand')!;
        return style.borderTopColor===getComputedStyle(logo).color;
      })).toBe(true);
      const [m,h,card,firstStudent]=await Promise.all([
        tileButton.boundingBox(),summary.boundingBox(),tile.boundingBox(),roster.locator('li[data-state]').first().boundingBox(),
      ]);
      expect(m!.y).toBeGreaterThanOrEqual(h!.y+h!.height);
      expect(m!.x+m!.width/2).toBeCloseTo(card!.x+card!.width/2,0);
      expect(firstStudent!.x).toBeCloseTo(card!.x,0);
      expect(firstStudent!.width).toBeCloseTo(card!.width,0);
      expect(firstStudent!.y-card!.y-card!.height).toBeGreaterThanOrEqual(12);
      const secondStudent=(await roster.locator('li[data-state]').nth(1).boundingBox())!;
      expect(secondStudent.x).toBeCloseTo(firstStudent!.x,0);
      expect(secondStudent.y).toBeGreaterThan(firstStudent!.y);
      if(preview&&width===390)await page.screenshot({path:preview+'/STARK kiosk after first check-in.png',animations:'disabled'});
    }
    // A full first column wraps to the top of the second column, even with the controls tile.
    await page.setViewportSize({width:744,height:524});
    entries=Array.from({length:18},(_,n)=>({name:'Sample Student '+(n+1),state:'in',changedAt:isoTime(n)}));
    await Promise.all([rosterLoaded(),refresh.click()]);
    const rows=roster.locator('li[data-state]');
    await expect(rows).toHaveCount(entries.length);
    const card=(await roster.locator('.kiosk-scan-tile').boundingBox())!;
    const coords=await rows.evaluateAll(elements=>elements.map(el=>{
      const box=el.getBoundingClientRect();
      return {x:box.x,y:box.y};
    }));
    const firstWrap=coords.findIndex(box=>box.x>card.x+1);
    expect(firstWrap).toBeGreaterThan(1);
    expect(coords[firstWrap].y).toBeCloseTo(card.y,0);
    const rowHeight=coords[firstWrap+1].y-coords[firstWrap].y;
    for(const spot of coords){
      const row=(spot.y-card.y)/rowHeight;
      expect(row).toBeCloseTo(Math.round(row),2);
    }
    if(preview)await page.screenshot({path:preview+'/STARK kiosk column overflow.png',animations:'disabled'});
    entries=[];
    await Promise.all([rosterLoaded(),refresh.click()]);
    await expect(roster.getByLabel('0 checked in now')).toBeVisible();
    await page.setViewportSize({width:744,height:524});
    expect(await expectHeaderAtTop()).toBeCloseTo(emptyTop,0);
  });
});

test('shows a masked ID only for a student without a name',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.route('**/api/v1/kiosk/status',r=>r.fulfill({json:{
    status:'active',rosterAvailable:true,device:{id:kioskId,label:'Classroom demo',activation:{id:activationId}},
  }}));
  await page.route('**/api/v1/kiosk/attendance/roster',r=>r.fulfill({json:{
    scope:'live',scopeId:activationId,entries:[
      {name:'Casey Sample',state:'in',changedAt:isoTime(0)},
      {name:null,maskedId:'••••0123',state:'in',changedAt:isoTime(1)},
      {name:null,state:'out',changedAt:isoTime(2)},
    ],
  }}));
  await page.goto('/kiosk/');
  const roster=page.getByRole('complementary',{name:'Checked in now'});
  const named=roster.locator('li[data-state]').filter({hasText:'Casey Sample'});
  await expect(named).toBeVisible();
  await expect(named).not.toContainText('••••');
  await expect(roster.getByText('ID ••••0123',{exact:true})).toBeVisible();
  await expect(roster.getByText('Name pending',{exact:true})).toBeVisible();
  if(preview)await page.screenshot({path:preview+'/STARK masked student ID.png',animations:'disabled'});
});


test('view-only kiosk explains an empty roster without misreporting a loading failure',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.route('**/api/v1/kiosk/status',r=>r.fulfill({json:{status:'active',rosterAvailable:true,
    device:{id:kioskId,label:'Sample kiosk',activation:{id:activationId}}}}));
  let available=false;
  await page.route('**/api/v1/kiosk/attendance/roster',r=>available?
    r.fulfill({json:{scope:'live',scopeId:activationId,entries:[]}}):r.fulfill({status:503,json:{error:'unavailable'}}));
  await page.goto('/kiosk/');
  await expect(page.getByText('Can’t load today’s check-ins. Trying again',{exact:true})).toBeVisible();
  await expect(page.getByText('No one has checked in today',{exact:true})).toHaveCount(0);
  await expect(page.getByLabel('0 checked in now')).toHaveCount(0);
  available=true;
  await page.getByRole('button',{name:'Refresh kiosk status and roster'}).click();
  await expect(page.getByText('No one has checked in today',{exact:true})).toBeVisible();
  await expect(page.getByRole('complementary',{name:'Checked in now'}).getByLabel('0 checked in now')).toBeVisible();
  if(preview)await page.screenshot({path:preview+'/view-only-empty-roster.png'});
});
