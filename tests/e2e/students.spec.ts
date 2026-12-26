import {expectStandardFields,expectLargeActions,expectEvenControlRows,expectHistoryHeader} from './shared-form-checks';
import {test,expect} from '@playwright/test';

test('mentor can manage student roster on phone and wider display',async({page})=>{
  await page.setViewportSize({width:320,height:680});
  await page.emulateMedia({colorScheme:'dark'});
  const updatedAt='2026-12-17T16:00:00.000Z';
  await page.clock.setFixedTime(new Date('2026-12-21T18:00:00Z'));
  const nextYear=2027;
  const student={id:'synthetic-student',externalId:'000123',firstName:'Synthetic',lastName:'Student',preferredName:'Test',graduationYear:2017,active:true,updatedAt};
  let students=[student];
  await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:{id:'mentor',email:'mentor@example.test',displayName:'Synthetic Mentor',role:'MENTOR'}}}));
  await page.route('**/api/v1/admin/students',async route=>{
    if(route.request().method()==='POST'){
      const data=route.request().postDataJSON();
      if(students.some(s=>s.externalId===data.externalId)){await route.fulfill({status:409,json:{error:'duplicate_id'}});return;}
      expect(data.externalId).toBe('000456');
      const created={...data,id:'new-student',updatedAt};
      students.push(created);await route.fulfill({status:201,json:{student:created}});
    }else await route.fulfill({json:{students}});
  });
  await page.route('**/api/v1/admin/students/synthetic-student',async route=>{
    const data=route.request().postDataJSON();
    expect(data.expectedUpdatedAt).toBe(updatedAt);
    expect(data.firstName).toBe('Corrected');
    expect(data.graduationYear).toBe(nextYear);
    const changed={...student,...data,updatedAt:'2026-12-17T16:01:00.000Z'};
    students=[changed,...students.filter(s=>s.id!==student.id)];
    await route.fulfill({json:{student:changed}});
  });
  await page.route('**/api/v1/admin/students/synthetic-student/audit?*',route=>route.fulfill({json:{logs:[{id:'audit',action:'UPDATED',actor:'Synthetic Mentor',occurredAt:updatedAt,before:student,after:students[0]}]}}));
  await page.route('**/api/v1/admin/enrollment/sessions/open',route=>route.fulfill({json:{sessions:[],pendingReviewCount:0}}));
  await page.goto('/admin/');
  await expect(page.getByRole('heading',{name:'Students',exact:true})).toBeVisible();
  await expect(page.getByRole('list',{name:'Students'})).toBeVisible();
  await expect(page.getByRole('listitem').filter({hasText:'Test Student'}).getByText('Active',{exact:true})).toBeVisible();
  await expect(page.getByRole('radio',{name:'Users'})).toHaveCount(0);
  const filters=page.getByRole('group',{name:'Student filters'});
  const search=filters.getByRole('searchbox',{name:'Search students'});
  const statusFilter=filters.getByRole('combobox',{name:'Status',exact:true});
  const sortFilter=filters.getByRole('combobox',{name:'Sort by',exact:true});
  await expect.poll(async()=>{
    const [query,status,sort]=await Promise.all([search.locator("..").boundingBox(),statusFilter.boundingBox(),sortFilter.boundingBox()]);
    return !!query&&!!status&&!!sort&&query.y+query.height<=status.y&&status.y+status.height<=sort.y&&
      Math.abs(query.height-status.height)<=1&&Math.abs(status.height-sort.height)<=1;
  }).toBe(true);
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Radix Students phone.png',animations:'disabled'});
  await search.fill('000123');
  await page.getByRole('button',{name:'Edit Test Student (000123)'}).click();
  await page.getByLabel('First name',{exact:true}).fill('Corrected');
  const yearField=page.getByRole('combobox',{name:'Graduation year (optional)',exact:true});
  await expect(yearField).toHaveText('2017');
  await yearField.click();
  await expect(page.getByRole('option',{name:'2017',exact:true})).toBeVisible();
  await page.getByRole('option',{name:'Not set',exact:true}).click();
  await expect(yearField).toHaveText('Not set');
  await yearField.click();
  await page.getByRole('option',{name:String(nextYear),exact:true}).click();
  const editStudent=page.getByRole('dialog',{name:'Edit student'});
  await expect(editStudent).toBeVisible();
  await expectStandardFields(editStudent,5);
  await expectLargeActions(editStudent);
  await expectEvenControlRows(editStudent,6);
  const activeStudent=editStudent.getByRole('switch',{name:'Student status'});
  await expect(activeStudent).toBeChecked();
  await expect.poll(async()=>{
    const [field,button]=await Promise.all([activeStudent.boundingBox(),page.getByRole('button',{name:'Save'}).boundingBox()]);
    return field&&button?button.y-field.y-field.height:0;
  }).toBeGreaterThanOrEqual(23);
  await activeStudent.click();
  await expect(activeStudent).not.toBeChecked();
  await expect(page.locator('.students')).toHaveAttribute('data-reload-dirty','true');
  await page.mouse.click(2,2);
  await expect(editStudent).toBeVisible();
  await expect(editStudent.getByLabel('First name',{exact:true})).toHaveValue('Corrected');
  await expect(activeStudent).not.toBeChecked();
  page.once('dialog',dialog=>dialog.dismiss());
  await editStudent.getByRole('button',{name:'Cancel',exact:true}).click();
  await expect(editStudent).toBeVisible();
  await expect(activeStudent).not.toBeChecked();
  if(process.env.STARK_PREVIEW_DIR)await editStudent.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Student edit dialog.png',animations:'disabled'});
  await page.getByRole('button',{name:'Save'}).click();
  const updatedToast=page.getByRole('group',{name:'Student updated',exact:true});
  await expect(updatedToast).toBeVisible();
  await updatedToast.getByRole('button',{name:'Dismiss notification'}).click();
  await expect(updatedToast).toHaveCount(0);
  await expect(editStudent).toHaveCount(0);
  const status=filters.getByRole('combobox',{name:'Status',exact:true});
  await status.click();
  await page.getByRole('option',{name:'Inactive',exact:true}).click();
  const editedRow=page.getByRole('button',{name:'Edit Test Student (000123)'});
  await editedRow.click();
  const studentMenu=page.getByRole('button',{name:'Student actions menu',exact:true});
  await studentMenu.click();
  await page.getByRole('menuitem',{name:'History',exact:true}).click();
  const historyDialog=page.getByRole('dialog',{name:'Student history'});
  await expectHistoryHeader(historyDialog,'Student history');
  const history=historyDialog.getByRole('list',{name:'Student change history'});
  await expect(history.getByRole('definition').filter({hasText:'Synthetic → Corrected'})).toBeVisible();
  if(process.env.STARK_PREVIEW_DIR)await history.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Student audit details.png'});
  // Clicking outside the nested X-dialog closes only History, not the editor.
  await page.mouse.click(2,2);
  await expect(historyDialog).toHaveCount(0);
  await expect(editStudent).toBeVisible();
  await expect(studentMenu).toBeFocused();
  await editStudent.getByRole('button',{name:'Cancel',exact:true}).click();
  await expect(editStudent).toHaveCount(0);
  await expect(editedRow).toBeFocused();
  await page.getByLabel('Search students').clear();
  const studentActions=page.getByRole('group',{name:'Student actions'});
  const studentActionsButtons=studentActions.getByRole('button');
  await expect(studentActionsButtons).toHaveCount(2);
  await expect(studentActionsButtons.nth(1)).toHaveAccessibleName('Student roster operations');
  await expect(studentActionsButtons.nth(0)).toHaveAccessibleName('Add student');
  await expect(studentActionsButtons.nth(0).locator('svg[aria-hidden="true"]')).toBeVisible();
  await expect(studentActionsButtons.nth(1).locator('svg[aria-hidden="true"]')).toBeVisible();
  const originalViewport=page.viewportSize();
  for(const width of [320, 390, 1024]){
    await page.setViewportSize({width,height:800});
    await expect.poll(()=>studentActionsButtons.evaluateAll(buttons=>
      buttons.map(button=>button.getBoundingClientRect().height)
    )).toEqual(width<360?[32,32]:[40,40]);
    await expect.poll(async()=>{
      const [toolbar,add,menu]=await Promise.all([studentActions.boundingBox(),studentActionsButtons.nth(0).boundingBox(),studentActionsButtons.nth(1).boundingBox()]);
      return !!toolbar&&!!add&&!!menu&&Math.abs(add.x-toolbar.x)<=1&&Math.abs(menu.x+menu.width-toolbar.x-toolbar.width)<=1;
    }).toBe(true);
  }
  if(originalViewport) await page.setViewportSize(originalViewport);
  await expect(studentActions.getByRole('button',{name:'Refresh',exact:true})).toHaveCount(0);
  await studentActions.getByRole('button',{name:'Add student'}).click();
  const addStudent=page.getByRole('dialog',{name:'Add student'});
  await expect(addStudent).toBeVisible();
  await expectStandardFields(addStudent,5);
  await expectLargeActions(addStudent);
  await expectEvenControlRows(addStudent,6);
  const studentId=addStudent.getByRole('textbox',{name:'Student ID',exact:true});
  await expect(studentId).toHaveAttribute('inputmode','numeric');
  await expect(studentId).toHaveAttribute('pattern','[0-9]+');
  await studentId.fill('000123');
  await page.getByLabel('First name',{exact:true}).fill('Another');
  await page.getByLabel('Last name',{exact:true}).fill('Synthetic');
  const preferredName=page.getByLabel('Preferred first name (optional)',{exact:true});
  await preferredName.fill('Nickname');
  await expect(page.getByText('Displayed full name: Nickname Synthetic',{exact:true})).toBeVisible();
  await addStudent.getByRole('button',{name:'Add',exact:true}).click();
  await expect(addStudent.getByRole('alert')).toHaveText(/already assigned/);
  await expect(addStudent.getByRole('alert')).toHaveAttribute('data-accent-color','red');
  if(process.env.STARK_PREVIEW_DIR)await addStudent.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Students Radix form and alert.png',animations:'disabled'});
  await expect(preferredName).toHaveValue('Nickname');
  await studentId.fill('000456');
  await addStudent.getByRole('button',{name:'Add',exact:true}).click();
  await expect(addStudent).toHaveCount(0);
  const toast=page.getByRole('group',{name:'Student added',exact:true});
  await expect(toast).toBeVisible();
  await expect(toast.getByRole('button',{name:'Dismiss notification'})).toBeVisible();
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/STARK student added toast.png',animations:'disabled'});
  await toast.getByRole('button',{name:'Dismiss notification'}).click();
  await expect(toast).toHaveCount(0);
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.setViewportSize({width:951,height:600});
  await page.emulateMedia({colorScheme:'light'});
  await status.click();
  await page.getByRole('option',{name:'All students',exact:true}).click();
  await expect(page.getByRole('button',{name:'Edit Nickname Synthetic (000456)'})).toBeVisible();
  const table=page.getByRole('table',{name:'Students'});
  await expect(table).toBeVisible();
  await expect(table.getByRole('columnheader')).toHaveText(['Student','Student ID','Graduation year','Status','Actions']);
  await expect(table.getByRole('row').filter({hasText:'Nickname Synthetic'}).getByText('Active',{exact:true})).toBeVisible();
  await table.getByRole('button',{name:'Edit Nickname Synthetic (000456)'}).click();
  await expect(editStudent).toBeVisible();
  await editStudent.getByRole('button',{name:'Cancel',exact:true}).click();
  await expect(table.getByRole('button',{name:'Edit Nickname Synthetic (000456)'})).toBeFocused();
  await expect.poll(async()=>{
    const [query,statusBox,sortBox]=await Promise.all([search.locator("..").boundingBox(),statusFilter.boundingBox(),sortFilter.boundingBox()]);
    return !!query&&!!statusBox&&!!sortBox&&Math.abs(query.y-statusBox.y)<=1&&
      Math.abs(statusBox.y-sortBox.y)<=1&&statusBox.x>=query.x+query.width&&sortBox.x>=statusBox.x+statusBox.width;
  }).toBe(true);
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(951);
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Radix Students wide.png',animations:'disabled'});
});

test('student operations offer CSV preview, explicit confirmation and export on phone',async({page})=>{
  await page.setViewportSize({width:390,height:800});
  await page.emulateMedia({colorScheme:'dark'});
  const student={id:'synthetic-csv',externalId:'000456',firstName:'Casey',lastName:'Sample',preferredName:null,graduationYear:2030,active:true};
  const csv='Student ID,First name,Last name,Graduation year\r\n000456,Casey,Sample,2030\r\n';
  let imported=false;
  await page.route('**/api/v1/auth/me',route=>route.fulfill({json:{user:{id:'mentor',email:'mentor@example.test',displayName:'Synthetic Mentor',role:'MENTOR'}}}));
  await page.route('**/api/v1/admin/students',route=>route.fulfill({json:{students:imported?[student]:[]}}));
  await page.route('**/api/v1/admin/students/import/preview',route=>{
    expect(route.request().postDataJSON()).toEqual({csv});
    return route.fulfill({json:{revision:'preview',rows:[{...student,row:1,action:'add',detail:'Add new student'}]}});
  });
  await page.route('**/api/v1/admin/students/import/confirm',route=>{
    expect(route.request().postDataJSON()).toEqual({csv,revision:'preview',completeProvisional:false});
    imported=true;
    return route.fulfill({json:{added:1,completed:0,skipped:0}});
  });
  await page.route('**/api/v1/admin/students/export.csv',route=>route.fulfill({body:csv,contentType:'text/csv'}));
  await page.goto('/admin/');
  const menu=page.getByRole('button',{name:'Student roster operations'});
  await menu.focus();
  await menu.press('ArrowDown');
  const enrollmentItem=page.getByRole('menuitem',{name:'Enrollment'});
  await expect(enrollmentItem).toBeFocused();
  await enrollmentItem.press('ArrowDown');
  const importItem=page.getByRole('menuitem',{name:'Import CSV'});
  const exportItem=page.getByRole('menuitem',{name:'Export CSV'});
  await expect(importItem).toBeFocused();
  await importItem.press('ArrowDown');
  await expect(exportItem).toBeFocused();
  await importItem.hover();
  await expect(importItem).toHaveAttribute('data-highlighted','');
  for(const item of [enrollmentItem,importItem,exportItem]) {
    await expect(item.locator('svg[aria-hidden="true"]')).toBeVisible();
  }
  const gap=await page.getByRole('menu').evaluate(el=>{
    const items=[...el.querySelectorAll('[role=menuitem]')].map(item=>item.getBoundingClientRect());
    return Math.min(...items.slice(1).map((item,i)=>item.top-items[i].bottom));
  });
  expect(gap).toBeGreaterThanOrEqual(8);
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Students operations menu hover.png',animations:'disabled'});
  await importItem.click();
  const dialog=page.getByRole('dialog',{name:'Import student roster'});
  await expect(dialog.getByRole('button',{name:'Import',exact:true})).toBeDisabled();
  await expectLargeActions(dialog);
  await expectEvenControlRows(dialog,1);
  const fileChooser=page.waitForEvent('filechooser');
  const choose=dialog.getByRole('button',{name:'Choose CSV file',exact:true});
  await expect(choose).toHaveClass(/rt-r-size-3/);
  await choose.click();
  await (await fileChooser).setFiles({name:'synthetic-roster.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
  await expect(dialog.getByText('synthetic-roster.csv',{exact:true})).toBeVisible();
  await expect(dialog.getByText('Casey Sample · ID 000456')).toBeVisible();
  expect(imported).toBe(false);
  if(process.env.STARK_PREVIEW_DIR)await page.screenshot({path:process.env.STARK_PREVIEW_DIR+'/Student CSV preview.png',animations:'disabled'});
  await dialog.getByRole('button',{name:'Import 1 student'}).click();
  await expect(dialog).toHaveCount(0);
  await expect(menu).toBeFocused();
  await expect(page.getByRole('button',{name:'Edit Casey Sample (000456)'})).toBeVisible();
  await menu.click();
  const download=page.waitForEvent('download');
  await page.getByRole('menuitem',{name:'Export CSV'}).click();
  expect((await download).suggestedFilename()).toBe('stark-student-roster.csv');
});
