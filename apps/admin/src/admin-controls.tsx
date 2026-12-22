import { Children, isValidElement, useId, type ComponentProps, type ReactNode } from 'react';
import { Badge, Button, Checkbox, Flex, IconButton, Switch, Select, Table, Text, TextField } from '@radix-ui/themes';

import { useMediaQuery } from './use-media-query.js';

export function useTabActionSize() {
  return useMediaQuery('(max-width: 359px)')?'2':'3';
}

// Keep filter controls on a common Radix size and surface without restyling inputs.
export const adminFilterFieldProps = {size:'3',variant:'surface'} as const;
export const adminFilterLayoutProps = {gap:'3',align:'end'} as const;

type DraftBaseline = {'data-reload-value'?: string};
type TextFieldProps = {label:string; className?:string} & DraftBaseline & ComponentProps<typeof TextField.Root>;
type CheckProps = {label:string;checked?:boolean;disabled?:boolean;onCheckedChange:(checked:boolean)=>void} & DraftBaseline;

export function AdminTextField({label,className,id,...props}:TextFieldProps) {
  const generated=useId();
  const inputId=id??generated;
  return <Flex direction="column" gap="1" className={className}>
    <Text as="label" size="2" weight="medium" htmlFor={inputId}>{label}</Text>
    <TextField.Root id={inputId} {...props}/>
  </Flex>;
}

export function AdminSelectField({label,id,value,onValueChange,disabled,children,required,size,variant}:{label:string;id?:string;value:string;onValueChange:(value:string)=>void;disabled?:boolean;children:ReactNode;required?:boolean;size?:ComponentProps<typeof Select.Root>['size'];variant?:ComponentProps<typeof Select.Trigger>['variant']}) {
  const generated=useId();
  const selectId=id??generated;
  return <Flex direction="column" gap="1">
    <Text as="label" size="2" weight="medium" htmlFor={selectId}>{label}</Text>
    <Select.Root value={value} onValueChange={onValueChange} disabled={disabled} required={required} size={size}>
      <Select.Trigger id={selectId} variant={variant}/>
      <Select.Content>{Children.map(children,child=>isValidElement<{value:string;children:ReactNode}>(child)?<Select.Item value={child.props.value}>{child.props.children}</Select.Item>:null)}</Select.Content>
    </Select.Root>
  </Flex>;
}

export function AdminCheckbox({label,checked,disabled,onCheckedChange}:CheckProps) {
  return <Flex asChild align="center" gap="2"><label>
    <Checkbox checked={checked} disabled={disabled} onCheckedChange={value=>onCheckedChange(value===true)} />
    <Text size="2">{label}</Text>
  </label></Flex>;
}

export function AdminBinaryControl({label,checked,disabled,onCheckedChange,offLabel='Off',onLabel='On',onColor='jade',layout='inline'}:{
  label:string;checked:boolean;disabled?:boolean;onCheckedChange:(checked:boolean)=>void;offLabel?:string;onLabel?:string;
  onColor?:'jade'|'amber';layout?:'inline'|'field';
}) {
  const id=useId();
  const isField=layout==='field';
  const state=<Text size="2" color={checked?onColor:'gray'}>{checked?onLabel:offLabel}</Text>;
  const control=<Flex align="center" gap="2">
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

export function AdminFormActions({leading,children}:{leading?:ReactNode;children:ReactNode}) {
  return <Flex gap="3" wrap="wrap" align="center" justify={leading?'between':'end'}>
    {leading}
    <Flex gap="3" justify="end">{children}</Flex>
  </Flex>;
}

export function AdminButton({type='button',variant,color,highContrast,...props}:ComponentProps<typeof Button>) {
  return <Button {...props} type={type} variant={variant??(type==='submit'?'solid':'soft')}
    color={color??(type==='submit'?'orange':'gray')} highContrast={highContrast??(type==='submit')}/>;
}

export function AdminPrimaryButton(props:ComponentProps<typeof Button>) {
  return <AdminButton {...props} variant="solid" color="orange" highContrast={false} data-brand-primary />;
}

export function AdminAddButton({children,...props}:Pick<ComponentProps<typeof Button>,'children'|'aria-controls'|'disabled'|'onClick'>) {
  const size=useTabActionSize();
  return <AdminPrimaryButton {...props} size={size} aria-haspopup="dialog">
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true" focusable="false"><path d="M8 3v10M3 8h10"/></svg>
    {children}
  </AdminPrimaryButton>;
}

export function AdminIconButton({variant='soft',color='gray',size='3',...props}:ComponentProps<typeof IconButton>) {
  return <IconButton {...props} type="button" variant={variant} color={color} size={size}/>;
}

export function AdminEmptyState({children}:{children:ReactNode}) {
  return <Text as="p" size="3">{children}</Text>;
}

export function AdminError(props:Pick<ComponentProps<typeof Text>,'children'|'className'|'align'>) {
  return <Text as="p" role="alert" color="red" highContrast {...props}/>;
}


// Use one fixed alignment per listing. Dense tables can align stacked details
// at the top without changing individual cells or overriding Radix spacing.
export function AdminTableRow({align='center',...props}:ComponentProps<typeof Table.Row>) {
  return <Table.Row {...props} align={align}/>;
}
