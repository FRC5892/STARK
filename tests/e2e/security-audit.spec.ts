import { expect, test } from '@playwright/test';

const admin={id:'sample-owner',email:'admin@example.test',displayName:'Sample Admin',role:'SYSTEM_ADMIN',active:true,bound:true};
const mentor={id:'sample-mentor',email:'mentor@example.test',displayName:'Sample Mentor',role:'MENTOR',active:true,bound:true};
const auditLog=(id:string,action:string)=>({id,action,actorId:admin.id,targetUserId:mentor.id,occurredAt:'2026-12-20T04:31:00Z'});

test('the security audit loads on demand, retries in a dialog and stays closed across reload',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user:admin}}));
  await page.route('**/api/v1/admin/users',r=>r.fulfill({json:{users:[admin,mentor]}}));
  let reads=0;
  await page.route('**/api/v1/admin/security-logs?*',r=>{
    expect(r.request().method()).toBe('GET');
    reads++;
    if(reads===1)return r.fulfill({status:503,json:{error:'temporarily_unavailable'}});
    return r.fulfill({json:{logs:[auditLog('sample',reads===2?'USER_ADDED_MENTOR':'USER_ROLE_MENTOR_TO_SYSTEM_ADMIN'),auditLog('older','GOOGLE_IDENTITY_BOUND')]}});
  });
  await page.goto('/admin/?view=admins');
  const trigger=page.getByRole('button',{name:'User actions menu',exact:true});
  const activity=page.getByRole('region',{name:'User history entries'});
  await expect(trigger).toBeVisible();
  await expect(trigger).toHaveAttribute('aria-expanded','false');
  await expect(activity).toHaveCount(0);
  expect(reads).toBe(0);
  const preview=process.env.STARK_PREVIEW_DIR;
  if(preview){await trigger.screenshot({path:preview+'/Admin security audit closed.png',animations:'disabled'});await expect(page.getByText('Sample Mentor',{exact:true})).toBeVisible();await page.screenshot({path:preview+'/Admin users flow.png',animations:'disabled'});}

  await trigger.press('Space');
  await expect(page.getByRole('menu',{name:'User actions menu'})).toBeVisible();
  const addItem=page.getByRole('menuitem',{name:'Add user',exact:true});
  await expect(addItem).toBeFocused();
  await addItem.press('ArrowDown');
  await page.getByRole('menuitem',{name:'History',exact:true}).press('Enter');
  await expect(page.getByRole('dialog',{name:'User history'})).toBeVisible();
  await expect(activity.getByRole('alert')).toHaveText('Could not load user history');
  expect(reads).toBe(1);
  await activity.getByRole('button',{name:'Retry',exact:true}).click();
  await expect(activity.getByText('User added as Mentor',{exact:true})).toBeVisible();
  await expect(activity.getByRole('listitem').filter({hasText:'User added as Mentor'}).getByText(mentor.email,{exact:true})).toBeVisible();
  await expect(activity.getByRole('listitem')).toHaveCount(2);
  await expect(activity.getByText('First Google sign-in',{exact:true})).toBeVisible();
  expect(reads).toBe(2);
  if(preview)await page.screenshot({path:preview+'/Admin security audit open.png',fullPage:true,animations:'disabled'});

  await page.reload();
  await expect(trigger).toHaveAttribute('aria-expanded','false');
  await expect(activity).toHaveCount(0);
  expect(reads).toBe(2);
  await trigger.click();
  await page.getByRole('menuitem',{name:'History',exact:true}).click();
  await expect(activity.getByText('Role changed from Mentor to System Admin',{exact:true})).toBeVisible();
  expect(reads).toBe(3);
});
