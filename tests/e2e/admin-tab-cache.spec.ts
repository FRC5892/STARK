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
  await page.route('**/api/v1/admin/students/search',async route=>{
    const refreshing=refetch;
    if(refreshing)await studentGate;
    return route.fulfill({json:{total:1,matched:1,hasMore:false,students:[{id:'student',externalId:'0000123',firstName:refreshing?'Updated':'Cached',lastName:'Student',preferredName:null,graduationYear:2028,active:true,updatedAt:date}]}});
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
    await management.getByRole('radio',{name,exact:true}).click();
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
    const secondStudents=page.waitForRequest('**/api/v1/admin/students/search');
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
  await page.route('**/api/v1/admin/students/search',route=>expired
    ?route.fulfill({status:401,json:{error:'not_authenticated'}})
    :route.fulfill({json:{total:1,matched:1,hasMore:false,students:[{id:'student',externalId:'0000123',firstName:'Cached',lastName:'Student',preferredName:null,graduationYear:2028,active:true,updatedAt:'2026-12-17T16:00:00.000Z'}]}}));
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

test('session rechecks preserve a draft during an outage, then clear the old scope when the role changes',async({page})=>{
  await page.clock.install();
  const owner={id:'owner',displayName:'Synthetic Owner',email:'owner@example.test',role:'SYSTEM_ADMIN'};
  let role=owner.role, unavailable=false, reads=0;
  await page.route('**/api/v1/auth/me',route=>{
    reads++;
    return unavailable?route.fulfill({status:503,json:{error:'authentication_unavailable'}}):
      route.fulfill({json:{user:{...owner,role}}});
  });
  let fresh=false;
  await page.route('**/api/v1/admin/users',route=>route.fulfill({json:{users:[owner,
    {...owner,id:'fixture',email:fresh?'fresh@example.test':'cached@example.test',displayName:null,active:true,bound:true}]}}));
  await page.route('**/api/v1/admin/students/search',route=>route.fulfill({json:{students:[],total:0,matched:0,hasMore:false}}));
  await page.route('**/api/v1/admin/attendance/reviews/count',route=>route.fulfill({json:{count:0}}));
  await page.route('**/api/v1/admin/enrollment/sessions/open',route=>route.fulfill({json:{sessions:[],pendingReviewCount:0}}));
  await page.goto('/admin/?view=admins');
  await expect(page.getByText('cached@example.test',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'User actions menu',exact:true}).click();
  await page.getByRole('menuitem',{name:'Add user',exact:true}).click();
  const input=page.getByLabel('Google account email');
  await expect(input).toBeEditable();
  await input.fill('draft@example.test');
  const resume=async()=>{
    const previous=reads;
    await page.clock.fastForward(1500);
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await expect.poll(()=>reads).toBeGreaterThan(previous);
  };
  unavailable=true;
  const failure=page.waitForResponse(response=>response.url().endsWith('/auth/me')&&response.status()===503);
  await resume();await failure;
  await expect(input).toHaveValue('draft@example.test');
  unavailable=false;
  const same=page.waitForResponse(response=>response.url().endsWith('/auth/me')&&response.status()===200);
  await resume();await same;
  await expect(input).toHaveValue('draft@example.test');
  role='MENTOR';
  await page.clock.fastForward(60_000);
  const nav=page.getByRole('navigation',{name:'Admin navigation'});
  await expect(nav.getByRole('link',{name:'Students'})).toHaveAttribute('aria-current','page');
  await expect(nav.getByRole('link',{name:'Settings'})).toHaveCount(0);
  await expect(input).toHaveCount(0);
  await expect(page.getByText('cached@example.test',{exact:true})).toHaveCount(0);
  role='SYSTEM_ADMIN';fresh=true;
  await resume();
  await expect(page.getByText('fresh@example.test',{exact:true})).toBeVisible();
  await expect(page.getByText('cached@example.test',{exact:true})).toHaveCount(0);
});

test('definite session expiry on resume hides private lists and removes saved searches',async({page})=>{
  await page.clock.install();
  const user={id:'owner',displayName:'Synthetic Owner',email:'owner@example.test',role:'SYSTEM_ADMIN'};
  const prefix='stark:admin-filters:v1:'+user.id+':';
  let expired=false;
  await page.route('**/api/v1/auth/me',route=>expired?route.fulfill({status:401,json:{error:'not_authenticated'}}):route.fulfill({json:{user}}));
  await page.route('**/api/v1/admin/students/search',route=>route.fulfill({json:{total:1,matched:1,hasMore:false,students:[{id:'student',externalId:'0000123',
    firstName:'Cached',lastName:'Student',preferredName:null,graduationYear:2028,active:true,updatedAt:'2026-12-17T16:00:00.000Z'}]}}));
  await page.route('**/api/v1/admin/enrollment/sessions/open',route=>route.fulfill({json:{sessions:[],pendingReviewCount:0}}));
  await page.goto('/admin/?view=students');
  await expect(page.getByText('Cached Student',{exact:true})).toBeVisible();
  await page.getByRole('searchbox',{name:'Search students'}).fill('Cached Student');
  await page.evaluate(key=>localStorage.setItem(key+'students.sort',JSON.stringify('year')),prefix);
  expired=true;
  await page.clock.fastForward(1500);
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await expect(page.getByRole('button',{name:'Sign in with Google'})).toBeVisible();
  await expect(page.getByText('Cached Student',{exact:true})).toHaveCount(0);
  expect(await page.evaluate(key=>sessionStorage.getItem(key+'students.search'),prefix)).toBeNull();
  expect(await page.evaluate(key=>localStorage.getItem(key+'students.sort'),prefix)).toBe('"year"');
});

test('private roster locks after fifteen minutes without identity verification',async({page})=>{
  await page.clock.install();
  const user={id:'owner',displayName:'Synthetic Owner',email:'owner@example.test',role:'SYSTEM_ADMIN'};
  let offline=false,stalled=false;
  let begin!:()=>void,release!:()=>void;
  const pending=new Promise<void>(resolve=>{begin=resolve;});
  const hold=new Promise<void>(resolve=>{release=resolve;});
  await page.route('**/api/v1/auth/me',async route=>{
    if(!offline)return route.fulfill({json:{user}});
    if(!stalled){
      stalled=true;begin();await hold;
      // The old response may be aborted at the privacy deadline, or by the
      // normal request timeout. It must never revive the closed access scope.
      await route.fulfill({json:{user}}).catch(()=>{});
      return;
    }
    return route.fulfill({status:503,json:{error:'authentication_unavailable'}});
  });
  await page.route('**/api/v1/admin/students/search',route=>route.fulfill({json:{total:1,matched:1,hasMore:false,students:[
    {id:'student',externalId:'••••0123',firstName:'Cached',lastName:'Student',preferredName:null,graduationYear:2028,active:true} ]}}));
  await page.route('**/api/v1/admin/enrollment/sessions/open',route=>route.fulfill({json:{sessions:[],pendingReviewCount:0}}));
  await page.goto('/admin/?view=students');
  await expect(page.getByText('Cached Student',{exact:true})).toBeVisible();
  offline=true;
  await page.clock.fastForward(5*60*1000);
  await pending;
  await expect(page.getByText('Cached Student',{exact:true})).toBeVisible();
  await page.clock.fastForward(11*60*1000);
  await expect(page.getByText('Cached Student',{exact:true})).toHaveCount(0);
  release();
  await expect(page.getByText('Cached Student',{exact:true})).toHaveCount(0);
  offline=false;
  await page.clock.fastForward(1500);
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await expect(page.getByText('Cached Student',{exact:true})).toBeVisible();
});
