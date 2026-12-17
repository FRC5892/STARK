import { test,expect,type Locator } from '@playwright/test';

async function controlStyle(control:Locator) {
  await expect(control).toBeVisible();
  return control.evaluate(el=>{
    const s=getComputedStyle(el);
    return [s.fontFamily,s.fontSize,s.fontWeight,s.lineHeight,s.minHeight,s.borderRadius,s.padding,s.backgroundColor,s.color,s.borderColor];
  });
}
for(const width of [320,951]) {
  test(`dark surfaces, primary and secondary controls agree at ${width}px`,async({page})=>{
    await page.setViewportSize({width,height:720});
    await page.emulateMedia({colorScheme:'dark'});
    await page.route('**/api/v1/auth/me',route=>route.fulfill({status:401,json:{error:'not_authenticated'}}));
    await page.route('**/api/v1/kiosk/status',route=>route.fulfill({json:{status:'unpaired'}}));
    await page.goto('/admin/');
    const adminPrimary=await controlStyle(page.getByRole('link',{name:'Sign in with Google'}));
    const adminSecondary=await controlStyle(page.getByRole('button',{name:'Reload app'}));
    await page.goto('/kiosk/');
    const kioskPrimary=await controlStyle(page.getByRole('button',{name:'Generate pairing code'}));
    const kioskSecondary=await controlStyle(page.getByRole('button',{name:'Reload app'}));
    expect(kioskPrimary).toEqual(adminPrimary);
    expect(kioskSecondary).toEqual(adminSecondary);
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
