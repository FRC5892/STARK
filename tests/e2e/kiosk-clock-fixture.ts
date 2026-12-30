import { test as base,expect } from '@playwright/test';

// Status fixtures commonly omit real API headers. Provide an explicit
// synthetic server-time probe using the test's controlled clock, while
// tests for drift/slow responses can override this route.
export const test=base.extend<{kioskClockFixture:void}>({
  kioskClockFixture:[async({context},use)=>{
    await context.route(/\/api\/v1\/version\?clock=1$/,async route=>{
      const time=await route.request().frame().page().evaluate(()=>Date.now());
      await route.fulfill({json:{version:'local'},headers:{'x-stark-time':String(time)}});
    });
    await use();
    // A clock probe can still be awaiting the page when the test ends. Let it
    // finish quietly instead of failing an unrelated test on teardown.
    await context.unrouteAll({behavior:'ignoreErrors'});
  },{auto:true}],
});
export {expect};
