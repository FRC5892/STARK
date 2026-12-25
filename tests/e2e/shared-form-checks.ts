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
