import { Badge, Box, Flex, Grid, Popover, Text } from '@radix-ui/themes';
import { useState, type FormEvent } from 'react';
import { isReportSort, reportHoursPattern, reportHoursToMs, reportSearchMaxLength, type ReportSort } from '@stark/shared';
import { AdminButton, AdminError, AdminFormActions, AdminPrimaryButton, AdminSelectField, AdminTextField, adminFilterFieldProps } from './admin-controls.js';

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
  return <Popover.Root open={open} onOpenChange={next=>{
    if(next){setDraft(filters);setError('');}
    setOpen(next);
  }}>
    <Popover.Trigger>
      <AdminButton size={adminFilterFieldProps.size} aria-label="Hours filters">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
          <path d="M2 3h12L9.5 8.5V13l-3-1.5v-3L2 3Z"/>
        </svg>
        Filters
      </AdminButton>
    </Popover.Trigger>
    <Popover.Content align="end" width="320px" maxWidth="calc(100vw - 24px)" size="3" aria-label="Hours filters">
      <Flex asChild direction="column" gap="3">
        <form noValidate data-reload-dirty={dirty} onSubmit={apply}>
          <Text weight="bold" size="3">Filters and sorting</Text>
          <AdminTextField {...adminFilterFieldProps} label="Search students" type="search" value={draft.search} placeholder="Name or ID"
            maxLength={reportSearchMaxLength} autoComplete="off" onChange={event=>update({...draft,search:event.target.value})}/>
          <AdminSelectField {...adminFilterFieldProps} label="Sort by" value={draft.sort}
            onValueChange={sort=>{if(isReportSort(sort))update({...draft,sort});}}>
            {Object.entries(sortLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}
          </AdminSelectField>
          <Text size="2" weight="medium">Total hours</Text>
          <Grid columns="2" gap="3">
            <AdminTextField {...adminFilterFieldProps} label="Minimum" inputMode="decimal" value={draft.min} placeholder="No minimum"
              maxLength={9} onChange={event=>update({...draft,min:event.target.value})}/>
            <AdminTextField {...adminFilterFieldProps} label="Maximum" inputMode="decimal" value={draft.max} placeholder="No maximum"
              maxLength={9} onChange={event=>update({...draft,max:event.target.value})}/>
          </Grid>
          {error&&<AdminError>{error}</AdminError>}
          <AdminFormActions leading={<AdminButton onClick={()=>update(defaultHoursFilters())}>Reset</AdminButton>}>
            <AdminButton onClick={()=>setOpen(false)}>Cancel</AdminButton>
            <AdminPrimaryButton type="submit">Apply filters</AdminPrimaryButton>
          </AdminFormActions>
        </form>
      </Flex>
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
