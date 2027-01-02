import {expect,type Locator} from '@playwright/test';

// Verify the design contract in the rendered application rather than
// duplicating the form component's implementation in a unit test.
export async function expectStandardFields(scope:Locator,count:number){
  const fields=scope.locator('.rt-TextFieldRoot, .rt-SelectTrigger');
  await expect(fields).toHaveCount(count);
  for(const field of await fields.all()){
    await expect(field).toBeVisible();
    expect((await field.boundingBox())!.height).toBeGreaterThanOrEqual(32);
  }
}

// Exercise the shared action size on real dialogs, including narrow layouts.
export async function expectLargeActions(scope:Locator){
  const actions=scope.locator('.rt-Button');
  expect(await actions.count()).toBeGreaterThan(0);
  for(const action of await actions.all()){
    await expect(action).toBeVisible();
    expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(32);
  }
  await expect.poll(()=>scope.evaluate(el=>{
    const bounds=el.getBoundingClientRect();
    return [...el.querySelectorAll('.rt-Button')].every(button=>{
      const rect=button.getBoundingClientRect();
      return rect.left>=bounds.left-1&&rect.right<=bounds.right+1;
    });
  })).toBe(true);
}

// Each distinct row and action row share the same height and vertical pitch.
// For Hours, the bounds and action rows each hold two side-by-side controls.
export async function expectEvenControlRows(scope:Locator,count:number){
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
    const height=controls[0].height;
    const allTops=[...tops,...actionTops];
    const pitch=allTops[1]-start;
    return height>=32&&pitch>=height
      &&[...controls,...actions].every(control=>Math.abs(control.height-height)<=1)
      &&allTops.every((top,index)=>Math.abs(top-start-index*pitch)<=1);
  },count)).toBe(true);
}

export async function expectAddDialogRhythm(scope:Locator){
  await expectEvenControlRows(scope,2);
  await expect.poll(()=>scope.evaluate(el=>{
    const description=el.querySelector('[id$="-description"]');
    const fields=el.querySelector('[data-form-fields]');
    const footer=el.querySelector('[data-admin-trailing-actions]');
    if(!description||!fields||!footer)return false;
    const controls=[...footer.children].map(child=>child.getBoundingClientRect());
    if(controls.length!==2)return false;
    const verticalGap=fields.getBoundingClientRect().top-description.getBoundingClientRect().bottom;
    const horizontalGap=controls[1].left-controls[0].right;
    return verticalGap>=8&&horizontalGap>=8&&Math.abs(verticalGap-horizontalGap)<=1;
  })).toBe(true);
}

// All five history entry points share the same header and independently
// scrolling records; closing must not require reaching the bottom.
export async function expectHistoryHeader(scope:Locator,title:string){
  const close=scope.getByRole('button',{name:'Close',exact:true});
  const records=scope.getByRole('region',{name:title+' records',exact:true});
  await expect(scope.getByRole('heading',{name:title,exact:true})).toBeInViewport({ratio:1});
  await expect(close).toBeEnabled();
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

// All Admin table cells, including column headings and stacked row details,
// use the shared centered-row presentation instead of per-screen overrides.
export async function expectCenteredTableRows(table:Locator) {
  await expect(table).toBeVisible();
  await expect.poll(()=>table.evaluate(el=>{
    const cells=[...el.querySelectorAll('th,td')];
    return cells.length>0&&cells.every(cell=>getComputedStyle(cell).verticalAlign==='middle');
  })).toBe(true);
}


// The mobile title must line up with the record border, not the text inset.
export async function expectSectionTitleAligned(section:Locator,record:Locator){
  const heading=section.getByRole('heading',{level:3}).first();
  await expect(heading).toBeVisible();
  await expect(record).toBeVisible();
  const left=await heading.evaluate(el=>el.getBoundingClientRect().left+parseFloat(getComputedStyle(el).paddingLeft));
  expect(Math.abs(left-(await record.boundingBox())!.x)).toBeLessThanOrEqual(1);
}


// Rendered date/clock groups must not split (including the AM/PM marker).
export async function expectTimestampGroups(container:Locator){
  const timestamps=container.locator('time[datetime]');
  expect(await timestamps.count()).toBeGreaterThan(0);
  for(const timestamp of await timestamps.all()){
    const groups=timestamp.locator(':scope > span');
    expect(await groups.count()).toBeGreaterThan(0);
    for(const group of await groups.all()){
      await expect(group).toBeVisible();
      const tops=await group.evaluate(el=>{
        const range=document.createRange();range.selectNodeContents(el);
        return Array.from(range.getClientRects(),r=>r.top);
      });
      expect(tops.length).toBeGreaterThan(0);
      expect(Math.max(...tops)-Math.min(...tops)).toBeLessThanOrEqual(1);
      await expect(group).toHaveCSS('white-space','nowrap');
    }
  }
}
