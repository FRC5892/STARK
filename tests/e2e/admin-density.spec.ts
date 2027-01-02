import {expect,test} from '@playwright/test';

const rows=Array.from({length:24},(_,index)=>({
  id:'demo-'+index,studentName:'Fictional Student '+String(index+1).padStart(2,'0'),
  completedMs:(index+1)*3_600_000,approvedMs:0,totalMs:(index+1)*3_600_000,
  pendingCount:index%4===0?1:0,meetingCount:index+1,sessionCount:index+1,lastAttendedDay:'2027-01-01',
}));

test('Admin increases desktop density without reducing mobile or touch controls',async({page,browser,baseURL})=>{
  const mock=async(p:typeof page)=>{
    await p.route('**/api/v1/auth/me',r=>r.fulfill({json:{user:{id:'density-mentor',displayName:'Demo Mentor',email:'demo@example.test',role:'MENTOR'}}}));
    await p.route('**/api/v1/admin/attendance/reviews/count',r=>r.fulfill({json:{count:7}}));
    await p.route('**/api/v1/admin/attendance/reports?*',r=>r.fulfill({json:{students:rows,hasMore:false,maxTotalMs:rows.at(-1)!.totalMs}}));
  };
  await mock(page);
  await page.emulateMedia({colorScheme:'dark'});
  await page.setViewportSize({width:951,height:850});
  await page.goto('/admin/?view=reports');
  const shell=page.locator('.admin-shell');
  const table=page.getByRole('table',{name:'Attendance totals by student'});
  const row=table.getByRole('row').filter({hasText:'Fictional Student 01'});
  await expect(row).toBeVisible();
  await expect(shell).toHaveAttribute('data-scaling','100%');
  const size=async()=>row.evaluate(el=>({height:el.getBoundingClientRect().height,font:parseFloat(getComputedStyle(el.querySelector('td')!).fontSize)}));
  const normal=await size();
  await page.setViewportSize({width:1280,height:850});
  await expect(shell).toHaveAttribute('data-scaling','90%');
  await expect.poll(async()=> (await size()).height).toBeLessThan(normal.height);
  expect((await size()).font).toBeLessThan(normal.font);
  expect((await table.boundingBox())!.width).toBeGreaterThan(1120);
  const menu=page.getByRole('button',{name:'Hours filters'});
  await expect(menu).toBeVisible();
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/admin-density-desktop.png',animations:'disabled'});
  await page.emulateMedia({colorScheme:'light'});
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/admin-density-light.png',animations:'disabled'});
  await menu.click();
  const dialog=page.getByRole('dialog',{name:'Filters',exact:true});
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
  await expect(page.getByRole('list',{name:'Attendance totals by student'})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const touch=await browser.newContext({viewport:{width:1280,height:850},hasTouch:true,isMobile:true,baseURL});
  try{
    const wideTouch=await touch.newPage();
    await mock(wideTouch);
    await wideTouch.goto('/admin/?view=reports');
    await expect(wideTouch.locator('.admin-shell')).toHaveAttribute('data-scaling','100%');
  }finally{await touch.close();}
});
