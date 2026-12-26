import {expectStandardFields,expectLargeActions,expectEvenControlRows,expectHistoryHeader} from './shared-form-checks';
import {expect,test} from '@playwright/test';

test('a mentor shares a session QR and a student enrolls without signing in',async({page})=>{
  const now=new Date('2026-12-21T18:00:00Z');
  await page.clock.setFixedTime(now);
  const token='A'.repeat(43);
  const mentor={id:'synthetic-mentor',role:'MENTOR',email:'mentor@example.test',displayName:'Sample Mentor'};
  const session={id:'demo-session',name:'January synthetic roster',createdAt:now.toISOString(),
    expiresAt:new Date(now.getTime()+24*3600000).toISOString(),closedAt:null};
  let opened=false,submitted=false;
  await page.setViewportSize({width:390,height:844});
  await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user:mentor}}));
  await page.route('**/api/v1/admin/students',r=>r.fulfill({json:{students:[]}}));
  await page.route('**/api/v1/admin/enrollment/sessions',r=>{
    if(r.request().method()==='POST'){
      expect(r.request().postDataJSON()).toEqual({name:session.name,expiresInHours:24});
      opened=true;
      return r.fulfill({status:201,json:{session,token}});
    }
    return r.fulfill({json:{sessions:opened?[{...session,enrolledCount:0}]:[],pending:[],activity:[]}});
  });
  await page.route('**/api/v1/admin/enrollment/sessions/open',r=>r.fulfill({json:{sessions:opened?[{id:session.id,name:session.name,expiresAt:session.expiresAt,enrolledCount:0}]:[],pendingReviewCount:0}}));
  await page.goto('/admin/?view=students');
  const menu=page.getByRole('button',{name:'Student roster operations'});
  const enrollmentItem=page.getByRole('menuitem',{name:'Enrollment',exact:true});
  await menu.click();
  await enrollmentItem.click();
  await expect(page.getByText('No enrollment links yet')).toBeVisible();
  await page.getByRole('button',{name:'Done',exact:true}).click();
  await expect(menu).toBeFocused();
  await menu.focus();
  await menu.press('ArrowDown');
  await expect(enrollmentItem).toBeFocused();
  await enrollmentItem.press('Enter');
  await expect(page.getByText('No enrollment links yet')).toBeVisible();
  await expectStandardFields(page.getByRole('dialog',{name:'Enrollment',exact:true}),2);
  await expectLargeActions(page.getByRole('dialog',{name:'Enrollment',exact:true}));
  await expectEvenControlRows(page.getByRole('dialog',{name:'Enrollment',exact:true}),2);
  await page.getByLabel('Session name').fill(session.name);
  await page.getByRole('button',{name:'Open session'}).click();
  const sharing=page.getByRole('dialog',{name:'Share enrollment'});
  const img=sharing.getByRole('img',{name:'Enrollment QR code'});
  await expect(img).toHaveAttribute('src',/^data:image\/png;base64,/);
  await expect(sharing.getByRole('link',{name:'Download PNG'})).toHaveAttribute('download','stark-enrollment.png');
  await expectStandardFields(sharing,1);
  await expectEvenControlRows(sharing,1);
  await expectLargeActions(sharing);
  const link=await sharing.getByLabel('Enrollment link').inputValue();
  expect(new URL(link).pathname).toBe('/enrollment/');
  expect(new URL(link).hash).toBe('#'+token);
  await page.route('**/api/v1/enrollment/session',r=>{
    expect(r.request().postDataJSON()).toEqual({token});
    expect(r.request().url()).not.toContain(token);
    return r.fulfill({json:{name:session.name,expiresAt:session.expiresAt}});
  });
  await page.route('**/api/v1/enrollment/submit',r=>{
    expect(r.request().postDataJSON()).toEqual({
      token,requestId:expect.any(String),externalId:'00007401',firstName:'Ada',lastName:'Sample',
      preferredName:null,graduationYear:2030,
    });
    expect(r.request().url()).not.toContain(token);
    submitted=true;
    return r.fulfill({status:202,json:{message:'Enrollment received'}});
  });
  await sharing.getByRole('button',{name:'Back to sessions'}).click();
  await page.getByRole('button',{name:'Done',exact:true}).click();
  const summary=page.getByLabel('Open enrollments',{exact:true});
  await expect(summary).toContainText(session.name);
  await expect(summary).toContainText('Closes');
  await expect(summary).toContainText('0 enrolled');
  await summary.getByRole('button',{name:'Manage enrollment'}).click();
  await expect(page.getByRole('dialog',{name:'Enrollment',exact:true})).toContainText(session.name);
  await page.getByRole('button',{name:'Done',exact:true}).click();
  await expect(summary.getByRole('button',{name:'Manage enrollment'})).toBeFocused();
  await page.goto(link);
  await expect(page.getByRole('heading',{name:session.name})).toBeVisible();
  await expect(page.getByRole('checkbox',{name:/team-issued ID/i})).toHaveCount(0);
  await expectStandardFields(page.locator('form'),5);
  await expectEvenControlRows(page.locator('form'),5);
  if(process.env.STARK_PREVIEW_DIR)await page.locator('form').screenshot({path:process.env.STARK_PREVIEW_DIR+'/Enrollment form.png',animations:'disabled'});
  const studentId=page.getByLabel('Student ID');
  await expect(studentId).toHaveAttribute('required','');
  await expect(studentId.locator('..')).toHaveClass(/rt-TextFieldRoot/);
  await studentId.fill('00007401');
  await page.getByLabel('First name',{exact:true}).fill('Ada');
  await page.getByLabel('Last name').fill('Sample');
  const graduationYear=page.getByRole('combobox',{name:'Graduation year'});
  await expect(graduationYear).toHaveText('Select graduation year');
  await expect(graduationYear).toHaveClass(/rt-SelectTrigger/);
  await graduationYear.click();
  const years=page.getByRole('listbox');
  await expect(years.getByRole('option')).toHaveText(['2026','2027','2028','2029','2030','2031']);
  await years.getByRole('option',{name:'2030',exact:true}).click();
  const submit=page.getByRole('button',{name:'Submit enrollment'});
  await expect(submit).toHaveClass(/rt-Button/);
  const [formWidth,buttonWidth,buttonHeight,submitGap,fieldGap]=await submit.evaluate(button=>{
    const bounds=button.getBoundingClientRect();
    const form=button.closest('form')!;
    const year=form.querySelector('[role="combobox"]')!.getBoundingClientRect();
    const name=form.querySelector('input[autocomplete="nickname"]')!.getBoundingClientRect();
    return [form.getBoundingClientRect().width,bounds.width,bounds.height,bounds.top-year.bottom,year.top-name.bottom];
  });
  expect(Math.abs(formWidth-buttonWidth)).toBeLessThanOrEqual(1);
  expect(buttonHeight).toBe(40);
  expect(Math.abs(submitGap-fieldGap)).toBeLessThanOrEqual(1);
  await submit.click();
  await expect(page.getByRole('heading',{name:'Enrollment received'})).toBeVisible();
  expect(submitted).toBe(true);
  await expect(page.getByLabel('Student ID')).toHaveCount(0);
});


test('closed enrollment with pending review stays visible and history opens in a separate dialog',async({page})=>{
  const now=new Date('2026-12-22T18:00:00Z');await page.clock.setFixedTime(now);
  await page.setViewportSize({width:390,height:844});
  const session={id:'closed-demo',name:'Earlier roster',createdAt:now.toISOString(),expiresAt:now.toISOString(),closedAt:now.toISOString(),enrolledCount:0};
  const item={id:'review-demo',sessionId:session.id,externalId:'00007401',firstName:'Casey',lastName:'Fixture',preferredName:null,graduationYear:2017,
    reason:'existing',submittedAt:now.toISOString(),possibleMatches:[],current:{id:'existing-fixture',externalId:'00007401',firstName:'Casey',lastName:'Previous',preferredName:null,graduationYear:2016,updatedAt:now.toISOString(),active:true}};
  let reviewed=false,anotherSessionOpen=true;
  await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user:{id:'mentor',role:'MENTOR',email:'mentor@example.test',displayName:'Sample Mentor'}}}));
  await page.route('**/api/v1/admin/students',r=>r.fulfill({json:{students:[]}}));
  await page.route('**/api/v1/admin/enrollment/sessions/open',r=>r.fulfill({json:{sessions:anotherSessionOpen?[{id:'other-session',name:'Another roster',expiresAt:'2026-12-23T18:00:00Z',enrolledCount:4}]:[],pendingReviewCount:reviewed?0:1}}));
  await page.route('**/api/v1/admin/enrollment/sessions',r=>r.fulfill({json:{sessions:[{...session,enrolledCount:reviewed?1:0}],pending:reviewed?[]:[item],
    activity:[{id:item.id,sessionId:item.sessionId,firstName:item.firstName,lastName:item.lastName,status:reviewed?'approved':'pending',submittedAt:item.submittedAt,reviewedAt:reviewed?now.toISOString():null}]}}));
  await page.route('**/api/v1/admin/enrollment/history?*',r=>r.fulfill({json:{logs:[{id:item.id,sessionId:item.sessionId,sessionName:session.name,firstName:item.firstName,lastName:item.lastName,status:reviewed?'approved':'pending',submittedAt:item.submittedAt,reviewedAt:reviewed?now.toISOString():null}],hasMore:false}}));
  await page.route('**/api/v1/admin/enrollment/submissions/review-demo/review',r=>{
    expect(r.request().postDataJSON()).toMatchObject({decision:'approve',graduationYear:2017,externalId:'00007401',expectedStudentId:'existing-fixture',expectedUpdatedAt:now.toISOString()});reviewed=true;return r.fulfill({json:{reviewed:true}});
  });
  await page.goto('/admin/?view=students');
  const summary=page.getByLabel('Enrollment reviews',{exact:true});
  await expect(summary).toContainText('1 pending');
  const openSummary=page.getByLabel('Open enrollments',{exact:true});
  await expect(openSummary).toContainText('Another roster');
  await expect(openSummary.getByRole('button',{name:'Review enrollment submissions'})).toHaveCount(0);
  await expect(summary.getByRole('button',{name:'Manage enrollment'})).toHaveCount(0);
  anotherSessionOpen=false;
  await page.reload();
  await expect(summary).toContainText('1 pending');
  await expect(openSummary).toHaveCount(0);
  await summary.getByRole('button',{name:'Review enrollment submissions'}).click();
  const dialog=page.getByRole('dialog',{name:'Enrollment',exact:true});
  await expect(dialog.getByRole('heading',{name:'Needs review',exact:true})).toBeVisible();
  const headings=await dialog.getByRole('heading').allTextContents();
  expect(headings.indexOf('Needs review')).toBeLessThan(headings.indexOf('Open a session'));
  await dialog.getByRole('button',{name:'Review',exact:true}).click();
  const review=page.getByRole('dialog',{name:'Review enrollment'});
  await expectStandardFields(review,5);
  await expectLargeActions(review);
  await expectEvenControlRows(review,5);
  await expect(review.getByText('Current last name: Previous',{exact:true})).toBeVisible();
  await expect(review.getByText('Current graduation year: 2016',{exact:true})).toBeVisible();
  await expect(review.getByLabel('Student ID',{exact:true})).toHaveJSProperty('readOnly',true);
  const year=review.getByRole('combobox',{name:'Graduation year',exact:true});
  await expect(year).toHaveText('2017');
  await year.click();await expect(page.getByRole('option',{name:'2017',exact:true})).toBeVisible();
  await page.getByRole('option',{name:'2017',exact:true}).click();
  const reject=review.getByRole('button',{name:'Reject',exact:true});
  await reject.click();
  const rejection=page.getByRole('dialog',{name:'Reject this enrollment request?'});
  await expect(rejection).toContainText('No roster details will be changed');
  await expectLargeActions(rejection);
  await rejection.getByRole('button',{name:'Cancel'}).click();
  await expect(reject).toBeFocused();
  await expect(year).toHaveText('2017');
  expect(reviewed).toBe(false);
  await review.getByRole('button',{name:'Approve',exact:true}).click();
  await expect(dialog.getByText('Nothing to review')).toBeVisible();
  await expect(summary).toHaveCount(0);
  const audit=dialog.getByRole('button',{name:'Enrollment actions menu',exact:true});
  await expect(audit).toHaveAttribute('aria-expanded','false');
  await audit.click();
  await page.getByRole('menuitem',{name:'History',exact:true}).click();
  const historyDialog=page.getByRole('dialog',{name:'Enrollment history'});
  const history=historyDialog.getByRole('region',{name:'Recent enrollment activity'});
  await expect(history.getByRole('listitem')).toHaveCount(1);
  await expectHistoryHeader(historyDialog,'Enrollment history');
  await expect(history).toContainText('Casey Fixture');
  await expect(history).toContainText('Approved');
  await expect(history.getByRole('term').first()).toHaveText('Student');
  await historyDialog.getByRole('button',{name:'Close',exact:true}).click();
  await expect(audit).toBeFocused();
  await expect(history).toHaveCount(0);
  await dialog.getByRole('button',{name:'Done',exact:true}).click();
  await expect(page.getByRole('button',{name:'Student roster operations'})).toBeFocused();
});
