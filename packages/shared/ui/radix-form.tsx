import { Children, isValidElement, useId, type ComponentProps, type ReactNode } from 'react';
import { Button, Flex, Select, Text, TextField } from '@radix-ui/themes';

type TextFieldProps = {label:string;className?:string;'data-reload-value'?:string} & ComponentProps<typeof TextField.Root>;

export function FormTextField({label,className,id,...props}:TextFieldProps) {
  const generated=useId();
  const inputId=id??generated;
  return <Flex direction="column" gap="1" className={className}>
    <Text as="label" size="2" weight="medium" htmlFor={inputId}>{label}</Text>
    <TextField.Root id={inputId} {...props}/>
  </Flex>;
}

export function FormSelectField({label,id,value,onValueChange,disabled,children,required,size,variant,placeholder}:{label:string;id?:string;value:string;onValueChange:(value:string)=>void;disabled?:boolean;children:ReactNode;required?:boolean;placeholder?:string;size?:ComponentProps<typeof Select.Root>['size'];variant?:ComponentProps<typeof Select.Trigger>['variant']}) {
  const generated=useId();
  const selectId=id??generated;
  return <Flex direction="column" gap="1">
    <Text as="label" size="2" weight="medium" htmlFor={selectId}>{label}</Text>
    <Select.Root value={value} onValueChange={onValueChange} disabled={disabled} required={required} size={size}>
      <Select.Trigger id={selectId} variant={variant} placeholder={placeholder}/>
      <Select.Content>{Children.map(children,child=>isValidElement<{value:string;children:ReactNode}>(child)?<Select.Item value={child.props.value}>{child.props.children}</Select.Item>:null)}</Select.Content>
    </Select.Root>
  </Flex>;
}

// Public enrollment offers the current class through five years ahead. Staff can
// also select recent alumni or any historical class already captured on the roster.
export function FormGraduationYearField({value,onValueChange,disabled,required=false,allowPast=false,existingYears=[]}:{
  value:string;onValueChange:(value:string)=>void;disabled?:boolean;required?:boolean;allowPast?:boolean;
  existingYears?:ReadonlyArray<number|null|undefined>;
}){
  const current=new Date().getFullYear();
  const first=allowPast?current-5:current;
  const years=new Set(Array.from({length:current+6-first},(_,offset)=>first+offset));
  for(const year of [...existingYears,Number(value)])if(typeof year==='number'&&Number.isInteger(year)&&year>=1900&&year<=2200)years.add(year);
  return <FormSelectField label={required?'Graduation year':'Graduation year (optional)'} placeholder="Select graduation year"
    value={required?value:value||'none'} disabled={disabled} required={required} onValueChange={next=>onValueChange(next==='none'?'':next)}>
    {!required&&<option value="none">Not set</option>}
    {[...years].sort((a,b)=>a-b).map(year=><option key={year} value={String(year)}>{year}</option>)}
  </FormSelectField>;
}

export function FormPrimaryButton({type='button',...props}:ComponentProps<typeof Button>) {
  return <Button {...props} type={type} variant="solid" color="orange" highContrast={false} data-brand-primary />;
}
