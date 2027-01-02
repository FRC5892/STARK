import {rosterPage} from './roster-fixture';
import {expectTimestampGroups,expectSectionTitleAligned,expectStandardFields,expectLargeActions,expectEvenControlRows,expectHistoryHeader,expectStudentIdentityFields,expectCenteredTableRows} from './shared-form-checks';
import {expect,test,type Page} from '@playwright/test';

async function mockAttendance(page:Page,rows:unknown[]=[],scans:unknown[]=[]){
  await page.route('**/api/v1/admin/attendance/reviews/count',r=>r.fulfill({json:{count:rows.length}}));
  await page.route('**/api/v1/admin/attendance/reviews?*',r=>r.fulfill({json:{reviews:rows,hasMore:false}}));
  await page.route('**/api/v1/admin/attendance/reviews/scans?*',r=>r.fulfill({json:{scans,hasMore:false,total:scans.length,windowDays:14}}));
}

test('a mentor shares a session QR and a student enrolls without signing in',async({page})=>{
  const now=new Date('2026-12-21T18:00:00Z');
  await page.clock.setFixedTime(now);
  const token='A'.repeat(43);
  const mentor={id:'synthetic-mentor',role:'MENTOR',email:'mentor@example.test',displayName:'Sample Mentor'};
  const session={id:'demo-session',name:'January synthetic roster',createdAt:now.toISOString(),
    expiresAt:new Date(now.getTime()+3*24*3600000).toISOString(),closedAt:null};
  let opened=false,submitted=false;
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user:mentor}}));
  await page.route('**/api/v1/admin/students/search',r=>r.fulfill({json:{students:[],total:0,matched:0,hasMore:false}}));
  await page.route('**/api/v1/admin/enrollment/sessions',r=>{
    if(r.request().method()==='POST'){
      expect(r.request().postDataJSON()).toEqual({name:session.name,expiresInHours:72});
      opened=true;
      return r.fulfill({status:201,json:{session,token}});
    }
    return r.fulfill({json:{sessions:opened?[{...session,enrolledCount:0}]:[],pending:[],activity:[]}});
  });
  await page.route('**/api/v1/admin/enrollment/sessions/open',r=>r.fulfill({json:{sessions:opened?[{id:session.id,name:session.name,expiresAt:session.expiresAt,enrolledCount:0}]:[],pendingReviewCount:0}}));
  await mockAttendance(page);
  await page.goto('/admin/?view=students');
  const nav=page.getByRole('radiogroup',{name:'Students section'});
  const roster=nav.getByRole('radio',{name:'Roster'});
  const enrollment=nav.getByRole('radio',{name:'Enrollment',exact:true});
  await expect(roster).toBeChecked();
  await expect(page.getByRole('heading',{name:'Students',level:2,exact:true})).toBeVisible();
  await enrollment.click();
  await expect(page).toHaveURL(/view=enrollment/);
  await expect(enrollment).toBeChecked();
  await expect(page.getByRole('link',{name:'Students',exact:true})).toHaveAttribute('aria-current','page');
  await expect(page.locator('[data-admin-empty]')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const add=page.getByRole('region',{name:'Enrollment sessions'}).getByRole('button',{name:'Add session',exact:true});
  await expect(add).toBeEnabled();
  await expect(add.locator('svg[aria-hidden="true"]')).toBeVisible();
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Enrollment empty phone.png',animations:'disabled'});
  await add.click();
  const addDialog=page.getByRole('dialog',{name:'Add session',exact:true});
  await expectStandardFields(addDialog,2);
  await expectLargeActions(addDialog);
  await expectEvenControlRows(addDialog,2);
  const duration=addDialog.getByRole('spinbutton',{name:'Link valid for (days)'});
  await expect(duration).toHaveValue('1');
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Enrollment add session.png',animations:'disabled'});
  await page.getByLabel('Session name').fill(session.name);
  for(const value of ['0','8','1.5']){
    await duration.fill(value);
    expect(await duration.evaluate((el:HTMLInputElement)=>el.checkValidity())).toBe(false);
  }
  await duration.fill('3');
  if(process.env.STARK_PREVIEW_DIR){
    await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Enrollment add session three days.png',animations:'disabled'});
    await page.setViewportSize({width:1100,height:844});
    await page.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
    await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Enrollment add session wide.png',animations:'disabled'});
    await page.setViewportSize({width:390,height:844});
    await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  }
  await page.getByRole('button',{name:'Open session'}).click();
  const sharing=page.getByRole('dialog',{name:'Share enrollment'});
  const img=sharing.getByRole('img',{name:'Enrollment QR code'});
  await expect(img).toHaveAttribute('src',/^data:image\/png;base64,/);
  await expect(sharing.getByRole('link',{name:'Download QR code'})).toHaveAttribute('download','stark-enrollment.png');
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
      token,requestId:expect.any(String),externalId:'0007401',firstName:'Ada',lastName:'Sample',
      preferredName:null,graduationYear:2030,
    });
    expect(r.request().url()).not.toContain(token);
    submitted=true;
    return r.fulfill({status:202,json:{message:'Enrollment received'}});
  });
  await sharing.getByRole('button',{name:'Close',exact:true}).click();
  await expect(sharing).toHaveCount(0);
  await expect(add).toBeFocused();
  const sessions=page.getByRole('region',{name:'Enrollment sessions'});
  await expect(sessions).toContainText(session.name);
  await expect(sessions).toContainText('Expires');
  await expect(sessions).toContainText('0 enrolled');
  // Moving between the two sub-tabs preserves the issued QR token in memory.
  await roster.click();
  await expect(page.getByRole('heading',{name:'Students',level:2,exact:true})).toBeVisible();
  await page.getByRole('link',{name:'Pending',exact:true}).click();
  await page.getByRole('radiogroup',{name:'Pending section'}).getByRole('radio',{name:'Enrollment',exact:true}).click();
  await expect(page.getByRole('region',{name:'Enrollment reviews'})).toBeVisible();
  await page.getByRole('link',{name:'Students',exact:true}).click();
  await enrollment.click();
  await sessions.getByRole('button',{name:'Share enrollment'}).click();
  await expect(sharing.getByLabel('Enrollment link')).toHaveValue(link);
  await sharing.getByRole('button',{name:'Close',exact:true}).click();
  await expect(sessions.getByRole('button',{name:'Share enrollment'})).toBeFocused();
  await page.goto(link);
  await expect(page.getByRole('heading',{name:session.name})).toBeVisible();
  await expect(page.getByRole('checkbox',{name:/team-issued ID/i})).toHaveCount(0);
  await expectStandardFields(page.locator('form'),5);
  await expectEvenControlRows(page.locator('form'),5);
  if(process.env.STARK_PREVIEW_DIR)await page.locator('form').screenshot({path:process.env.STARK_PREVIEW_DIR+'/Enrollment form.png',animations:'disabled'});
  const studentId=page.getByLabel('Student ID');
  await expectStudentIdentityFields(page.locator('form'),'public');
  await expect(studentId.locator('..')).toHaveClass(/rt-TextFieldRoot/);
  await studentId.fill('0007401');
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
  await expect(page.getByRole('heading',{name:'Details submitted'})).toBeVisible();
  await expect(page.getByText(/Check in at a kiosk to log attendance/)).toBeVisible();
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Enrollment submitted.png',animations:'disabled'});
  expect(submitted).toBe(true);
  await expect(page.getByLabel('Student ID')).toHaveCount(0);
});


test('closed enrollment with pending review stays visible and history opens in a separate dialog',async({page})=>{
  const now=new Date('2026-12-22T18:00:00Z');await page.clock.setFixedTime(now);
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  const session={id:'closed-demo',name:'Earlier roster',createdAt:now.toISOString(),expiresAt:now.toISOString(),closedAt:now.toISOString(),enrolledCount:0};
  const item={id:'review-demo',sessionId:session.id,externalId:'0007401',firstName:'Casey',lastName:'Fixture',preferredName:null,graduationYear:2017,
    reason:'existing',submittedAt:now.toISOString(),possibleMatches:[],current:{id:'existing-fixture',externalId:'0007401',firstName:'Casey',lastName:'Previous',preferredName:null,graduationYear:2016,updatedAt:now.toISOString(),active:true}};
  let reviewed=false,anotherSessionOpen=true;
  const another={id:'other-session',name:'Another roster',createdAt:now.toISOString(),expiresAt:'2026-12-23T18:00:00Z',closedAt:null,enrolledCount:4};
  await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user:{id:'mentor',role:'MENTOR',email:'mentor@example.test',displayName:'Sample Mentor'}}}));
  await page.route('**/api/v1/admin/students/search',r=>rosterPage(r,[
    {...item.current, lastName:reviewed?item.lastName:item.current.lastName, graduationYear:reviewed?item.graduationYear:item.current.graduationYear},
    {id:'fixture-avery',externalId:'0001000',firstName:'Avery',lastName:'Sample',preferredName:null,graduationYear:2028,active:true,updatedAt:now.toISOString()},
    {id:'fixture-taylor',externalId:'0001001',firstName:'Taylor',lastName:'Sample',preferredName:null,graduationYear:2029,active:true,updatedAt:now.toISOString()},
  ]));
  await page.route('**/api/v1/admin/enrollment/sessions/open',r=>r.fulfill({json:{sessions:anotherSessionOpen?[{id:'other-session',name:'Another roster',expiresAt:'2026-12-23T18:00:00Z',enrolledCount:4}]:[],pendingReviewCount:reviewed?0:1}}));
  await page.route('**/api/v1/admin/enrollment/sessions',r=>r.fulfill({json:{sessions:[...(anotherSessionOpen?[another]:[]),{...session,enrolledCount:reviewed?1:0}],pending:reviewed?[]:[item],
    activity:[{id:item.id,sessionId:item.sessionId,firstName:item.firstName,lastName:item.lastName,status:reviewed?'approved':'pending',submittedAt:item.submittedAt,reviewedAt:reviewed?now.toISOString():null}]}}));
  await page.route('**/api/v1/admin/enrollment/history?*',r=>r.fulfill({json:{logs:[{id:item.id,sessionId:item.sessionId,sessionName:session.name,firstName:item.firstName,lastName:item.lastName,status:reviewed?'approved':'pending',submittedAt:item.submittedAt,reviewedAt:reviewed?now.toISOString():null}],hasMore:false}}));
  await page.route('**/api/v1/admin/enrollment/submissions/review-demo/review',r=>{
    expect(r.request().postDataJSON()).toMatchObject({decision:'approve',graduationYear:2016,externalId:'0007401',expectedStudentId:'existing-fixture',expectedUpdatedAt:now.toISOString()});reviewed=true;return r.fulfill({json:{reviewed:true}});
  });
  const attendanceRows=[
    {id:'a',studentId:'sage',studentName:'Sage Example',meetingDay:'2026-12-18',checkInAt:'2026-12-18T23:44:00.000Z',earlier:[],decision:null},
    {id:'b',studentId:'avery',studentName:'Avery Example',meetingDay:'2026-12-18',checkInAt:'2026-12-18T21:07:00.000Z',earlier:[],decision:null},
  ];
  await mockAttendance(page,attendanceRows,[{id:'s1',studentName:'Jordan Example',kiosk:'Main check-in kiosk',reason:'activation_closed',capturedAt:'2026-12-18T23:50:00.000Z',receivedAt:'2026-12-18T23:58:00.000Z',attendedThatDay:true}]);
  await page.goto('/admin/?view=students');
  const nav=page.getByRole('radiogroup',{name:'Students section'});
  const enrollment=nav.getByRole('radio',{name:'Enrollment',exact:true});
  const pending=page.getByRole('navigation',{name:'Admin navigation'}).getByRole('link',{name:/Pending/});
  await expect(pending).toHaveAccessibleName('Pending 3');
  await expect(page.getByRole('button',{name:'Edit Casey Previous (••••7401)'})).toBeVisible();
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Roster with enrollment badge.png',animations:'disabled'});
  await enrollment.click();
  const management=page.getByRole('region',{name:'Enrollment management'});
  const reviews=page.getByRole('region',{name:'Enrollment reviews'});
  const sessions=management.getByRole('region',{name:'Enrollment sessions'});
  await expect(reviews).toHaveCount(0);
  await expect(sessions).toContainText('Another roster');
  await expect(sessions).toContainText('4 enrolled');
  await expect(sessions.getByRole('heading',{name:'Sessions · 2',exact:true})).toBeVisible();
  await expectSectionTitleAligned(sessions,sessions.getByRole('listitem').first());
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Enrollment page phone.png',fullPage:true,animations:'disabled'});
  await page.setViewportSize({width:951,height:844});
  await page.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  const sessionTable=management.getByRole('table',{name:'Sessions',exact:true});
  await expect(sessionTable).toBeVisible();
  await expectTimestampGroups(sessionTable);
  const sessionHeader=sessionTable.getByRole('columnheader',{name:'Sessions · 2',exact:true});
  await expect(sessionHeader).toHaveAttribute('colspan','5');
  const addSession=sessionHeader.getByRole('button',{name:'Add session',exact:true});
  await expect(addSession).toBeVisible();
  await addSession.click();
  const addSessionDialog=page.getByRole('dialog',{name:'Add session',exact:true});
  await expect(addSessionDialog).toBeVisible();
  await addSessionDialog.getByRole('button',{name:'Cancel'}).click();
  await expect(addSession).toBeFocused();
  await expect(sessionTable.getByRole('columnheader',{name:'Name',exact:true})).toBeVisible();
  await expectCenteredTableRows(sessionTable);
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Enrollment page wide.png',animations:'disabled'});
  await pending.click();
  await expect(page).toHaveURL(/view=reviews/);
  await expect(management).toHaveCount(0);
  const pendingTabs=page.getByRole('radiogroup',{name:'Pending section'});
  await expect(pendingTabs.getByRole('radio',{name:'Attendance, 2 pending reviews'})).toBeChecked();
  const enrollmentTab=pendingTabs.getByRole('radio',{name:'Enrollment, 1 pending review'});
  await expect(enrollmentTab).toBeVisible();
  await expect(page.getByRole('region',{name:'Attendance reviews'}).getByRole('heading',{name:'Attendance reviews · 2'})).toBeVisible();
  await expect(page.getByRole('region',{name:'Scans not recorded'})).toBeVisible();
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Pending Attendance desktop.png',fullPage:true,animations:'disabled'});
  await enrollmentTab.click();
  await expect(reviews).toContainText('Casey Fixture');
  await expect(reviews.getByRole('heading',{name:'Enrollment reviews · 1'})).toBeVisible();
  const reviewTable=reviews.getByRole('table',{name:'Enrollment submissions'});
  await expect(reviewTable.getByRole('columnheader',{name:'Enrollment reviews · 1'})).toHaveAttribute('colspan','4');
  await expectCenteredTableRows(reviewTable);
  await expect(page.getByRole('region',{name:'Attendance reviews'})).toHaveCount(0);
  await expect(page.getByRole('region',{name:'Scans not recorded'})).toHaveCount(0);
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Pending Enrollment desktop.png',fullPage:true,animations:'disabled'});
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await expect(reviews.getByRole('list',{name:'Enrollment submissions'})).toBeVisible();
  await expectSectionTitleAligned(reviews,reviews.getByRole('listitem').first());
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Pending Enrollment phone.png',fullPage:true,animations:'disabled'});
  await pendingTabs.getByRole('radio',{name:'Attendance, 2 pending reviews'}).click();
  await expect(page.getByRole('region',{name:'Attendance reviews'})).toBeVisible();
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Pending Attendance phone.png',fullPage:true,animations:'disabled'});
  await enrollmentTab.click();
  await expect(reviews.getByRole('list',{name:'Enrollment submissions'})).toBeVisible();
  await page.setViewportSize({width:320,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.setViewportSize({width:390,height:844});
  anotherSessionOpen=false;
  await page.reload();
  await expect(pending).toHaveAccessibleName('Pending 3');
  await expect(reviews.getByRole('heading',{name:'Enrollment reviews · 1'})).toBeVisible();
  await reviews.getByRole('button',{name:'Review',exact:true}).click();
  const review=page.getByRole('dialog',{name:'Review enrollment'});
  await expectStandardFields(review,5);
  await expectLargeActions(review);
  // Label details may wrap at different widths depending on the installed
  // system font. Enforce the shared gaps relative to the actual label row,
  // not a fixed 88px pitch when a label legitimately takes two lines.
  const expectReviewRhythm=async()=>{
    await expect(review.locator('[data-form-fields]')).toHaveCSS('row-gap','24px');
    await expect.poll(()=>review.evaluate(el=>{
      const fields=el.querySelector('[data-form-fields]')!;
      const footer=el.querySelector('[data-form-actions]')!;
      const rows=[...fields.children].map(row=>({
        group:row.getBoundingClientRect(),
        label:row.querySelector('label')!.parentElement!.getBoundingClientRect(),
        control:row.querySelector('.rt-TextFieldRoot, .rt-SelectTrigger')!.getBoundingClientRect(),
      }));
      const actions=[...footer.querySelectorAll('.rt-Button')].map(button=>button.getBoundingClientRect());
      const actionRows=[...new Set(actions.map(rect=>Math.round(rect.top)))].sort((a,b)=>a-b);
      const close=(actual:number,expected:number)=>Math.abs(actual-expected)<=1;
      return {
        count:rows.length,
        controls:rows.every(row=>close(row.control.height,40)),
        labelGap:rows.every(row=>close(row.control.top-row.label.bottom,4)),
        rowGap:rows.every((row,index)=>index===0||close(row.group.top-rows[index-1]!.group.bottom,24)),
        actionGap:close(actionRows[0]!-rows.at(-1)!.control.bottom,48),
        wrappedActions:actionRows.every((top,index)=>index===0||close(top-actionRows[index-1]!,88)),
      };
    })).toEqual({count:5,controls:true,labelGap:true,rowGap:true,actionGap:true,wrappedActions:true});
  };
  await expectReviewRhythm();
  const comparisons=[
    ['Student ID','0007401'],['First name','Casey'],['Last name','Previous'],
    ['Preferred first name (optional)','Not set'],['Graduation year','2016'],
  ] as const;
  for(const [label,current] of comparisons){
    const field=review.getByLabel(label,{exact:true});
    await expect(field).toHaveAccessibleDescription('Current: '+current);
    const labelRow=review.locator('label').filter({hasText:label}).locator('..');
    await expect(labelRow.getByText('Current: '+current,{exact:true})).toBeVisible();
  }
  await expect(review.getByLabel('Last name',{exact:true})).toHaveValue('Fixture');
  await expect(review.getByLabel('Last name',{exact:true})).toHaveAccessibleName('Last name');
  await expectStudentIdentityFields(review,'default');
  await expect(review.getByLabel('Student ID',{exact:true})).toHaveJSProperty('readOnly',true);
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Enrollment review dialog.png',animations:'disabled'});
  await page.setViewportSize({width:320,height:844});
  await expectReviewRhythm();
  // This label plus its detail cannot fit the narrow field width. The whole
  // current value moves below the label, not just its final word.
  const preferredLabel=review.locator('label').filter({hasText:'Preferred first name (optional)'});
  const preferredDetail=preferredLabel.locator('..').getByText('Current: Not set',{exact:true});
  await expect.poll(()=>preferredDetail.evaluate(el=>{
    const label=el.parentElement!.querySelector('label')!;
    const a=label.getBoundingClientRect(),b=el.getBoundingClientRect();
    const range=document.createRange();
    range.selectNodeContents(el);
    const lines=[...range.getClientRects()].filter(r=>r.width>0);
    return b.top>=a.bottom-1&&Math.abs(b.left-a.left)<=1&&lines.length===1;
  })).toBe(true);
  // Shorter label/detail pairs remain inline even at the narrow width.
  const lastLabel=review.locator('label').filter({hasText:'Last name'});
  await expect.poll(()=>lastLabel.locator('..').getByText('Current: Previous',{exact:true}).evaluate(el=>{
    const a=el.parentElement!.querySelector('label')!.getBoundingClientRect(),b=el.getBoundingClientRect();
    return Math.abs(a.top-b.top)<=1&&b.left>a.right;
  })).toBe(true);
  await expect(review.getByLabel('Graduation year',{exact:true})).toHaveAccessibleDescription('Current: 2016');
  expect(await review.evaluate(el=>el.scrollWidth)).toBeLessThanOrEqual(await review.evaluate(el=>el.clientWidth));
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Enrollment review narrow.png',animations:'disabled'});
  await page.setViewportSize({width:951,height:844});
  await page.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await expectEvenControlRows(review,5);
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Enrollment review wide.png',animations:'disabled'});
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  const year=review.getByRole('combobox',{name:'Graduation year',exact:true});
  await expect(year).toHaveText('2017');
  await expect(review.getByRole('button',{name:'Approve',exact:true})).toBeDisabled();
  await year.click();await expect(page.getByRole('option',{name:'2016',exact:true})).toBeVisible();
  await page.getByRole('option',{name:'2016',exact:true}).click();
  const reject=review.getByRole('button',{name:'Reject',exact:true});
  await reject.click();
  const rejection=page.getByRole('dialog',{name:'Reject this enrollment request?'});
  await expect(rejection).toContainText('No roster details will be changed');
  await expectLargeActions(rejection);
  await rejection.getByRole('button',{name:'Cancel'}).click();
  await expect(reject).toBeFocused();
  await expect(year).toHaveText('2016');
  expect(reviewed).toBe(false);
  await review.getByRole('button',{name:'Approve',exact:true}).click();
  await expect(reviews.getByRole('heading',{name:'Enrollment reviews · 0'})).toBeVisible();
  await expect(reviews.locator('[data-admin-empty]')).toBeVisible();
  await expect(pending).toHaveAccessibleName('Pending 2');
  await expect(pendingTabs.getByRole('radio',{name:'Enrollment',exact:true})).toBeChecked();
  const audit=reviews.getByRole('button',{name:'Enrollment history',exact:true});
  await expect(audit).toHaveAttribute('aria-expanded','false');
  await expect(audit).toBeFocused();

  await audit.click();
  const historyDialog=page.getByRole('dialog',{name:'Enrollment history'});
  const history=historyDialog.getByRole('region',{name:'Enrollment history entries'});
  await expect(history.getByRole('listitem')).toHaveCount(1);
  await expectHistoryHeader(historyDialog,'Enrollment history');
  await expect(history).toContainText('Casey Fixture');
  await expect(history).toContainText('Approved');
  await expectTimestampGroups(history);
  await expect(history.getByRole('term').first()).toHaveText('Student');
  await historyDialog.getByRole('button',{name:'Close',exact:true}).click();
  await expect(audit).toBeFocused();
  await expect(history).toHaveCount(0);
  await page.getByRole('link',{name:'Students',exact:true}).click();
  await expect(page.getByRole('button',{name:'Add student',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Edit Casey Fixture (••••7401)'})).toBeVisible();
  await enrollment.click();
  await expect(sessions).toContainText('Earlier roster');
  await expect(sessions).not.toContainText('Another roster');
  await expect(reviews).toHaveCount(0);
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Enrollment no pending phone.png',animations:'disabled'});
});

test('Enrollment deep link replaces and closes a session through guarded confirmations',async({page})=>{
  const now=new Date('2026-12-22T18:00:00Z');await page.clock.setFixedTime(now);
  await page.setViewportSize({width:744,height:844});
  const user={id:'owner',role:'SYSTEM_ADMIN',email:'owner@example.test',displayName:'Sample Admin'};
  const session={id:'open-demo',name:'December enrollment',createdAt:now.toISOString(),expiresAt:'2026-12-23T18:00:00Z',closedAt:null as string|null,enrolledCount:3};
  let replacements=0,closes=0;
  const token='B'.repeat(43);
  await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user}}));
  await page.route('**/api/v1/admin/students/search',r=>r.fulfill({json:{students:[],total:0,matched:0,hasMore:false}}));
  await page.route('**/api/v1/admin/attendance/reviews/count',r=>r.fulfill({json:{count:0}}));
  await page.route('**/api/v1/admin/attendance/reports?*',r=>r.fulfill({json:{students:[],hasMore:false}}));
  await page.route('**/api/v1/admin/enrollment/sessions/open',r=>r.fulfill({json:{sessions:session.closedAt?[]:[session],pendingReviewCount:0}}));
  await page.route('**/api/v1/admin/enrollment/sessions',r=>r.fulfill({json:{sessions:[session],pending:[],activity:[]}}));
  await page.route('**/api/v1/admin/enrollment/sessions/open-demo/replace-link',r=>{
    replacements++;expect(r.request().postDataJSON()).toEqual({});return r.fulfill({json:{token}});
  });
  await page.route('**/api/v1/admin/enrollment/sessions/open-demo/close',r=>{
    closes++;expect(r.request().postDataJSON()).toEqual({});session.closedAt=now.toISOString();return r.fulfill({json:{ok:true}});
  });
  await page.goto('/admin/?view=enrollment');
  const section=page.getByRole('radiogroup',{name:'Students section'});
  await expect(section.getByRole('radio',{name:'Enrollment'})).toBeChecked();
  const sessions=page.getByRole('table',{name:'Sessions',exact:true});
  await expect(sessions).toBeVisible();
  await expect(page.getByRole('region',{name:'Enrollment reviews'})).toHaveCount(0);
  const replace=sessions.getByRole('button',{name:'Replace link'});
  await replace.click();
  const replaceDialog=page.getByRole('dialog',{name:'Replace enrollment link?'});
  await replaceDialog.getByRole('button',{name:'Cancel'}).click();
  await expect(replace).toBeFocused();
  expect(replacements).toBe(0);
  await replace.click();
  await replaceDialog.getByRole('button',{name:'Replace link'}).click();
  const share=page.getByRole('dialog',{name:'Share enrollment'});
  await expect(share.getByLabel('Enrollment link')).toHaveValue(new URL('/enrollment/#'+token,page.url()).href);
  await share.getByRole('button',{name:'Close',exact:true}).click();
  await expect(sessions.getByRole('button',{name:'Share enrollment'})).toBeVisible();
  expect(replacements).toBe(1);
  await sessions.getByRole('button',{name:'Close session'}).click();
  const closeDialog=page.getByRole('dialog',{name:'Close '+session.name+'?'});
  await closeDialog.getByRole('button',{name:'Close session'}).click();
  await expect(sessions.getByText('Closed',{exact:true})).toBeVisible();
  await expect(sessions.getByText('3 enrolled',{exact:true})).toBeVisible();
  await expect(sessions.getByRole('button',{name:'Share enrollment'})).toHaveCount(0);
  expect(closes).toBe(1);
  await page.getByRole('link',{name:'Attendance',exact:true}).click();
  await page.getByRole('link',{name:'Students',exact:true}).click();
  await expect(section.getByRole('radio',{name:'Roster'})).toBeChecked();
});

test('review labels wrap long current values and omit comparisons for unmatched students',async({page})=>{
  const now='2026-12-22T18:00:00Z';
  const session={id:'demo-session',name:'Roster registration',createdAt:now,expiresAt:now,closedAt:now,enrolledCount:0};
  const longName='Alexandria'.repeat(9);
  const matched={id:'matched',sessionId:session.id,externalId:'0001234',firstName:'Alex',lastName:'Sample',preferredName:null,graduationYear:2028,reason:'existing',submittedAt:now,possibleMatches:[],
    current:{id:'existing',externalId:'0001234',firstName:longName,lastName:'Previous',preferredName:'',graduationYear:null,updatedAt:now,active:true}};
  const unmatched={...matched,id:'unmatched',externalId:'0004321',firstName:'Casey',lastName:'Other',reason:'possible_duplicate',current:null,possibleMatches:[{externalId:'0001234',firstName:'Alex',lastName:'Sample'}]};
  await page.setViewportSize({width:320,height:760});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user:{id:'mentor',role:'MENTOR',email:'mentor@example.test',displayName:'Sample Mentor'}}}));
  await page.route('**/api/v1/admin/enrollment/sessions/open',r=>r.fulfill({json:{sessions:[],pendingReviewCount:2}}));
  await page.route('**/api/v1/admin/enrollment/sessions',r=>r.fulfill({json:{sessions:[session],pending:[matched,unmatched],activity:[]}}));
  await mockAttendance(page);
  await page.goto('/admin/?view=reviews');
  await page.getByRole('radiogroup',{name:'Pending section'}).getByRole('radio',{name:/Enrollment/}).click();
  const reviews=page.getByRole('region',{name:'Enrollment reviews'});
  await reviews.getByRole('listitem').filter({hasText:'Alex Sample'}).getByRole('button',{name:'Review',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Review enrollment'});
  const firstName=dialog.getByLabel('First name',{exact:true});
  await expect(firstName).toHaveAccessibleDescription('Current: '+longName);
  const longDetail=dialog.getByText('Current: '+longName,{exact:true});
  await expect.poll(()=>longDetail.evaluate(el=>{
    const label=el.parentElement!.querySelector('label')!;
    const a=label.getBoundingClientRect(),b=el.getBoundingClientRect(),row=el.parentElement!.getBoundingClientRect();
    const range=document.createRange();range.selectNodeContents(el);
    return b.top>=a.bottom-1&&Math.abs(b.left-a.left)<=1&&b.right<=row.right+1&&range.getClientRects().length>1;
  })).toBe(true);
  await expect(dialog.getByRole('combobox',{name:'Graduation year'})).toHaveAccessibleDescription('Current: Not set');
  await expect(dialog.getByLabel('Preferred first name (optional)',{exact:true})).toHaveAccessibleDescription('Current: Not set');
  expect(await dialog.evaluate(el=>el.scrollWidth)).toBeLessThanOrEqual(await dialog.evaluate(el=>el.clientWidth));
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  await reviews.getByRole('listitem').filter({hasText:'Casey Other'}).getByRole('button',{name:'Review',exact:true}).click();
  await expect(dialog.getByLabel('Student ID',{exact:true})).not.toHaveJSProperty('readOnly',true);
  await expect(dialog.getByText(/^Current:/)).toHaveCount(0);
  await expect(dialog.getByText(/Possible matches:/)).toBeVisible();
});

test('enrollment review warns about an inactive reused ID and permits independent enrollment',async({page})=>{
  const now='2026-12-22T18:00:00Z';
  const session={id:'reuse-session',name:'Roster registration',createdAt:now,expiresAt:now,closedAt:now,enrolledCount:0};
  const item={id:'reuse-item',sessionId:session.id,externalId:'0001234',firstName:'New',lastName:'Student',preferredName:null,graduationYear:2030,reason:'id_conflict',submittedAt:now,possibleMatches:[],
    current:{id:'old-record',externalId:'0001234',firstName:'Former',lastName:'Student',preferredName:null,graduationYear:2024,updatedAt:now,active:false}};
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  await page.route('**/api/v1/auth/me',r=>r.fulfill({json:{user:{id:'mentor',role:'MENTOR',email:'mentor@example.test',displayName:'Sample Mentor'}}}));
  await page.route('**/api/v1/admin/enrollment/sessions/open',r=>r.fulfill({json:{sessions:[],pendingReviewCount:1}}));
  await page.route('**/api/v1/admin/enrollment/sessions',r=>r.fulfill({json:{sessions:[session],pending:[item],activity:[]}}));
  await mockAttendance(page);
  await page.goto('/admin/?view=reviews');
  await page.getByRole('radiogroup',{name:'Pending section'}).getByRole('radio',{name:/Enrollment/}).click();
  await page.getByRole('region',{name:'Enrollment reviews'}).getByRole('button',{name:'Review',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Review enrollment'});
  await expect(dialog.getByText('ID may belong to a different student',{exact:true})).toBeVisible();
  await expect(dialog.getByText(/adds a new student. The previous student keeps their attendance/)).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Approve',exact:true})).toBeEnabled();
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Enrollment reused ID phone.png',animations:'disabled'});
  await page.setViewportSize({width:951,height:844});
  await expect(dialog.getByRole('button',{name:'Approve',exact:true})).toBeEnabled();
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Enrollment reused ID wide.png',animations:'disabled'});
});
