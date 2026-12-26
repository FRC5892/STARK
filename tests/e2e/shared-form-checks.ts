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

// The field groups have an even 16px rhythm; measure after dialog animations.
export async function expectFieldRhythm(scope:Locator,count:number){
  const stack=scope.locator('[data-admin-form-fields]');
  await expect(stack.locator(':scope > *')).toHaveCount(count);
  await expect(stack).toHaveCSS('row-gap','16px');
  await expect.poll(()=>stack.evaluate(el=>{
    const groups=[...el.children].map(child=>child.getBoundingClientRect());
    return groups.slice(1).every((group,index)=>Math.abs(group.top-groups[index].bottom-16)<=1);
  })).toBe(true);
}
