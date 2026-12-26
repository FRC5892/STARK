import {expectLargeActions,expectStandardFields,expectAddDialogRhythm} from './shared-form-checks';
import {test,expect} from '@playwright/test';

test('Admin request errors retain their operation-specific messages and do not retry writes',async({page})=>{
  await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:{id:'synthetic-owner',email:'owner@example.test',role:'SYSTEM_ADMIN'}}}));
  await page.route('**/api/v1/admin/attendance/reviews/count',route=>route.fulfill({json:{count:0}}));
  await page.route('**/api/v1/admin/kiosks',route=>route.fulfill({json:{devices:[]}}));
  let attempts=0;
  await page.route('**/api/v1/admin/kiosks/pair',route=>{
    expect(route.request().method()).toBe('POST');
    expect(route.request().headers()['content-type']).toBe('application/json');
    expect(route.request().postDataJSON()).toEqual({code:'DEMO123',label:'Synthetic kiosk'});
    attempts++;
    if(attempts===1)return route.fulfill({status:400,json:{error:'pairing_invalid'}});
    if(attempts===3)return route.fulfill({status:400,json:{error:'constructor'}});
    return route.fulfill({status:503,contentType:'text/html',body:'Service unavailable'});
  });
  await page.goto('/admin/?view=kiosks');
  await page.getByRole('button',{name:'Kiosk actions menu',exact:true}).click();
  await page.getByRole('menuitem',{name:'Add kiosk',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Add kiosk'});
  await expectStandardFields(dialog,2);
  await expectLargeActions(dialog);
  await expectAddDialogRhythm(dialog);
  await dialog.getByLabel('Pairing code').fill('demo123');
  await dialog.getByLabel('Kiosk name').fill('Synthetic kiosk');
  const add=dialog.getByRole('button',{name:'Add',exact:true});
  await add.click();
  await expect(dialog.getByRole('alert')).toHaveText('The pairing code is invalid, expired or already used. Ask the kiosk for a new code.');
  expect(attempts).toBe(1);
  await add.click();
  await expect(dialog.getByRole('alert')).toHaveText('Could not complete the request. Try again.');
  expect(attempts).toBe(2);
  await add.click();
  await expect.poll(()=>attempts).toBe(3);
  await expect(dialog.getByRole('alert')).toHaveText('Could not complete the request. Try again.');
  await expect(dialog.getByLabel('Kiosk name')).toHaveValue('Synthetic kiosk');
});
