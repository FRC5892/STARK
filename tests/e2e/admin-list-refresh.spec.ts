import { expect, test } from '@playwright/test';

test('a failed kiosk refresh keeps the last successful update, and a later retry advances it',async({page})=>{
  await page.setViewportSize({width:320,height:720});
  const original='2026-12-18T06:00:00.000Z';
  const later='2026-12-18T06:05:00.000Z';
  await page.clock.setFixedTime(new Date(original));
  const owner={id:'owner',email:'admin@example.test',displayName:'Synthetic Admin',role:'SYSTEM_ADMIN'};
  await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:owner}}));
  let calls=0;
  let mode:'success'|'fail'|'flaky'='success';
  const devices=(label:string)=>[{id:'kiosk',label,status:'standby',registeredAt:original,lastSeenAt:null,revokedAt:null,activation:null}];
  await page.route('**/api/v1/admin/kiosks',route=>{
    calls++;
    if(mode==='fail'||(mode==='flaky'&&calls===1))return route.fulfill({status:503,json:{error:'temporarily_unavailable'}});
    return route.fulfill({json:{devices:devices(mode==='flaky'?'Updated kiosk':'Original kiosk'),activeActivationId:null}});
  });

  await page.goto('/admin/?view=kiosks');
  const actions=page.getByRole('group',{name:'Kiosk actions'});
  const refresh=actions.getByRole('button',{name:'Refresh'});
  const lastUpdated=refresh.locator('time');
  await expect(page.getByText('Original kiosk',{exact:true})).toBeVisible();
  await expect(lastUpdated).toHaveAttribute('datetime',original);
  const label=refresh.getByText('Last updated',{exact:true});
  await expect(label).toBeVisible();
  await expect(refresh).toHaveAccessibleDescription(/Last updated/);
  const [addBox,toolbarBox,labelBox,refreshBox]=await Promise.all([
    actions.getByRole('button',{name:'Add kiosk'}).boundingBox(),
    actions.boundingBox(),label.boundingBox(),refresh.boundingBox(),
  ]);
  expect(addBox&&toolbarBox&&labelBox&&refreshBox).toBeTruthy();
  expect(Math.abs(addBox!.x-toolbarBox!.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(refreshBox!.x+refreshBox!.width-toolbarBox!.x-toolbarBox!.width)).toBeLessThanOrEqual(1);
  expect(labelBox!.x).toBeGreaterThan(refreshBox!.x);
  expect(labelBox!.x+labelBox!.width).toBeLessThan(refreshBox!.x+refreshBox!.width);
  expect(Math.abs((addBox!.y+addBox!.height/2)-(refreshBox!.y+refreshBox!.height/2))).toBeLessThanOrEqual(1);
  await expect(refresh).toBeEnabled();

  mode='fail';calls=0;
  await label.click();
  await expect.poll(()=>calls).toBe(2);
  await expect(refresh).toBeEnabled();
  await expect(lastUpdated).toHaveAttribute('datetime',original);
  await expect(page.getByText('Original kiosk',{exact:true})).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);

  await page.clock.setFixedTime(new Date(later));
  mode='flaky';calls=0;
  await refresh.click();
  await expect(page.getByText('Updated kiosk',{exact:true})).toBeVisible();
  await expect(lastUpdated).toHaveAttribute('datetime',later);
  expect(calls).toBe(2);
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
