import { expect, test } from '@playwright/test';

test('revisiting admin tabs shows cached lists while reads are pending',async({page})=>{
  const date='2026-12-17T16:00:00.000Z';
  const owner={id:'owner',displayName:'Synthetic Owner',email:'owner@example.test',role:'SYSTEM_ADMIN',active:true,bound:true};
  let refetch=false;
  let finishKiosks!:()=>void;
  const kioskGate=new Promise<void>(resolve=>{finishKiosks=resolve;});
  let finishStudents!:()=>void;
  const studentGate=new Promise<void>(resolve=>{finishStudents=resolve;});
  let finishAdmins!:()=>void;
  const adminGate=new Promise<void>(resolve=>{finishAdmins=resolve;});

  await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:owner}}));
  await page.route('**/api/v1/auth/logout',route=>route.fulfill({status:204}));
  await page.route('**/api/v1/admin/users',async route=>{
    const refreshing=refetch;
    if(refreshing)await adminGate;
    return route.fulfill({json:{users:[owner,{...owner,id:'backup',email:refreshing?'new@example.test':'old@example.test'}]}});
  });
  await page.route('**/api/v1/admin/students',async route=>{
    const refreshing=refetch;
    if(refreshing)await studentGate;
    return route.fulfill({json:{students:[{id:'student',externalId:'000123',firstName:refreshing?'Updated':'Cached',lastName:'Student',preferredName:null,graduationYear:2028,active:true,updatedAt:date}]}});
  });
  await page.route('**/api/v1/admin/kiosks',async route=>{
    const refreshing=refetch;
    if(refreshing)await kioskGate;
    return route.fulfill({json:{devices:[{id:'kiosk',label:refreshing?'Updated kiosk':'Cached kiosk',status:'standby',registeredAt:date,lastSeenAt:null,revokedAt:null,activation:null}],activeActivationId:null}});
  });
  const nav=page.getByRole('navigation',{name:'Admin navigation'});
  const tab=(name:string)=>nav.getByRole('link',{name,exact:true});
  const management=page.getByRole('navigation',{name:'Settings navigation'});
  const manageTab=async(name:string)=>{
    if(!await management.isVisible())await tab('Settings').click();
    await management.getByRole('link',{name,exact:true}).click();
  };
  const showing=(name:string)=>page.getByText(name,{exact:true});
  try {
    await page.goto('/admin/?view=admins');
    await expect(showing('old@example.test')).toBeVisible();
    await tab('Students').click();
    await expect(showing('Cached Student')).toBeVisible();
    await manageTab('Kiosks');
    await expect(showing('Cached kiosk')).toBeVisible();

    refetch=true;
    const secondAdmins=page.waitForRequest('**/api/v1/admin/users');
    await manageTab('Users');
    await secondAdmins;
    await expect(showing('old@example.test')).toBeVisible();
    // A background request must not lock the tab bar.
    const secondStudents=page.waitForRequest('**/api/v1/admin/students');
    await tab('Students').click();
    await secondStudents;
    await expect(showing('Cached Student')).toBeVisible();
    finishStudents();
    await expect(showing('Updated Student')).toBeVisible();

    const secondKiosks=page.waitForRequest('**/api/v1/admin/kiosks');
    await manageTab('Kiosks');
    await secondKiosks;
    await expect(showing('Cached kiosk')).toBeVisible();
    finishKiosks();
    await expect(showing('Updated kiosk')).toBeVisible();

    finishAdmins();
    await manageTab('Users');
    await expect(showing('new@example.test')).toBeVisible();

    await page.getByRole('button',{name:'Sign out',exact:true}).click();
    await expect(page.getByRole('button',{name:'Sign in with Google'})).toBeVisible();
    await expect(showing('new@example.test')).toHaveCount(0);
  } finally {
    finishAdmins();
    finishStudents();
    finishKiosks();
  }
});

test('an expired session removes previously loaded tab data',async({page})=>{
  const user={id:'owner',displayName:'Synthetic Owner',email:'owner@example.test',role:'SYSTEM_ADMIN',active:true,bound:true};
  let expired=false;
  await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user}}));
  await page.route('**/api/v1/admin/users',route=>route.fulfill({json:{users:[user]}}));
  await page.route('**/api/v1/admin/students',route=>expired
    ?route.fulfill({status:401,json:{error:'not_authenticated'}})
    :route.fulfill({json:{students:[{id:'student',externalId:'000123',firstName:'Cached',lastName:'Student',preferredName:null,graduationYear:2028,active:true,updatedAt:'2026-12-17T16:00:00.000Z'}]}}));
  const nav=page.getByRole('navigation',{name:'Admin navigation'});
  await page.goto('/admin/?view=students');
  await expect(page.getByText('Cached Student',{exact:true})).toBeVisible();
  await nav.getByRole('link',{name:'Settings',exact:true}).click();
  await expect(page.getByRole('table',{name:'User accounts'})).toBeVisible();
  expired=true;
  await nav.getByRole('link',{name:'Students',exact:true}).click();
  await expect(page.getByRole('button',{name:'Sign in with Google'})).toBeVisible();
  await expect(page.getByText('Cached Student',{exact:true})).toHaveCount(0);
  await expect(nav).toHaveCount(0);
});
