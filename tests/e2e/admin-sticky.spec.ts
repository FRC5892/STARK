import { test, expect, type Page } from '@playwright/test';

const preview=process.env.STARK_PREVIEW_DIR;
const user={id:'layout-admin',email:'layout-admin@example.test',displayName:'Classroom admin',
  role:'SYSTEM_ADMIN',active:true,bound:true};

async function sparseAdmin(page:Page){
  await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user}}));
  await page.route('**/api/v1/admin/users',route=>route.fulfill({json:{users:[user]}}));
  await page.route('**/api/v1/admin/kiosks',route=>route.fulfill({json:{devices:[],activeActivationId:null}}));
  await page.route('**/api/v1/admin/students/search',route=>route.fulfill({json:{students:[],total:0,matched:0,hasMore:false}}));
  await page.goto('/admin/?view=kiosks');
  await expect(page.getByText('No kiosks yet')).toBeVisible();
}

for(const {width,height,inset} of [
  {width:390,height:844,inset:0},
  {width:390,height:844,inset:47},
  {width:669,height:840,inset:47},
]){
  test(`sparse Admin tabs dock at ${width}px with a ${inset}px top inset`,async({page})=>{
    await page.setViewportSize({width,height});
    await page.emulateMedia({colorScheme:'dark'});
    await sparseAdmin(page);
    await page.evaluate(top=>document.documentElement.style.setProperty('--admin-tab-top-inset',top+'px'),inset);
    const navigation=page.getByRole('navigation',{name:'Admin navigation'});
    async function expectDocked(capture=false){
      await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
      if(capture&&preview)await page.screenshot({path:`${preview}/admin-sticky-${width}-${inset}.png`});
      await expect.poll(()=>navigation.evaluate(el=>[
        Math.round(el.parentElement!.getBoundingClientRect().top),
        Math.round(el.getBoundingClientRect().top)
      ]),{timeout:2000}).toEqual([0,inset]);
      expect(await page.evaluate(()=>scrollY)).toBeGreaterThan(0);
      expect(await navigation.evaluate(nav=>{
        const dock=nav.parentElement!;
        const bar=dock.getBoundingClientRect();
        const shell=dock.closest('.admin-shell')!.getBoundingClientRect();
        return Math.abs(bar.left-shell.left)<=1&&Math.abs(bar.right-shell.right)<=1;
      })).toBe(true);
    }
    await expectDocked(true);
    const manage=navigation.getByRole('link',{name:'Settings',exact:true});
    const management=page.getByRole('navigation',{name:'Settings navigation'});
    await expect(manage).toHaveAttribute('aria-current','page');
    await expect(management.getByRole('radio',{name:'Kiosks'})).toHaveAttribute('aria-checked','true');
    const students=navigation.getByRole('link',{name:'Students'});
    await expect(students).toHaveAttribute('href','/admin/?view=students');
    await students.press('Enter');
    await expect(students).toHaveAttribute('aria-current','page');
    await expect(page.getByText('No students yet',{exact:true})).toBeVisible();
    await expectDocked();
    await expect(management).toHaveCount(0);
    await manage.click();
    await expect(management.getByRole('radio',{name:'Kiosks'})).toHaveAttribute('aria-checked','true');
    await management.getByRole('radio',{name:'Users'}).click();
    await expect(page.getByRole('list',{name:'User accounts'})).toBeVisible();
    await expectDocked();
  });
}

test('Admin reserves its viewport before sign-in and docks with a delayed empty list after resize',async({page})=>{
  await page.setViewportSize({width:390,height:520});
  await page.emulateMedia({colorScheme:'dark'});
  await page.addInitScript(()=>{
    document.addEventListener('DOMContentLoaded',()=>document.documentElement.style.setProperty('--admin-tab-top-inset','47px'));
  });
  let releaseAuth!:()=>void, releaseList!:()=>void;
  const authGate=new Promise<void>(resolve=>{releaseAuth=resolve;});
  const listGate=new Promise<void>(resolve=>{releaseList=resolve;});
  await page.route('**/api/v1/auth/me',async route=>{
    await authGate;
    await route.fulfill({json:{user}});
  });
  await page.route('**/api/v1/admin/kiosks',async route=>{
    await listGate;
    await route.fulfill({json:{devices:[],activeActivationId:null}});
  });
  const shell=page.locator('.admin-shell');
  const nav=page.getByRole('navigation',{name:'Admin navigation'});
  const expectFullHeight=async(width:number,height:number)=>{
    await page.setViewportSize({width,height});
    await expect.poll(()=>shell.evaluate(el=>el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(height);
  };
  const expectDocked=async()=>{
    await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
    await expect.poll(()=>nav.evaluate(el=>[
      Math.round(el.parentElement!.getBoundingClientRect().top),
      Math.round(el.getBoundingClientRect().top),
    ])).toEqual([0,47]);
  };
  try {
    await page.goto('/admin/?view=kiosks',{waitUntil:'domcontentloaded'});
    await expect(page.getByText('Checking sign-in…')).toBeVisible();
    await expectFullHeight(390,844);
    releaseAuth();
    await expect(nav).toBeVisible();
    // The list is still unresolved. A shorter tab strip must not change the
    // scroll range required to dock, even as the visual viewport changes.
    await nav.getByRole('link').evaluateAll(links=>links.forEach(link=>Object.assign(link.style,{minHeight:'32px',blockSize:'32px',paddingBlock:'0'})));
    await expectFullHeight(669,720);
    await expectDocked();
    releaseList();
    await expect(page.getByText('No kiosks yet')).toBeVisible();
    await expectFullHeight(390,844);
    await expectDocked();
    if(preview)await page.screenshot({path:preview+'/admin-sticky-after-viewport-change.png'});
  } finally {
    releaseAuth();
    releaseList();
  }
});

test('the Admin header paints above the sticky inset before the tabs reach it',async({page})=>{
  await page.setViewportSize({width:390,height:650});
  await page.emulateMedia({colorScheme:'dark'});
  await sparseAdmin(page);
  await page.addStyleTag({content:'html { --admin-tab-top-inset:76px; } .admin-shell { padding-top:76px; }'});
  const heading=page.locator('.admin-heading');
  const title=heading.getByRole('heading',{name:'STARK Admin'});
  const navigation=page.getByRole('navigation',{name:'Admin navigation'});
  await page.evaluate(()=>window.scrollTo(0,24));
  await expect.poll(()=>page.evaluate(()=>scrollY)).toBe(24);
  const [h,label,nav]=await Promise.all([heading.boundingBox(),title.boundingBox(),navigation.boundingBox()]);
  expect(label!.y).toBeLessThan(76);
  expect(label!.y+label!.height).toBeGreaterThan(76);
  expect(h!.y+h!.height).toBeLessThan(nav!.y);
  const layers=await page.evaluate(()=>{
    const header=document.querySelector('.admin-heading')!;
    const dock=document.querySelector('.admin-nav-dock')!;
    return {heading:Number(getComputedStyle(header).zIndex),dock:Number(getComputedStyle(dock).zIndex),paint:getComputedStyle(dock,'::before').height};
  });
  expect(layers.paint).toBe('76px');
  expect(layers.heading).toBeGreaterThan(layers.dock);
  if(preview){
    await page.screenshot({path:preview+'/Admin Split Screen header fixed.png'});
    const old=await page.addStyleTag({content:'.admin-heading:not(.admin-heading-auth) { position:static; z-index:auto; }'});
    await page.screenshot({path:preview+'/Admin Split Screen header before.png'});
    await old.evaluate(el=>el.remove());
  }
  await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
  await expect.poll(()=>navigation.evaluate(el=>Math.round(el.getBoundingClientRect().top))).toBe(76);
});


for(const width of [390,1100]){
  test(`Admin header has a smaller gap above the main tab bar at ${width}px`,async({page})=>{
    await page.setViewportSize({width,height:844});
    await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
    await sparseAdmin(page);
    const navigation=page.getByRole('navigation',{name:'Admin navigation'});
    const geometry=()=>navigation.evaluate(nav=>{
      const header=document.querySelector('.admin-heading')!.getBoundingClientRect();
      const content=document.querySelector('.admin-tab-content')!.getBoundingClientRect();
      const main=nav.getBoundingClientRect();
      const dock=nav.parentElement!.getBoundingClientRect();
      return {above:Math.round(main.top-header.bottom),below:Math.round(content.top-dock.bottom)};
    });
    await expect.poll(geometry).toEqual({above:12,below:24});
    if(preview)await page.screenshot({path:`${preview}/Admin compact main tabs ${width}.png`,animations:'disabled'});
    await page.evaluate(()=>document.documentElement.style.setProperty('--admin-tab-top-inset','47px'));
    await expect.poll(geometry).toEqual({above:12,below:24});
  });
}


for(const width of [320,390,1100]){
  test(`Settings segments stay accessible and preserve routes at ${width}px`,async({page})=>{
    await page.setViewportSize({width,height:844});
    await sparseAdmin(page);
    const primary=page.getByRole('navigation',{name:'Admin navigation'});
    const secondary=page.getByRole('navigation',{name:'Settings navigation'});
    const group=secondary.getByLabel('Settings section',{exact:true});
    const users=group.getByRole('radio',{name:'Users',exact:true});
    const kiosks=group.getByRole('radio',{name:'Kiosks',exact:true});
    await expect(primary.getByRole('link',{name:'Settings'})).toHaveAttribute('aria-current','page');
    await expect(kiosks).toHaveAttribute('aria-checked','true');
    await expect(group).toBeVisible();
    const heights=await group.getByRole('radio').evaluateAll(items=>items.map(item=>Math.round(item.getBoundingClientRect().height)));
    expect(heights).toEqual([40,40,40]);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await users.press('Space');
    await expect(page).toHaveURL(/view=admins/);
    await expect(users).toHaveAttribute('aria-checked','true');
    await expect(page.getByRole('heading',{name:'Users'})).toBeVisible();
    await kiosks.click();
    await expect(page).toHaveURL(/view=kiosks/);
    await expect(kiosks).toHaveAttribute('aria-checked','true');
    await page.reload();
    await expect(kiosks).toHaveAttribute('aria-checked','true');
    await expect(page.getByText('No kiosks yet')).toBeVisible();
  });
}
