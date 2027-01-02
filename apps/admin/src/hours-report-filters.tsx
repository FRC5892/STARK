import { Flex, Grid, Popover, Text } from '@radix-ui/themes';
import { useId, useRef, useState, type FormEvent } from 'react';
import { isStudentSort, reportHoursPattern, reportHoursToMs, type StudentSort } from '@stark/shared';
import { AdminDataBadge, AdminDataBadgeGroup, AdminButton, AdminError, AdminEvenControlForm, AdminCloseButton, AdminPrimaryButton, AdminSelectField, AdminTextField } from './admin-controls.js';

import { AdminDialog } from './admin-dialog.js';
import { useMediaQuery } from './use-media-query.js';

export type HoursBounds={min:string;max:string};
export type HoursFilters=HoursBounds&{sort:StudentSort};
export const defaultHoursBounds=():HoursBounds=>({min:'',max:''});
export const defaultHoursFilters=():HoursFilters=>({...defaultHoursBounds(),sort:'name'});
const sortLabels:Record<StudentSort,string>={
  name:'Last name',
  id:'Student ID',
  'id-desc':'Student ID: high to low',
  year:'Graduation year',
  'year-desc':'Graduation year: latest first',
  status:'Active first',
  'status-desc':'Inactive first',
  'name-desc':'Last name: Z to A',
  'recorded-desc':'Recorded hours: high to low',
  'recorded-asc':'Recorded hours: low to high',
  'approved-desc':'Approved hours: high to low',
  'approved-asc':'Approved hours: low to high',
  'pending-desc':'Missed checkouts: most first',
  'pending-asc':'Missed checkouts: fewest first',
  'total-desc':'Total hours: high to low',
  'total-asc':'Total hours: low to high',
  'participation-desc':'Meetings: most first',
  'participation-asc':'Meetings: fewest first',
  'date-desc':'Last attended: newest first',
  'date-asc':'Last attended: oldest first',
};

const validBound=(value:unknown):value is string=>typeof value==='string'&&(value===''||reportHoursPattern.test(value));
export function validHoursBounds(value:unknown):value is HoursBounds {
  if(!value||typeof value!=='object')return false;
  const {min,max}=value as Partial<HoursBounds>;
  return validBound(min)&&validBound(max)&&(!min||!max||reportHoursToMs(min)<=reportHoursToMs(max));
}

export function HoursFilterMenu({filters,onApply}:{filters:HoursFilters;onApply:(filters:HoursFilters)=>void}) {
  const boundsLabel=useId();
  const title='Filters and sorting';
  const mobile=useMediaQuery('(max-width: 899px), (pointer: coarse)');
  const triggerRef=useRef<HTMLButtonElement>(null);
  const [open,setOpen]=useState(false);
  const [draft,setDraft]=useState(filters);
  const [error,setError]=useState('');
  const dirty=JSON.stringify(draft)!==JSON.stringify(filters);
  function update(next:HoursFilters){setDraft(next);setError('');}
  function apply(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    event.stopPropagation();
    if(!validHoursBounds(draft)){
      setError('Enter hours of 0 or more (up to 2 decimals). Max must be at least min.');
      return;
    }
    onApply(draft);
    setOpen(false);
  }
  function changeOpen(next:boolean){
    if(next){setDraft(filters);setError('');}
    setOpen(next);
  }
  const button=<AdminButton ref={triggerRef} size="3" aria-label="Hours filters"
      aria-haspopup={mobile?'dialog':undefined} aria-expanded={mobile?open:undefined} onClick={mobile?()=>changeOpen(true):undefined}>
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d="M2 3h12L9.5 8.5V13l-3-1.5v-3L2 3Z"/>
    </svg>
    Filters
  </AdminButton>;
  const closeButton=<AdminCloseButton label="Close filters" onClick={()=>changeOpen(false)}/>;
  const form=<AdminEvenControlForm noValidate data-reload-dirty={dirty} onSubmit={apply}
      beforeActions={error&&<AdminError>{error}</AdminError>}
      leading={<AdminButton onClick={()=>update(defaultHoursFilters())}>Reset</AdminButton>}
      actions={<AdminPrimaryButton type="submit">Apply filters</AdminPrimaryButton>}>
    <AdminSelectField label="Sort by" value={draft.sort}
      onValueChange={sort=>{if(isStudentSort(sort))update({...draft,sort});}}>
      {Object.entries(sortLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}
    </AdminSelectField>
    <Flex role="group" aria-labelledby={boundsLabel} direction="column" gap="1">
      <Text id={boundsLabel} size="2" weight="medium">Total hours</Text>
      <Grid columns="2" gap="3">
        <AdminTextField label="min" inlineLabel inputMode="decimal" value={draft.min}
          maxLength={9} onChange={event=>update({...draft,min:event.target.value})}/>
        <AdminTextField label="max" inlineLabel inputMode="decimal" value={draft.max}
          maxLength={9} onChange={event=>update({...draft,max:event.target.value})}/>
      </Grid>
    </Flex>
  </AdminEvenControlForm>;
  if(mobile)return <>
    {button}
    {open&&<AdminDialog id="hours-filter-dialog" title={title} keyboardSafe closeButtonLabel="Close filters"
      restoreFocus={()=>triggerRef.current} onDismiss={()=>changeOpen(false)}>{form}</AdminDialog>}
  </>;
  return <Popover.Root open={open} onOpenChange={changeOpen}>
    <Popover.Trigger>{button}</Popover.Trigger>
    <Popover.Content align="end" width="320px" maxWidth="calc(100vw - 24px)" size="3" aria-label={title}>
      <Flex direction="column" gap="3">
        <Flex align="center" justify="between" gap="2"><Text weight="bold" size="3">{title}</Text>{closeButton}</Flex>
        {form}
      </Flex>
    </Popover.Content>
  </Popover.Root>;
}

export function HoursFilterBadges({filters,showSort}:{filters:HoursFilters;showSort:boolean}){
  const {sort,min,max}=filters;
  const bounds=min&&max?min+'–'+max+' h':min?min+' h or more':max?max+' h or less':null;
  if(!showSort&&!bounds)return null;
  return <AdminDataBadgeGroup label="Applied Hours filters">
    {showSort&&<AdminDataBadge>Sort: {sortLabels[sort]}</AdminDataBadge>}
    {bounds&&<AdminDataBadge>Total: {bounds}</AdminDataBadge>}
  </AdminDataBadgeGroup>;
}
