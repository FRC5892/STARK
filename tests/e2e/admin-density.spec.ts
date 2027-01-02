import {expect,test} from '@playwright/test';
import {rosterPage} from './roster-fixture';

const rows=Array.from({length:24},(_,index)=>({
  id:'demo-'+index,firstName:'Fictional',lastName:'Student '+String(index+1).padStart(2,'0'),externalId:String(9900000+index),graduationYear:2028,active:true,preferredName:null,
  completedMs:(index+1)*3_600_000,approvedMs:0,totalMs:(index+1)*3_600_000,
  pendingCount:index%4===0?1:0,meetingCount:index+1,sessionCount:index+1,lastAttendedDay:'2027-01-01',
}));

test('Admin increases desktop density without reducing mobile or touch controls',async({page,browser,baseURL})=>{
  let displayName:string|null='Demo Mentor';
  let email='demo@example.test';
  const mock=async(p:typeof page)=>{
    await p.route('**/api/v1/auth/me',r=>r.fulfill({json:{user:{id:'density-mentor',displayName,email,role:'MENTOR'}}}));
    await p.route('**/api/v1/admin/attendance/reviews/count',r=>r.fulfill({json:{count:7}}));
    await p.route('**/api/v1/admin/students/search',r=>rosterPage(r,rows));
  };
  await mock(page);
  await page.emulateMedia({colorScheme:'dark'});
  await page.setViewportSize({width:951,height:850});
  await page.goto('/admin/?view=students');
  const shell=page.locator('.admin-shell');
  const table=page.getByRole('table',{name:'Students'});
  const row=table.getByRole('row').filter({hasText:'Fictional Student 01'});
  await expect(row).toBeVisible();
  await expect(shell).toHaveAttribute('data-scaling','100%');
  const size=async()=>row.evaluate(el=>({height:el.getBoundingClientRect().height,font:parseFloat(getComputedStyle(el.querySelector('td')!).fontSize)}));
  const normal=await size();
  await page.setViewportSize({width:1280,height:850});
  await expect(shell).toHaveAttribute('data-scaling','90%');
  const header=page.locator('.admin-heading');
  const identity=header.locator('.admin-identity');
  const actions=header.getByRole('group',{name:'App actions'});
  const name=header.locator('.admin-identity-name');
  const role=header.locator('.admin-role-badge');
  await expect.poll(async()=>{
    const [nameBox,roleBox,buttonBox]=await Promise.all([name.boundingBox(),role.boundingBox(),actions.boundingBox()]);
    return !!nameBox&&!!roleBox&&!!buttonBox&&Math.abs(nameBox.y+nameBox.height/2-roleBox.y-roleBox.height/2)<=1&&Math.abs(roleBox.y+roleBox.height/2-buttonBox.y-buttonBox.height/2)<=1;
  }).toBe(true);
  expect(await name.evaluate(el=>getComputedStyle(el).fontSize)).toEqual(await role.evaluate(el=>getComputedStyle(el).fontSize));

  await expect.poll(async()=>{
    const [title,who,buttons]=await Promise.all([header.getByRole('heading',{level:1}).boundingBox(),identity.boundingBox(),actions.boundingBox()]);
    return !!title&&!!who&&!!buttons&&title.x+title.width<=who.x&&who.x+who.width<=buttons.x&&who.y<buttons.y+buttons.height&&who.y+who.height>buttons.y;
  }).toBe(true);

  await expect.poll(async()=> (await size()).height).toBeLessThan(normal.height);
  expect((await size()).font).toBeLessThan(normal.font);
  expect((await table.boundingBox())!.width).toBeGreaterThan(1120);
  const menu=page.getByRole('button',{name:'Hours filters'});
  await expect(menu).toBeVisible();
  if(process.env.STARK_PREVIEW_DIR){
    await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/admin-density-desktop.png',animations:'disabled'});
    await header.screenshot({path:process.env.STARK_PREVIEW_DIR+'/admin-header-desktop.png',animations:'disabled'});
  }
  await page.emulateMedia({colorScheme:'light'});
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/admin-density-light.png',animations:'disabled'});
  await menu.click();
  const dialog=page.getByRole('dialog',{name:'Filters and sorting',exact:true});
  const apply=dialog.getByRole('button',{name:'Apply filters'});
  await expect(apply).toBeVisible();
  await expect.poll(()=>dialog.evaluate(el=>{
    const field=el.querySelector('.rt-TextFieldRoot') as HTMLElement|null;
    const button=el.querySelector('button[type=submit]') as HTMLElement|null;
    return !!field&&!!button&&field.offsetHeight>=32&&Math.abs(field.offsetHeight-button.offsetHeight)<=1;
  })).toBe(true);
  await dialog.getByRole('button',{name:'Close filters'}).click();
  await page.setViewportSize({width:390,height:850});
  await expect(shell).toHaveAttribute('data-scaling','100%');
  await expect(page.getByRole('list',{name:'Students'})).toBeVisible();
  await expect.poll(async()=>{
    const [who,buttons]=await Promise.all([identity.boundingBox(),actions.boundingBox()]);
    return !!who&&!!buttons&&who.y>=buttons.y+buttons.height;
  }).toBe(true);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/admin-header-phone.png',animations:'disabled'});
  await page.setViewportSize({width:1024,height:850});
  displayName=null;email='synthetic-'+('long'.repeat(50))+'@example.test';
  await page.reload();
  await expect(header.getByText(email,{exact:true})).toBeVisible();
  await expect(header.getByText('Mentor',{exact:true})).toBeVisible();
  await expect(actions.getByRole('button',{name:'Sign out'})).toBeInViewport();
  const [longIdentity,desktopActions]=await Promise.all([identity.boundingBox(),actions.boundingBox()]);
  expect(longIdentity!.x+longIdentity!.width).toBeLessThanOrEqual(desktopActions!.x);
  await expect.poll(async()=>{
    const [nameBox,roleBox]=await Promise.all([name.boundingBox(),role.boundingBox()]);
    return !!nameBox&&!!roleBox&&Math.abs(nameBox.y+nameBox.height/2-roleBox.y-roleBox.height/2)<=1;
  }).toBe(true);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(1024);

  const touch=await browser.newContext({viewport:{width:1280,height:850},hasTouch:true,isMobile:true,baseURL});
  try{
    const wideTouch=await touch.newPage();
    await mock(wideTouch);
    await wideTouch.goto('/admin/?view=students');
    await expect(wideTouch.locator('.admin-shell')).toHaveAttribute('data-scaling','100%');
    const touchHeader=wideTouch.locator('.admin-heading');
    await expect.poll(async()=>{
      const [who,buttons]=await Promise.all([touchHeader.locator('.admin-identity').boundingBox(),touchHeader.getByRole('group',{name:'App actions'}).boundingBox()]);
      return !!who&&!!buttons&&who.y>=buttons.y+buttons.height;
    }).toBe(true);

  }finally{await touch.close();}
});
