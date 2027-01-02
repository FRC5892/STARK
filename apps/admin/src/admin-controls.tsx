import { createContext, useContext, useId, useRef, useState, type ChangeEvent, type ComponentProps, type ReactNode } from 'react';
import { Badge, Box, Button, Card, Checkbox, DataList, DropdownMenu, Flex, Grid, Heading, IconButton, SegmentedControl, Spinner, Switch, Table, Text, useThemeContext } from '@radix-ui/themes';

import { useMediaQuery } from './use-media-query.js';
import { adminFailure } from './admin-api.js';
import { FormErrorText, FormPrimaryButton, FormEvenControlForm, FormEvenControlPanel, FormWrapText, formSectionGap, formControlHeight } from '../../../packages/shared/ui/radix-form.js';

export { FormTextField as AdminTextField, FormSelectField as AdminSelectField, FormWrapText as AdminWrapText } from '../../../packages/shared/ui/radix-form.js';
// Record lists switch between phone cards and tables at these widths.
export const useCompactRecords=()=>useMediaQuery('(max-width: 699px)');
export const useWideRecords=()=>useMediaQuery('(min-width: 900px)');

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
export function AdminSectionNavigation({label,value,onValueChange,children,compactAtNarrow=false}:{label:string;value:string;onValueChange:(value:string)=>void;children:ReactNode;compactAtNarrow?:boolean}){
  const compactSize=useTabActionSize();
  const size=compactAtNarrow?compactSize:'3';
  return <Flex asChild direction="column" mb="5" minWidth="0"><nav aria-label={label+' navigation'}>
    <Box width={{initial:'100%',sm:'max-content'}} maxWidth="100%" overflowX="auto">
      <SegmentedControl.Root aria-label={label+' section'} size={size} value={value} variant="surface"
        onValueChange={onValueChange} className="admin-section-navigation-control">{children}</SegmentedControl.Root>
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
    <FormWrapText as="div" size="2" color="gray" id={nameId}>{name||'No file selected'}</FormWrapText>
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

export const AdminBadge=(props:Omit<ComponentProps<typeof Badge>,'radius'>)=><Badge {...props} radius="full"/>;

// Counts on navigation tabs call attention to outstanding review work.
export function AdminPendingCountBadge(props:Pick<ComponentProps<typeof Badge>,'children'|'ml'>) {
  return <Badge {...props} color="amber" variant="soft" size="1" highContrast/>;
}

export function AdminStatusBadge({state}:{state:keyof typeof statusBadgeProps}) {
  const {label,...props}=statusBadgeProps[state];
  return <AdminBadge {...props} size="1">{label}</AdminBadge>;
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
  const {appearance}=useThemeContext();
  if(appearance==='light'&&type==='submit'&&!variant&&!color&&highContrast===undefined)
    return <FormPrimaryButton {...props} type={type} size={size??defaultSize}/>;
  return <Button {...props} size={size??defaultSize} type={type} variant={variant??(type==='submit'?'solid':'soft')}
    color={color??(type==='submit'?'orange':'gray')} highContrast={highContrast??(type==='submit'&&appearance==='dark')}/>;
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

// Compact, non-interactive data pills share the brand accent.
export function AdminDataBadge(props:Omit<ComponentProps<typeof Badge>,'color'|'variant'|'size'|'radius'|'className'>) {
  return <Badge {...props} className="admin-data-badge" color="orange" variant="soft" radius="full" size="2" highContrast/>;
}

// Applied filters and attendance counts use the same non-interactive badge row.
export function AdminDataBadgeGroup({label,children}:{label:string;children:ReactNode}) {
  return <Flex align="center" gap="2" wrap="wrap" role="group" aria-label={label}>{children}</Flex>;
}

export function AdminResultBadge({children}:{children:ReactNode}) {
  const menuSize=useTabActionSize();
  return <Flex align="center" minHeight={menuSize==="2"?"var(--space-6)":"var(--space-7)"} minWidth="0">
    <AdminDataBadge><FormWrapText size="1" wrap="wrap">{children}</FormWrapText></AdminDataBadge>
  </Flex>;
}

// Page copy lines up with the content inside cards, not their outer edges.
export function AdminPageText({children,color,weight,size='3',emptyState}:Pick<ComponentProps<typeof Text>,'children'|'color'|'weight'|'size'>&{emptyState?:string}) {
  return <Text as="p" className="admin-page-copy" data-admin-empty={emptyState} size={size} m="0" color={color} weight={weight}>{children}</Text>;
}

export function AdminEmptyState({children,page=false,reason="empty"}:{children:ReactNode;page?:boolean;reason?:string}) {
  return page?<AdminPageText emptyState={reason}>{children}</AdminPageText>:<Text as="p" size="3" data-admin-empty={reason}>{children}</Text>;
}

export function AdminError({page=false,className,...props}:Pick<ComponentProps<typeof Text>,'children'|'className'|'align'>&{page?:boolean}) {
  return <FormErrorText className={page?["admin-page-copy",className].filter(Boolean).join(" "):className}
    m={page?"0":undefined} {...props}/>;
}

// One write at a time; its error shows beside the area (add, edit, list) that started it.
export function useAdminAction<Area extends string>(initialArea:Area,messages:Record<string,string>,fallback:string) {
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [area,setArea]=useState<Area>(initialArea);
  async function run(action:()=>Promise<void>,nextArea:Area=initialArea) {
    setArea(nextArea);setBusy(true);setError('');
    try{await action();}catch(cause){setError(adminFailure(cause,messages,fallback));}finally{setBusy(false);}
  }
  const feedback=(target:Area,page=false)=>area===target&&error?<AdminError page={page}>{error}</AdminError>:null;
  return {busy,error,setError,area,run,feedback};
}
export function AdminRetryError({children,page=false,onRetry}:{children:ReactNode;page?:boolean;onRetry:()=>void}) {
  return <Flex direction="column" gap="2" align="start"><AdminError page={page}>{children}</AdminError><AdminButton onClick={onRetry}>Retry</AdminButton></Flex>;
}
export function AdminStatusText({color,children}:{color?:ComponentProps<typeof Text>['color'];children:ReactNode}) {
  return <Text size="2" color={color} role="status">{children}</Text>;
}
// A tab: hidden heading (the active tab names it) and the standard rhythm.
export function AdminTabPage({title,children,...props}:Omit<ComponentProps<'section'>,'title'>&{title:string}) {
  return <Flex asChild direction="column" gap="4"><section {...props}><h2 className="admin-section-heading">{title}</h2>{children}</section></Flex>;
}
// A titled group within a tab, aligned with page copy.
export function AdminPageSection({label,title,description,menu,followsSection=false,children}:{label:string;title?:ReactNode;description?:ReactNode;menu?:ReactNode;followsSection?:boolean;children:ReactNode}) {
  return <Flex asChild direction="column" gap="3" mt={followsSection?'4':'2'}><section aria-label={label}>
    {(title||description||menu)&&<Flex direction="column" gap="1">
      {(title||menu)&&<Flex align="center" justify="between" gap="2">
        {title&&<Heading as="h3" size="3" className="admin-page-copy">{title}</Heading>}{menu}
      </Flex>}
      {description&&<AdminPageText color="gray" size="2">{description}</AdminPageText>}
    </Flex>}
    {children}
  </section></Flex>;
}
// A Settings card: heading, optional status pill and description.
export function AdminSectionCard({label,title,status,description,children}:{label:string;title:string;status?:ReactNode;description?:ReactNode;children:ReactNode}) {
  const heading=<Heading as="h3" size="3">{title}</Heading>;
  return <Card size="2" variant="surface" role="region" aria-label={label}><Flex direction="column" gap="3">
    {status?<Flex align="center" justify="between" gap="2" wrap="wrap">{heading}{status}</Flex>:heading}
    {description&&<Text size="2">{description}</Text>}{children}
  </Flex></Card>;
}
export function AdminCardActions({children,className}:{children:ReactNode;className?:string}) {
  return <Flex className={className} justify="end" gap="2" wrap="wrap">{children}</Flex>;
}
// Label/value pairs. Falsy entries are skipped; give a key when labels repeat.
export type AdminDetail=readonly [label:string,value:ReactNode,key?:string];
export function AdminDetails({fields,size='1',orientation,compactLabels=false,className}:{fields:ReadonlyArray<AdminDetail|false|null|undefined>;
  size?:'1'|'2'|'3';orientation?:ComponentProps<typeof DataList.Root>['orientation'];compactLabels?:boolean;className?:string}) {
  return <DataList.Root size={size} orientation={orientation} className={className}>{fields.map(field=>field&&<DataList.Item key={field[2]??field[0]}>
    <DataList.Label minWidth={compactLabels?'0':undefined}>{field[0]}</DataList.Label><DataList.Value>{field[1]}</DataList.Value>
  </DataList.Item>)}</DataList.Root>;
}
// A record's bold title with a total, status or badge at the right.
export function AdminRecordTitle({title,aside,align='baseline'}:{title:ReactNode;aside:ReactNode;align?:'baseline'|'start'}) {
  return <Flex align={align} justify="between" gap="2" wrap="wrap"><Text weight="bold">{title}</Text>{aside}</Flex>;
}
// A record's name with gray detail lines; falsy details are skipped.
export function AdminRecordIdentity({name,details=[],heading=false,className}:{name:ReactNode;details?:ReactNode[];heading?:boolean;className?:string}) {
  return <Flex direction="column" gap="1" minWidth="0" className={['stark-wrap-anywhere',className].filter(Boolean).join(' ')}>
    {heading?<Heading as="h3" size="3">{name}</Heading>:<Text weight="medium">{name}</Text>}
    {details.map((detail,index)=>detail&&<Text key={index} size="2" color="gray">{detail}</Text>)}
  </Flex>;
}


// The first column lines up with standalone page copy and section headings.
// Use Radix's native padding prop so other columns retain their stock density.
const adminTableLeadingInset='4' as const;
export function AdminLeadingColumnHeader(props:ComponentProps<typeof Table.ColumnHeaderCell>) {
  return <Table.ColumnHeaderCell {...props} pl={adminTableLeadingInset}/>;
}
// Optional section title inside a table, spanning every column while the
// following row keeps the normal column labels and their alignment.
export function AdminTableTitleRow({title,columns,description,menu,actions}:{title:string;columns:number;description?:ReactNode;menu?:ReactNode;actions?:ReactNode}) {
  const headingId=useId();
  const descriptionId=useId();
  // Pad the title group independently of its optional menu. A subtitle adds
  // content height, not a different outer inset; a one-line title plus its
  // padding is the same height as the standard large menu button.
  return <AdminTableRow><AdminLeadingColumnHeader colSpan={columns} py="2" scope="colgroup" aria-labelledby={headingId} aria-describedby={description?descriptionId:undefined}>
    <Flex direction="column" gap="1">
      <Flex align="center" justify="between" gap="2">
        <Flex direction="column" gap="1" py="2" minWidth="0">
          <Heading id={headingId} as="h3" size="4">{title}</Heading>
          {description&&<Text as="p" id={descriptionId} size="2" color="gray" weight="regular">{description}</Text>}
        </Flex>
        {menu}
      </Flex>
      {actions}
    </Flex>
  </AdminLeadingColumnHeader></AdminTableRow>;
}
export function AdminRowHeaderCell(props:ComponentProps<typeof Table.RowHeaderCell>) {
  return <Table.RowHeaderCell {...props} pl={adminTableLeadingInset}/>;
}

// Sort only via server-backed criteria. The header exposes the current order
// semantically and the native Radix ghost button supplies keyboard/hover states.
export function AdminSortColumnHeader<T extends string>({label,sort,ascending,descending,first='ascending',justify='start',leading=false,onSort}:{
  label:string;sort:T;ascending:T;descending:T;first?:'ascending'|'descending';justify?:'start'|'end';leading?:boolean;onSort:(sort:T)=>void;
}) {
  const direction=sort===ascending?'ascending':sort===descending?'descending':undefined;
  const next=direction==='ascending'?descending:direction==='descending'?ascending:first==='ascending'?ascending:descending;
  return <Table.ColumnHeaderCell justify={justify} aria-sort={direction} pl={leading?adminTableLeadingInset:undefined}>
    <Button type="button" size="2" variant="ghost" color="gray" highContrast onClick={()=>onSort(next)}
      aria-label={'Sort by '+label+(next===ascending?' ascending':' descending')}>
      <Text weight="bold" className="admin-sort-heading">{label}</Text>
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        {direction==='ascending'?<path d="m2 8 4-4 4 4"/>:direction==='descending'?<path d="m2 4 4 4 4-4"/>:<path d="m3 4 3-2 3 2M3 8l3 2 3-2"/>}
      </svg>
    </Button>
  </Table.ColumnHeaderCell>;
}

// Right-align the shared Actions header with the end-aligned controls.
export function AdminActionsColumnHeader() {
  return <Table.ColumnHeaderCell justify="end"><Text wrap="nowrap">Actions</Text></Table.ColumnHeaderCell>;
}

// All table rows (header and body) center their cell content vertically.
// Stacked details stay grouped within each centered cell.
export function AdminTableRow(props:Omit<ComponentProps<typeof Table.Row>,'align'>) {
  return <Table.Row {...props} align="center"/>;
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
  const {scaling}=useThemeContext();
  return <Table.Root variant="surface" size={scaling==='90%'?'1':'2'}><caption className="admin-section-heading">{caption}</caption>{children}</Table.Root>;
}
export function AdminSubmitActions({onCancel,cancelDisabled,submitDisabled,children}:{onCancel:()=>void;cancelDisabled?:boolean;submitDisabled?:boolean;children:ReactNode}) {
  return <><AdminButton disabled={cancelDisabled} onClick={onCancel}>Cancel</AdminButton>
    <AdminPrimaryButton type="submit" disabled={submitDisabled}>{children}</AdminPrimaryButton></>;
}
