import {expect,type Locator} from '@playwright/test';

// Verify the design contract in the rendered application rather than
// duplicating the form component's implementation in a unit test.
export async function expectStandardFields(scope:Locator,count:number){
  const fields=scope.locator('.rt-TextFieldRoot, .rt-SelectTrigger');
  await expect(fields).toHaveCount(count);
  for(const field of await fields.all()){
    await expect(field).toHaveClass(/rt-r-size-3/);
    await expect(field).toHaveClass(/rt-variant-surface/);
    await expect(field).toHaveCSS('height','40px');
  }
}

// Exercise the shared action size on real dialogs, including narrow layouts.
export async function expectLargeActions(scope:Locator){
  const actions=scope.locator('.rt-Button');
  expect(await actions.count()).toBeGreaterThan(0);
  for(const action of await actions.all()){
    await expect(action).toHaveClass(/rt-r-size-3/);
    await expect(action).toHaveCSS('height','40px');
  }
  await expect.poll(()=>scope.evaluate(el=>{
    const bounds=el.getBoundingClientRect();
    return [...el.querySelectorAll('.rt-Button')].every(button=>{
      const rect=button.getBoundingClientRect();
      return rect.left>=bounds.left-1&&rect.right<=bounds.right+1;
    });
  })).toBe(true);
}

// Each distinct row has 40px controls on an identical 88px pitch.
// For Hours, the bounds and action rows each hold two side-by-side controls.
export async function expectEvenControlRows(scope:Locator,count:number){
  await expect(scope.locator('[data-form-fields]')).toHaveCSS('row-gap','24px');
  await expect.poll(()=>scope.evaluate((el,rowCount)=>{
    const fields=el.querySelector('[data-form-fields]');
    const footer=el.querySelector('[data-form-actions]');
    if(!fields||!footer)return false;
    const selector='.rt-TextFieldRoot, .rt-SelectTrigger, [data-form-control-slot], .rt-Button';
    const controls=[...fields.querySelectorAll(selector)].map(control=>control.getBoundingClientRect());
    const actions=[...footer.querySelectorAll('.rt-Button')].map(control=>control.getBoundingClientRect());
    if(!controls.length||!actions.length)return false;
    const tops:number[]=[];
    for(const control of controls)if(!tops.some(top=>Math.abs(top-control.top)<=1))tops.push(control.top);
    tops.sort((a,b)=>a-b);
    if(tops.length!==rowCount)return false;
    const start=tops[0];
    const actionTops:number[]=[];
    for(const action of actions)if(!actionTops.some(top=>Math.abs(top-action.top)<=1))actionTops.push(action.top);
    actionTops.sort((a,b)=>a-b);
    return [...controls,...actions].every(control=>Math.abs(control.height-40)<=1)
      &&tops.every((top,index)=>Math.abs(top-start-index*88)<=1)
      &&actionTops.every((top,index)=>Math.abs(top-start-(rowCount+index)*88)<=1);
  },count)).toBe(true);
}

export async function expectAddDialogRhythm(scope:Locator){
  await expectEvenControlRows(scope,2);
  await expect(scope.locator('[data-admin-trailing-actions]')).toHaveCSS('column-gap','24px');
  await expect.poll(()=>scope.evaluate(el=>{
    const description=el.querySelector('[id$="-description"]');
    const fields=el.querySelector('[data-form-fields]');
    const footer=el.querySelector('[data-admin-trailing-actions]');
    if(!description||!fields||!footer)return false;
    const controls=[...footer.children].map(child=>child.getBoundingClientRect());
    if(controls.length!==2)return false;
    return Math.abs(fields.getBoundingClientRect().top-description.getBoundingClientRect().bottom-24)<=1
      &&Math.abs(controls[1].left-controls[0].right-24)<=1;
  })).toBe(true);
}

// All five history entry points share the same header and independently
// scrolling records; closing must not require reaching the bottom.
export async function expectHistoryHeader(scope:Locator,title:string){
  const close=scope.getByRole('button',{name:'Close',exact:true});
  const records=scope.getByRole('region',{name:title+' records',exact:true});
  await expect(scope.getByRole('heading',{name:title,exact:true})).toBeInViewport({ratio:1});
  await expect(close).toHaveClass(/rt-IconButton/);
  await expect(close).toHaveCSS('height','40px');
  await expect(close).toBeInViewport({ratio:1});
  await expect(records).toHaveCSS('overflow-y','auto');
  await expect(records.getByRole('button',{name:'Close',exact:true})).toHaveCount(0);
}

// The same identity input contract must survive all three workflows, while
// public enrollment can use autofill and staff review can lock a matched ID.
export async function expectStudentIdentityFields(scope:Locator,autofill:'public'|'off'|'default'){
  const fields=[
    ['Student ID',7,true,'off'],
    ['First name',100,true,'given-name'],
    ['Last name',100,true,'family-name'],
    ['Preferred first name (optional)',100,false,'nickname'],
  ] as const;
  for(const [label,maxLength,required,autoComplete] of fields){
    const input=scope.getByRole('textbox',{name:label,exact:true});
    await expect(input).toHaveAttribute('maxlength',String(maxLength));
    await expect(input).toHaveJSProperty('required',required);
    if(autofill==='default')await expect(input).not.toHaveAttribute('autocomplete');
    else await expect(input).toHaveAttribute('autocomplete',autofill==='off'?'off':autoComplete);
  }
  const id=scope.getByRole('textbox',{name:'Student ID',exact:true});
  await expect(id).toHaveAttribute('inputmode','numeric');
  await expect(id).toHaveAttribute('pattern','[0-9]{7}');
  await expect(id).toHaveAttribute('minlength','7');
}
