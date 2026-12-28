import { createContext, useContext, useId, useRef, useState, type ChangeEvent, type ComponentProps, type ReactNode } from 'react';
import { Badge, Box, Button, Card, Checkbox, DropdownMenu, Flex, Grid, IconButton, SegmentedControl, Spinner, Switch, Table, Text } from '@radix-ui/themes';

import { useMediaQuery } from './use-media-query.js';
import { FormPrimaryButton, FormEvenControlForm, FormEvenControlPanel, formSectionGap, formControlHeight } from '../../../packages/shared/ui/radix-form.js';

export { FormTextField as AdminTextField, FormSelectField as AdminSelectField } from '../../../packages/shared/ui/radix-form.js';

// Tab-level actions and dialog actions share the stock large Radix size.
const largeActionSize = '3';
export const adminFormSectionGap = formSectionGap;
const AdminActionSizeContext = createContext<ComponentProps<typeof Button>['size']>(undefined);

export function useTabActionSize() {
  return useMediaQuery('(max-width: 359px)')?'2':largeActionSize;
}

export function AdminLargeActions({children}:{children:ReactNode}) {
  return <AdminActionSizeContext.Provider value={largeActionSize}>{children}</AdminActionSizeContext.Provider>;
}

// Use one stock segmented navigation layout for nested Admin sections.
export function AdminSectionNavigation({label,value,onValueChange,children}:{label:string;value:string;onValueChange:(value:string)=>void;children:ReactNode}){
  return <Flex asChild direction="column" mb="5"><nav aria-label={label+' navigation'}>
    <Box width={{initial:'100%',sm:'max-content'}}>
      <SegmentedControl.Root aria-label={label+' section'} size="3" value={value} variant="surface"
        onValueChange={onValueChange} style={{width:'100%'}}>{children}</SegmentedControl.Root>
    </Box>
  </nav></Flex>;
}

const recentDateTime=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const olderDateTime=new Intl.DateTimeFormat(undefined,{year:'2-digit',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
export function AdminTimestamp({value}:{value:string}){
  const date=new Date(value);
  const format=date.getFullYear()===new Date().getFullYear()?recentDateTime:olderDateTime;
  return <time dateTime={value}>{format.format(date)}</time>;
}

export const adminFilterLayoutProps = {gap:'3',gapY:formSectionGap,align:'end'} as const;

type DraftBaseline = {'data-reload-value'?: string};
type CheckProps = {label:string;checked?:boolean;disabled?:boolean;onCheckedChange:(checked:boolean)=>void} & DraftBaseline;

export function AdminCheckbox({label,checked,disabled,onCheckedChange}:CheckProps) {
  return <Flex asChild align="center" gap="2"><label>
    <Checkbox checked={checked} disabled={disabled} onCheckedChange={value=>onCheckedChange(value===true)} />
    <Text size="2">{label}</Text>
  </label></Flex>;
}

// Keep the browser's native picker, with the same visible Radix control as
// the other forms. File names stay in this dialog only.
export function AdminFileField({label,accept,disabled,onChange}:{label:string;accept:string;disabled?:boolean;onChange:(event:ChangeEvent<HTMLInputElement>)=>void}) {
  const input=useRef<HTMLInputElement>(null);
  const nameId=useId();
  const [name,setName]=useState('');
  return <Flex direction="column" gap="1" align="start">
    <input ref={input} hidden type="file" aria-label={label} accept={accept} disabled={disabled} onChange={event=>{
      setName(event.currentTarget.files?.[0]?.name??'');onChange(event);
    }}/>
    <Text as="div" size="2" color="gray" id={nameId} style={{overflowWrap:'anywhere',maxWidth:'100%'}}>{name||'No file selected'}</Text>
    <AdminButton size="3" aria-describedby={nameId} disabled={disabled} onClick={()=>input.current?.click()}>Choose {label}</AdminButton>
  </Flex>;
}

export function AdminBinaryControl({label,checked,disabled,onCheckedChange,offLabel='Off',onLabel='On',onColor='jade',layout='inline'}:{
  label:string;checked:boolean;disabled?:boolean;onCheckedChange:(checked:boolean)=>void;offLabel?:string;onLabel?:string;
  onColor?:'jade'|'amber';layout?:'inline'|'field';
}) {
  const id=useId();
  const isField=layout==='field';
  const state=<Text size="2" color={checked?onColor:'gray'}>{checked?onLabel:offLabel}</Text>;
  const control=<Flex align="center" gap="2" minHeight={isField?formControlHeight:undefined} data-form-control-slot={isField||undefined}>
    {!isField&&state}
    <Switch id={id} aria-label={isField?undefined:label} size="3" variant="surface" color={onColor} checked={checked}
      disabled={disabled} onCheckedChange={onCheckedChange}/>
    {isField&&state}
  </Flex>;
  if(!isField)return control;
  return <Flex direction="column" gap="1">
    <Text as="label" size="2" weight="medium" htmlFor={id}>{label}</Text>
    {control}
  </Flex>;
}

const availabilityLabels={active:'Active',disabled:'Disabled'} as const;
const statusBadgeProps={
  active:{label:availabilityLabels.active,color:'jade',variant:'soft'},
  inactive:{label:'Inactive',color:'gray',variant:'outline'},
  disabled:{label:availabilityLabels.disabled,color:'gray',variant:'outline'},
  pending:{label:'Pending',color:'amber',variant:'soft',title:'Awaiting first sign-in'},
  revoked:{label:'Revoked',color:'red',variant:'outline'},
} as const;

export function AdminStatusBadge({state}:{state:keyof typeof statusBadgeProps}) {
  const {label,...props}=statusBadgeProps[state];
  return <Badge {...props} size="1" radius="full">{label}</Badge>;
}

export function AdminAvailabilityField(props:Pick<ComponentProps<typeof AdminBinaryControl>,'label'|'checked'|'disabled'|'onCheckedChange'>) {
  return <AdminBinaryControl {...props} layout="field" onLabel={availabilityLabels.active} offLabel={availabilityLabels.disabled}/>;
}

export function AdminEditButton({target,...props}:{target:string}&Pick<ComponentProps<typeof Button>,'aria-controls'|'disabled'|'onClick'>) {
  return <AdminButton {...props} size="2" aria-label={'Edit '+target} aria-haspopup="dialog"><Text wrap="nowrap">Edit</Text></AdminButton>;
}

export function AdminFormActions({leading,children,embedded=false}:{leading?:ReactNode;children:ReactNode;embedded?:boolean}) {
  return <AdminLargeActions><Flex mt={embedded?'0':'3'} gap={formSectionGap} gapY="8" wrap="wrap" align="start" justify="end">
    {leading&&<Box mr="auto">{leading}</Box>}
    <Flex gap={formSectionGap} gapY="8" wrap="wrap" justify="end" minWidth="0" maxWidth="100%" data-admin-trailing-actions>{children}</Flex>
  </Flex></AdminLargeActions>;
}

type AdminEvenActions = {actions:ReactNode;leading?:ReactNode};
export function AdminEvenControlForm({actions,leading,...props}:ComponentProps<typeof FormEvenControlForm>&AdminEvenActions) {
  return <FormEvenControlForm {...props} actions={<AdminFormActions embedded leading={leading}>{actions}</AdminFormActions>}/>;
}

export function AdminEvenControlPanel({actions,leading,...props}:ComponentProps<typeof FormEvenControlPanel>&AdminEvenActions) {
  return <FormEvenControlPanel {...props} actions={<AdminFormActions embedded leading={leading}>{actions}</AdminFormActions>}/>;
}

export function AdminButton({type='button',variant,color,highContrast,size,...props}:ComponentProps<typeof Button>) {
  const defaultSize=useContext(AdminActionSizeContext);
  return <Button {...props} size={size??defaultSize} type={type} variant={variant??(type==='submit'?'solid':'soft')}
    color={color??(type==='submit'?'orange':'gray')} highContrast={highContrast??(type==='submit')}/>;
}

export function AdminPrimaryButton({size,...props}:ComponentProps<typeof Button>) {
  const defaultSize=useContext(AdminActionSizeContext);
  return <FormPrimaryButton {...props} size={size??defaultSize}/>;
}

export function AdminIconButton({variant='soft',color='gray',size='3',...props}:ComponentProps<typeof IconButton>) {
  return <IconButton {...props} type="button" variant={variant} color={color} size={size}/>;
}

export function AdminCloseButton({label='Close',onClick}:{label?:string;onClick:()=>void}) {
  return <AdminIconButton aria-label={label} onClick={onClick}>
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"
      strokeLinecap="round" aria-hidden="true" focusable="false"><path d="m4 4 8 8m0-8-8 8"/></svg>
  </AdminIconButton>;
}

// Icons accompany visible labels; the stock Radix item handles spacing, focus and hover.
export function AdminOperationItem({icon,children,...props}:ComponentProps<typeof DropdownMenu.Item>&{icon:'add'|'import'|'export'|'history'}) {
  return <DropdownMenu.Item {...props}>
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {icon==='add'?<path d="M8 3v10M3 8h10"/>:icon==='history'?<path d="M1.75 7.5a6.25 6.25 0 1 1 1.5 4.6M1.75 3.5v4h4M8 5v3.25l2 1.25"/>:<>
        <path d="M2.5 10v3.5h11V10"/>
        {icon==='import'?<path d="M8 2.5V10m-3-3 3 3 3-3"/>:<path d="M8 10V2.5m-3 3 3-3 3 3"/>}
      </>}
    </svg>
    {children}
  </DropdownMenu.Item>;
}

export type AdminAddAction = {label:string;disabled?:boolean;onSelect:()=>boolean|void};
export function AdminOperationsMenu({label,children,triggerRef,onCloseAutoFocus,addAction}:{label:string;children:ReactNode;triggerRef?:ComponentProps<typeof IconButton>['ref'];onCloseAutoFocus?:ComponentProps<typeof DropdownMenu.Content>['onCloseAutoFocus'];addAction?:AdminAddAction}) {
  const size=useTabActionSize();
  const openingAdd=useRef(false);
  return <DropdownMenu.Root>
    <DropdownMenu.Trigger>
      <AdminIconButton ref={triggerRef} aria-label={label} size={size}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" focusable="false">
          <circle cx="8" cy="3" r="1.5"/><circle cx="8" cy="8" r="1.5"/><circle cx="8" cy="13" r="1.5"/>
        </svg>
      </AdminIconButton>
    </DropdownMenu.Trigger>
    <DropdownMenu.Content align="end" size="2" variant="soft" color="gray" onCloseAutoFocus={event=>{
      // A selected Add item launches a modal. Let that modal take focus.
      if(openingAdd.current){event.preventDefault();openingAdd.current=false;}
      onCloseAutoFocus?.(event);
    }}>
      <Flex direction="column" gap="2">
        {addAction&&<AdminOperationItem icon="add" disabled={addAction.disabled} onSelect={()=>{
          openingAdd.current=addAction.onSelect()!==false;
        }}>{addAction.label}</AdminOperationItem>}
        {children}
      </Flex>
    </DropdownMenu.Content>
  </DropdownMenu.Root>;
}

// Text can flow alongside and below the operations button. Contain the
// float so cards, table rows and forms always keep their full width.
export function AdminMenuFlow({label,menu,children}:{label:string;menu:ReactNode;children:ReactNode}) {
  return <div className={"admin-menu-flow"+(menu?" admin-menu-has-button":"")} role="group" aria-label={label}>
    {menu&&<div className="admin-menu-float">{menu}</div>}
    {children}
  </div>;
}

// Informational data pills share the same orange outline as applied filters.
export function AdminDataBadge(props:Omit<ComponentProps<typeof Badge>,'color'|'variant'|'size'|'radius'>) {
  return <Badge {...props} color="orange" variant="outline" radius="full" size="2" highContrast/>;
}

export function AdminResultBadge({children}:{children:ReactNode}) {
  const menuSize=useTabActionSize();
  return <Flex align="center" minHeight={menuSize==="2"?"32px":"40px"} minWidth="0">
    <AdminDataBadge style={{maxWidth:"100%"}}><Text size="1" style={{whiteSpace:"normal",overflowWrap:"anywhere"}}>{children}</Text></AdminDataBadge>
  </Flex>;
}

// Page copy lines up with the content inside cards, not their outer edges.
export function AdminPageText({children,color,weight,size='3'}:Pick<ComponentProps<typeof Text>,'children'|'color'|'weight'|'size'>) {
  return <Text as="p" className="admin-page-copy" size={size} m="0" color={color} weight={weight}>{children}</Text>;
}

export function AdminEmptyState({children,page=false}:{children:ReactNode;page?:boolean}) {
  return page?<AdminPageText>{children}</AdminPageText>:<Text as="p" size="3">{children}</Text>;
}

export function AdminError({page=false,className,...props}:Pick<ComponentProps<typeof Text>,'children'|'className'|'align'>&{page?:boolean}) {
  return <Text as="p" role="alert" color="red" highContrast
    className={page?["admin-page-copy",className].filter(Boolean).join(" "):className}
    m={page?"0":undefined} {...props}/>;
}


// Use one fixed alignment per listing. Dense tables can align stacked details
// at the top without changing individual cells or overriding Radix spacing.
export function AdminTableRow({align='center',...props}:ComponentProps<typeof Table.Row>) {
  return <Table.Row {...props} align={align}/>;
}

export function AdminLoading({children,page=false}:{children:ReactNode;page?:boolean}) {
  return <Flex className={page?"admin-page-copy":undefined} align="center" gap="2" role="status"><Spinner/><Text>{children}</Text></Flex>;
}

// Keep list semantics, surface and size consistent across record views.
// Callers own record-specific content and actions, not the card styling.
export function AdminRecordList({label,children}:{label:string;children:ReactNode}) {
  return <Flex direction="column" gap="3" role="list" aria-label={label}>{children}</Flex>;
}
export function AdminRecordCard(props:Omit<ComponentProps<typeof Card>,'size'|'variant'|'role'>) {
  return <Card {...props} size="2" variant="surface" role="listitem"/>;
}
export function AdminIdentityActionCard({identity,status,action,...props}:Omit<ComponentProps<typeof AdminRecordCard>,'children'>&{identity:ReactNode;status:ReactNode;action:ReactNode}) {
  return <AdminRecordCard {...props}><Grid columns="minmax(0, 1fr) auto" gap="3">
    {identity}<Flex direction="column" align="end" justify="between" gap="2">{status}{action}</Flex>
  </Grid></AdminRecordCard>;
}
export function AdminDataTable({caption,children}:{caption:string;children:ReactNode}) {
  return <Table.Root variant="surface" size="2"><caption className="admin-section-heading">{caption}</caption>{children}</Table.Root>;
}
export function AdminSubmitActions({onCancel,cancelDisabled,submitDisabled,children}:{onCancel:()=>void;cancelDisabled?:boolean;submitDisabled?:boolean;children:ReactNode}) {
  return <><AdminButton disabled={cancelDisabled} onClick={onCancel}>Cancel</AdminButton>
    <AdminPrimaryButton type="submit" disabled={submitDisabled}>{children}</AdminPrimaryButton></>;
}
