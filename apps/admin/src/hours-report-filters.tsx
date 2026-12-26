import { Badge, Box, Flex, Grid, Popover, Text } from '@radix-ui/themes';
import { useId, useRef, useState, type FormEvent } from 'react';
import { isReportSort, reportHoursPattern, reportHoursToMs, reportSearchMaxLength, type ReportSort } from '@stark/shared';
import { AdminButton, AdminError, AdminFormActions, AdminIconButton, AdminPrimaryButton, AdminSelectField, AdminTextField } from './admin-controls.js';

import { AdminDialog } from './admin-dialog.js';
import { useMediaQuery } from './use-media-query.js';

export type HoursBounds={min:string;max:string};
export type HoursFilters=HoursBounds&{search:string;sort:ReportSort};
export const defaultHoursBounds=():HoursBounds=>({min:'',max:''});
export const defaultHoursFilters=():HoursFilters=>({...defaultHoursBounds(),search:'',sort:'name'});
const sortLabels:Record<ReportSort,string>={
  name:'Last name',
  'total-desc':'Total hours: high to low',
  'total-asc':'Total hours: low to high',
  'participation-desc':'Participation: high to low',
  'participation-asc':'Participation: low to high',
  'date-desc':'Last attended: newest first',
  'date-asc':'Last attended: oldest first',
};

const validBound=(value:unknown):value is string=>typeof value==='string'&&(value===''||reportHoursPattern.test(value));
export function validHoursBounds(value:unknown):value is HoursBounds {
  if(!value||typeof value!=='object')return false;
  const {min,max}=value as Partial<HoursBounds>;
  return validBound(min)&&validBound(max)&&(!min||!max||reportHoursToMs(min)<=reportHoursToMs(max));
}
export const validHoursSearch=(value:unknown):value is string=>typeof value==='string'&&value.length<=reportSearchMaxLength;
export const hasHoursFilters=({search,min,max}:HoursFilters)=>Boolean(search||min||max);

export function HoursFilterMenu({filters,onApply}:{filters:HoursFilters;onApply:(filters:HoursFilters)=>void}) {
  const boundsLabel=useId();
  const mobile=useMediaQuery('(max-width: 899px), (pointer: coarse)');
  const triggerRef=useRef<HTMLButtonElement>(null);
  const searchRef=useRef<HTMLInputElement>(null);
  const [open,setOpen]=useState(false);
  const [draft,setDraft]=useState(filters);
  const [error,setError]=useState('');
  const dirty=JSON.stringify(draft)!==JSON.stringify(filters);
  function update(next:HoursFilters){setDraft(next);setError('');}
  function apply(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    event.stopPropagation();
    if(!validHoursBounds(draft)){
      setError('Enter nonnegative hours with up to two decimal places. Maximum must be at least minimum');
      return;
    }
    onApply({...draft,search:draft.search.trim()});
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
  const closeButton=<AdminIconButton aria-label="Close filters" onClick={()=>changeOpen(false)}>
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"
      strokeLinecap="round" aria-hidden="true" focusable="false"><path d="m4 4 8 8m0-8-8 8"/></svg>
  </AdminIconButton>;
  const form=
      <Flex asChild direction="column" gap="3">
        <form noValidate data-reload-dirty={dirty} onSubmit={apply}>
          {!mobile&&<Flex align="center" justify="between" gap="2"><Text weight="bold" size="3">Filters and sorting</Text>{closeButton}</Flex>}
          <AdminTextField ref={searchRef} label="Search students" type="search" value={draft.search} placeholder="Name or ID"
            maxLength={reportSearchMaxLength} autoComplete="off" onChange={event=>update({...draft,search:event.target.value})}/>
          <AdminSelectField label="Sort by" value={draft.sort}
            onValueChange={sort=>{if(isReportSort(sort))update({...draft,sort});}}>
            {Object.entries(sortLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}
          </AdminSelectField>
          <Flex role="group" aria-labelledby={boundsLabel} direction="column" gap="1">
            <Text id={boundsLabel} size="2" weight="medium">Total hours</Text>
            <Grid columns="2" gap="3">
              <AdminTextField label="Minimum" inputMode="decimal" value={draft.min} placeholder="No minimum"
                maxLength={9} onChange={event=>update({...draft,min:event.target.value})}/>
              <AdminTextField label="Maximum" inputMode="decimal" value={draft.max} placeholder="No maximum"
                maxLength={9} onChange={event=>update({...draft,max:event.target.value})}/>
            </Grid>
          </Flex>
          {error&&<AdminError>{error}</AdminError>}
          <AdminFormActions leading={<AdminButton onClick={()=>update(defaultHoursFilters())}>Reset</AdminButton>}>
            <AdminPrimaryButton type="submit">Apply filters</AdminPrimaryButton>
          </AdminFormActions>
        </form>
      </Flex>;
  if(mobile)return <>
    {button}
    {open&&<AdminDialog id="hours-filter-dialog" title="Filters and sorting" keyboardSafe titleActions={closeButton}
      restoreFocus={()=>triggerRef.current} onDismiss={()=>changeOpen(false)}>{form}</AdminDialog>}
  </>;
  return <Popover.Root open={open} onOpenChange={changeOpen}>
    <Popover.Trigger>{button}</Popover.Trigger>
    <Popover.Content align="end" width="320px" maxWidth="calc(100vw - 24px)" size="3" aria-label="Filters and sorting"
      onOpenAutoFocus={event=>{event.preventDefault();searchRef.current?.focus();}}>
      {form}
    </Popover.Content>
  </Popover.Root>;
}

export function HoursFilterBadges({filters}:{filters:HoursFilters}){
  const {search,sort,min,max}=filters;
  const bounds=min&&max?min+'–'+max+' h':min?min+' h or more':max?max+' h or less':null;
  return <Flex wrap="wrap" align="center" gap="2" role="group" aria-label="Applied Hours filters">
    <Badge color="gray" variant="soft" size="2">Sort: {sortLabels[sort]}</Badge>
    {search&&<Box maxWidth="100%" minWidth="0"><Badge color="gray" variant="soft" size="2" style={{maxWidth:'100%'}} title={'Search: '+search}><Text truncate>Search: {search}</Text></Badge></Box>}
    {bounds&&<Badge color="gray" variant="soft" size="2">Total: {bounds}</Badge>}
  </Flex>;
}
