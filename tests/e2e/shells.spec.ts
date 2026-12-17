import { test, expect } from '@playwright/test';

test('kiosk, enrollment and admin shells load independently', async ({ page }) => {
  await page.goto('/kiosk/');
  await expect(page.getByRole('heading', { name: 'Attendance kiosk' })).toBeVisible();
  await expect(page.getByText('Setup required')).toBeVisible();
  await page.goto('/enrollment/');
  await expect(page.getByRole('heading', { name: 'Enrollment unavailable' })).toBeVisible();
  await page.goto('/admin/');
  await expect(page.getByRole('heading', { name: 'Administration unavailable' })).toBeVisible();
});

test('staff access screen is restricted to admins and supports approvals', async ({page})=>{
  const owner={id:'owner',email:'synthetic-admin@gmail.com',displayName:'Synthetic Admin',role:'SYSTEM_ADMIN'};
  let currentRole='SYSTEM_ADMIN';
  const users=[{...owner,active:true,bound:true}];
  await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:{...owner,role:currentRole}}}));
  await page.route('**/api/v1/admin/users',async route=>{
    if(route.request().method()==='POST'){
      const data=route.request().postDataJSON();
      expect(data).toEqual({email:'synthetic-mentor@gmail.com',role:'MENTOR'});
      const user={...data,id:'mentor',displayName:null,active:true,bound:false};
      users.push(user);
      await route.fulfill({status:201,json:{user}});
    }else await route.fulfill({json:{users}});
  });
  await page.goto('/admin/');
  await expect(page.getByRole('heading',{name:'Staff access'})).toBeVisible();
  await page.getByLabel('Google email').fill('synthetic-mentor@gmail.com');
  await page.getByRole('button',{name:'Approve account'}).click();
  await expect(page.getByText('Awaiting first sign-in')).toBeVisible();
  await expect(page.getByText('synthetic-mentor@gmail.com',{exact:true})).toBeVisible();
  currentRole='MENTOR';
  await page.reload();
  await expect(page.getByText('Mentor',{exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Staff access'})).toHaveCount(0);
});
