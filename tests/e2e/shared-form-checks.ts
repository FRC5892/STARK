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

// The field groups have an even 24px rhythm; measure after dialog animations.
export async function expectFieldRhythm(scope:Locator,count:number,footerGap=24){
  const stack=scope.locator('[data-admin-form-fields]');
  await expect(stack.locator(':scope > *')).toHaveCount(count);
  await expect(stack).toHaveCSS('row-gap','24px');
  await expect.poll(()=>stack.evaluate((el,gap)=>{
    const groups=[...el.children].map(child=>child.getBoundingClientRect());
    const footer=el.parentElement?.querySelector('[data-admin-form-actions]')?.getBoundingClientRect();
    const closeEnough=groups.slice(1).every((group,index)=>Math.abs(group.top-groups[index].bottom-24)<=1);
    return closeEnough&&!!footer&&Math.abs(footer.top-el.getBoundingClientRect().bottom-gap)<=1;
  },footerGap)).toBe(true);
}

export async function expectAddDialogRhythm(scope:Locator){
  await expectFieldRhythm(scope,2,48);
  await expect(scope.locator('[data-admin-trailing-actions]')).toHaveCSS('column-gap','24px');
  await expect.poll(()=>scope.evaluate(el=>{
    const description=el.querySelector('[id$="-description"]');
    const fields=el.querySelector('[data-admin-form-fields]');
    const footer=el.querySelector('[data-admin-trailing-actions]');
    if(!description||!fields||!footer)return false;
    const controls=[...footer.children].map(child=>child.getBoundingClientRect());
    const inputs=[...fields.querySelectorAll('.rt-TextFieldRoot, .rt-SelectTrigger')].map(field=>field.getBoundingClientRect());
    if(inputs.length!==2||controls.length!==2)return false;
    const pitch=inputs[1].top-inputs[0].top;
    return Math.abs(fields.getBoundingClientRect().top-description.getBoundingClientRect().bottom-24)<=1
      &&Math.abs(controls[1].left-controls[0].right-24)<=1
      &&Math.abs(controls[1].top-controls[0].top)<=1
      &&Math.abs(controls[0].top-inputs[1].top-pitch)<=1
      &&[...inputs,...controls].every(control=>Math.abs(control.height-40)<=1);
  })).toBe(true);
}
