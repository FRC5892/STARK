import {expect,test} from '@playwright/test';

test('the standalone layout check compares viewport geometry without STARK API requests',async({page})=>{
  await page.setViewportSize({width:360,height:650});
  const api:string[]=[];
  page.on('request',r=>{if(new URL(r.url()).pathname.startsWith('/api/'))api.push(r.url());});
  await page.goto('/kiosk/layout-check/index.html');
  const table=page.getByRole('table',{name:'Viewport measurements in CSS pixels'});
  const width=table.getByRole('row',{name:/Layout width/});
  await expect(width.getByRole('cell')).toHaveText(['—','360 × 650']);
  await page.getByRole('button',{name:'Save baseline'}).click();
  await page.setViewportSize({width:320,height:600});
  await page.getByRole('button',{name:'Compare now'}).click();
  await expect(width.getByRole('cell')).toHaveText(['360 × 650','320 × 600']);
  await expect(table.getByRole('row',{name:/Orange line top/}).getByRole('cell')).toHaveText(['0','0']);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  expect(api).toEqual([]);
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/STARK Split Screen layout check.png',fullPage:true,animations:'disabled'});
});
