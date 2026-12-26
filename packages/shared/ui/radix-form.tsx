import { Children, isValidElement, useId, type ComponentProps, type ReactNode } from 'react';
import { Button, Flex, Select, Text, TextField } from '@radix-ui/themes';

// Use the same 40px stock Radix fields in Admin dialogs, filters and
// public enrollment. The shared components own size and surface, not callers.
const fieldAppearance = {size:'3',variant:'surface'} as const;
type TextFieldProps = {label:string;inlineLabel?:boolean;className?:string;'data-reload-value'?:string} & Omit<ComponentProps<typeof TextField.Root>,'size'|'variant'>;

// Radix space 5 = 24px. Standard labeled 40px rows have a 24px label
// track and a 24px group gap; the footer reserves the same label track.
export const formSectionGap = '5';
export const formControlHeight = '40px';
type EvenControlContent = {
  children:ReactNode;actions:ReactNode;header?:ReactNode;beforeActions?:ReactNode;feedback?:ReactNode;
};

function FormEvenControlContent({children,actions,header,beforeActions,feedback}:EvenControlContent) {
  return <>
    {header}
    <Flex direction="column" gap={formSectionGap} minWidth="0" data-form-fields>{children}</Flex>
    {beforeActions}
    <Flex direction="column" mt={formSectionGap} data-form-actions>{actions}</Flex>
    {feedback}
  </>;
}

export function FormEvenControlForm({children,actions,header,beforeActions,feedback,...props}:ComponentProps<'form'>&EvenControlContent) {
  return <Flex asChild direction="column" gap={formSectionGap}><form {...props}>
    <FormEvenControlContent actions={actions} header={header} beforeActions={beforeActions} feedback={feedback}>{children}</FormEvenControlContent>
  </form></Flex>;
}

export function FormEvenControlPanel({children,actions,header,beforeActions,feedback,...props}:ComponentProps<typeof Flex>&EvenControlContent) {
  return <Flex {...props} direction="column" gap={formSectionGap}>
    <FormEvenControlContent actions={actions} header={header} beforeActions={beforeActions} feedback={feedback}>{children}</FormEvenControlContent>
  </Flex>;
}

// A short hint can occupy the regular space between two fields. Let long
// translations, names or larger text expand rather than clipping content.
export function FormFieldHint({children}:{children?:ReactNode}) {
  return <Flex align="center" minHeight="24px">{children}</Flex>;
}

export function FormTextField({label,inlineLabel=false,className,id,children,...props}:TextFieldProps) {
  const generated=useId();
  const inputId=id??generated;
  return <Flex direction="column" gap="1" className={className}>
    {!inlineLabel&&<Text as="label" size="2" weight="medium" htmlFor={inputId}>{label}</Text>}
    <TextField.Root id={inputId} {...props} {...fieldAppearance}>
      {inlineLabel&&<TextField.Slot><Text as="label" size="2" weight="medium" htmlFor={inputId}>{label}</Text></TextField.Slot>}
      {children}
    </TextField.Root>
  </Flex>;
}

export function FormSelectField({label,id,value,onValueChange,disabled,children,required,placeholder}:{label:string;id?:string;value:string;onValueChange:(value:string)=>void;disabled?:boolean;children:ReactNode;required?:boolean;placeholder?:string}) {
  const generated=useId();
  const selectId=id??generated;
  return <Flex direction="column" gap="1">
    <Text as="label" size="2" weight="medium" htmlFor={selectId}>{label}</Text>
    <Select.Root value={value} onValueChange={onValueChange} disabled={disabled} required={required} size={fieldAppearance.size}>
      <Select.Trigger id={selectId} variant={fieldAppearance.variant} placeholder={placeholder}/>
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
