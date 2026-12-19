import { test, expect, type Page } from '@playwright/test';

const preview=process.env.STARK_PREVIEW_DIR;
const user={id:'layout-admin',email:'layout-admin@example.test',displayName:'Classroom admin',
  role:'SYSTEM_ADMIN',active:true,bound:true};

async function sparseAdmin(page:Page){
  await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user}}));
  await page.route('**/api/v1/admin/users',route=>route.fulfill({json:{users:[user]}}));
  await page.route('**/api/v1/admin/kiosks',route=>route.fulfill({json:{devices:[],activeActivationId:null}}));
  await page.route('**/api/v1/admin/students',route=>route.fulfill({json:{students:[]}}));
  await page.goto('/admin/?view=kiosks');
  await expect(page.getByText('No registered kiosks')).toBeVisible();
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
    await navigation.getByRole('button',{name:'Students'}).click();
    await expect(page.getByText('No matching students',{exact:true})).toBeVisible();
    await expectDocked();
    await navigation.getByRole('button',{name:'Admins'}).click();
    await expect(page.getByRole('list',{name:'Admin accounts'})).toBeVisible();
    await expectDocked();
  });
}
