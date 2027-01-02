import { Children, isValidElement, useId, type ComponentProps, type ReactNode } from 'react';
import { Button, Flex, Grid, Select, Text, TextField } from '@radix-ui/themes';

// Use the same 40px stock Radix fields in Admin dialogs, filters and
// public enrollment. The shared components own size and surface, not callers.
const fieldAppearance = {size:'3',variant:'surface'} as const;
type TextFieldProps = {label:string;labelDetail?:string;inlineLabel?:boolean;className?:string;trailingAction?:ReactNode;feedback?:ReactNode;'data-reload-value'?:string} & Omit<ComponentProps<typeof TextField.Root>,'size'|'variant'>;

// Radix space 5 = 24px. Standard labeled 40px rows have a 24px label
// track and a 24px group gap; the footer reserves the same label track.
export const formSectionGap = '5';
export const formControlHeight = 'var(--space-7)';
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
  return <Flex align="center" minHeight="var(--space-5)">{children}</Flex>;
}

// Optional read-only context stays next to the label without becoming the
// field's accessible name. Keep the entire detail on one flex line when it
// fits the field width; only values wider than a full row may wrap internally.
function FormFieldLabel({id,label,detail,detailId}:{id:string;label:string;detail?:string;detailId?:string}){
  const text=<Text as="label" size="2" weight="medium" htmlFor={id}>{label}</Text>;
  return detail===undefined?text:<Flex align="baseline" wrap="wrap" gapX="2" gapY="0" minWidth="0">
    {text}<Text size="2" color="gray" id={detailId} className="stark-form-label-detail">{detail}</Text>
  </Flex>;
}

export function FormTextField({label,labelDetail,inlineLabel=false,className,id,children,trailingAction,feedback,'aria-describedby':describedBy,...props}:TextFieldProps) {
  const generated=useId();
  const inputId=id??generated;
  const detailId=!inlineLabel&&labelDetail!==undefined?generated+'-detail':undefined;
  const description=[describedBy,detailId].filter(Boolean).join(' ')||undefined;
  const field=<TextField.Root id={inputId} aria-describedby={description} {...props} {...fieldAppearance}>
    {inlineLabel&&<TextField.Slot><Text as="label" size="2" weight="medium" htmlFor={inputId}>{label}</Text></TextField.Slot>}
    {children}
  </TextField.Root>;
  return <Flex direction="column" gap="1" className={className}>
    {!inlineLabel&&<FormFieldLabel id={inputId} label={label} detail={labelDetail} detailId={detailId}/>}
    {trailingAction?<Grid columns={{initial:"1",sm:"minmax(0,1fr) auto"}} gap="2" align="center">{field}<Flex justify="end">{trailingAction}</Flex></Grid>:field}
    {feedback}
  </Flex>;
}

export function FormSelectField({label,labelDetail,id,value,onValueChange,disabled,children,required,placeholder}:{label:string;labelDetail?:string;id?:string;value:string;onValueChange:(value:string)=>void;disabled?:boolean;children:ReactNode;required?:boolean;placeholder?:string}) {
  const generated=useId();
  const selectId=id??generated;
  const detailId=labelDetail!==undefined?generated+'-detail':undefined;
  return <Flex direction="column" gap="1">
    <FormFieldLabel id={selectId} label={label} detail={labelDetail} detailId={detailId}/>
    <Select.Root value={value} onValueChange={onValueChange} disabled={disabled} required={required} size={fieldAppearance.size}>
      <Select.Trigger id={selectId} aria-describedby={detailId} variant={fieldAppearance.variant} placeholder={placeholder}/>
      <Select.Content>{Children.map(children,child=>isValidElement<{value:string;children:ReactNode}>(child)?<Select.Item value={child.props.value}>{child.props.children}</Select.Item>:null)}</Select.Content>
    </Select.Root>
  </Flex>;
}

// Public enrollment offers the current class through five years ahead. Staff can
// also select recent alumni or any historical class already captured on the roster.
export function FormGraduationYearField({value,onValueChange,disabled,labelDetail,required=false,allowPast=false,existingYears=[]}:{
  value:string;onValueChange:(value:string)=>void;disabled?:boolean;labelDetail?:string;required?:boolean;allowPast?:boolean;
  existingYears?:ReadonlyArray<number|null|undefined>;
}){
  const current=new Date().getFullYear();
  const first=allowPast?current-5:current;
  const years=new Set(Array.from({length:current+6-first},(_,offset)=>first+offset));
  for(const year of [...existingYears,Number(value)])if(typeof year==='number'&&Number.isInteger(year)&&year>=1900&&year<=2200)years.add(year);
  return <FormSelectField label={required?'Graduation year':'Graduation year (optional)'} placeholder="Select graduation year" labelDetail={labelDetail}
    value={required?value:value||'none'} disabled={disabled} required={required} onValueChange={next=>onValueChange(next==='none'?'':next)}>
    {!required&&<option value="none">Not set</option>}
    {[...years].sort((a,b)=>a-b).map(year=><option key={year} value={String(year)}>{year}</option>)}
  </FormSelectField>;
}

export function FormPrimaryButton({type='button',...props}:ComponentProps<typeof Button>) {
  return <Button {...props} type={type} variant="solid" color="orange" highContrast={false} data-brand-primary />;
}

export function FormErrorText(props:Pick<ComponentProps<typeof Text>,'children'|'className'|'align'|'m'>) {
  return <Text {...props} as="p" role="alert" color="red" highContrast/>;
}

// Long values (emails, links, names) wrap within their container.
export function FormWrapText({className,...props}:ComponentProps<typeof Text>) {
  return <Text {...props} className={['stark-wrap-anywhere',className].filter(Boolean).join(' ')}/>;
}
