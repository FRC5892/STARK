import { expect, test } from '@playwright/test';

const goldenSection=(3-Math.sqrt(5))/2;
for(const viewport of [{width:390,height:844},{width:1280,height:800},{width:844,height:390},{width:320,height:220}]){
  test(`Admin sign-in and loading use the same placement at ${viewport.width}×${viewport.height}`,async({page})=>{
    await page.setViewportSize(viewport);
    let release!:()=>void;
    const gate=new Promise<void>(resolve=>{release=resolve;});
    await page.route('**/api/v1/auth/me',async route=>{
      await gate;
      await route.fulfill({status:401,json:{error:'not_authenticated'}});
    });
    const heading=page.getByRole('heading',{name:'STARK Admin',exact:true});
    const pending=page.getByRole('status').filter({hasText:'Checking sign-in…'});
    const signIn=page.getByRole('button',{name:'Sign in with Google'});
    const reload=page.getByRole('button',{name:'Reload app'});
    const checkPlacement=async (content:typeof pending)=>{
      await expect(content).toBeVisible();
      const block=await content.evaluate(el=>{
        const heading=el.closest('main')!.querySelector('h1')!.getBoundingClientRect();
        const end=(el.closest('form')??el.parentElement!).getBoundingClientRect();
        return {midpoint:(heading.top+end.bottom)/2, headingTop:heading.top, bottom:end.bottom};
      });
      const reloadBox=await reload.boundingBox();
      expect(block.headingTop).toBeGreaterThanOrEqual(reloadBox!.y+reloadBox!.height);
      if(viewport.height>=390){
        expect(block.bottom).toBeLessThanOrEqual(viewport.height);
        if(viewport.height>=800){
          expect(Math.abs(block.midpoint-viewport.height*goldenSection)).toBeLessThanOrEqual(2);
        }else{
          expect(block.midpoint).toBeGreaterThanOrEqual(viewport.height*goldenSection-2);
          expect(block.midpoint).toBeLessThan(viewport.height*0.45);
        }
      }else{
        await content.scrollIntoViewIfNeeded();
        await expect(content).toBeInViewport();
      }
    };
    try{
      await page.goto('/admin/');
      await expect(heading).toBeVisible();
      await checkPlacement(pending);
    }finally{release();}
    await checkPlacement(signIn);
    await expect(pending).toHaveCount(0);
  });
}
